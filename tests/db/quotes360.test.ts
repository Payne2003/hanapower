// Kiểm thử Báo giá / Quotation 360 trên CSDL thật: phiên bản, tính giá ở backend, phê duyệt nhiều cấp theo phiên bản, phát hành bất biến,
// phản hồi khách hàng, lập hợp đồng, KPI không cộng trùng phiên bản, quyền giá vốn, khóa đồng thời.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, switchUser, U, type Q } from "./helpers";

let c: pg.Client;
beforeAll(async () => {
  if (!DB_URL) throw new Error("Thiếu DATABASE_URL — xem README.");
  c = newClient();
  await c.connect();
});
afterAll(async () => {
  await c?.end();
});

const A1 = "00000000-0000-4000-d000-000000000001";
const P1 = "00000000-0000-4000-d300-000000000001"; // Sản xuất video 3–5 phút, giá bảng 12.000.000
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), (u) => switchUser(c, u));
  } finally {
    await c.query("rollback");
  }
}
const newOpp = async (q: Q, name = "Cơ hội báo giá") => (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name, account_id: A1 })]))[0]!.id as string;
const line = (q: Q, opp: string, o: Record<string, unknown>) => q("select save_opportunity_line($1, null, $2::jsonb)", [opp, JSON.stringify({ description: "Video 5 phút", quantity: 2, unit_price: 10000000, tax_percent: 8, ...o })]);
const mkQuote = async (q: Q, opp?: string, lines: Record<string, unknown> = {}) => {
  const o = opp ?? (await newOpp(q));
  await line(q, o, lines);
  return (await q("select create_quote($1, current_date + 20, 'Ghi chú') id", [o]))[0]!.id as string;
};
const detail = async (q: Q, id: string): Promise<J> => (await q("select quote_detail($1) j", [id]))[0]!.j as J;
const status = async (q: Q, id: string) => (await q("select status::text s from public.quotes where id = $1", [id]))[0]!.s as string;
const submitAndApproveAll = async (q: Q, as: (u: string | null) => Promise<void>, id: string) => {
  await q("select submit_quote($1)", [id]);
  await as(U.admin); // quyền mọi cấp
  for (let i = 0; i < 6; i++) { if ((await status(q, id)) !== "pending_approval") break; await q("select decide_quote_approval($1, 'approve', 'OK')", [id]); }
};

describe("Dữ liệu cũ và phiên bản", () => {
  it("báo giá cũ có root_id, bản ghi phản hồi được chuyển; create_quote tạo v1 có hạn, giá vốn dòng", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      expect((await q("select count(*)::int n from public.quotes where root_id is null"))[0]!.n).toBe(0);
      expect((await q("select count(*)::int n from public.quotes q where q.status in ('accepted','rejected') and not exists (select 1 from public.quote_acceptances a where a.quote_id = q.id)"))[0]!.n).toBe(0);
      const id = await mkQuote(q, undefined, { unit_cost: 6000000 });
      const d = await detail(q, id);
      expect(d.row.version).toBe(1);
      expect(d.row.is_latest).toBe(true);
      expect(d.row.status).toBe("draft");
      expect(d.q.expiry_date).toBeTruthy();
      expect(Number(d.row.total)).toBe(21600000); // 2 × 10.000.000 + thuế 8%
      expect(Number(d.row.cost)).toBe(12000000); // 2 × 6.000.000 (leader có quyền xem giá vốn)
    });
  });
});

describe("Tính giá ở backend và Quote Builder", () => {
  it("xem trước giá khớp lưu thật; chiết khấu / thuế / phí; số làm tròn; giá dưới tối thiểu cảnh báo", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      const pb = (await q("select price_book_id from public.price_book_products where product_id = $1 limit 1", [P1]))[0]!.price_book_id as string;
      await q("select save_opportunity($1, $2::jsonb)", [(await detail(q, id)).row.opportunity_id, JSON.stringify({ price_book_id: pb })]);
      const lines = [
        { product_id: P1, quantity: 3, discount_percent: 10, tax_percent: 8 }, // giá lấy từ bảng giá
        { description: "Phí khảo sát", quantity: 1, unit_price: 1234567.89, tax_percent: 10, fee_percent: 5, unit_cost: 500000 },
      ];
      const pv = (await q("select quote_price_preview($1::jsonb, (select opportunity_id from public.quotes where id = $2)) j", [JSON.stringify(lines.map((l) => ({ unit_price: l.product_id ? 12000000 : l.unit_price, ...l }))), id]))[0]!.j as J;
      const stamp = (await detail(q, id)).q.stamp;
      const r = (await q("select save_quote($1, '{}'::jsonb, $2::jsonb, null, $3::timestamptz) j", [id, JSON.stringify(lines), stamp]))[0]!.j as J;
      const d = await detail(q, id);
      expect(Number(r.total)).toBe(Number(pv.total));
      expect(Number(d.row.total)).toBe(Number(pv.total));
      // dòng 1: 3 × 12.000.000 = 36.000.000 − 10% = 32.400.000 + thuế 8% (2.592.000) = 34.992.000
      expect(Number(d.items[0].amount)).toBe(34992000);
      expect(Number(d.items[0].discount)).toBe(3600000);
      // dòng 2: 1.234.567,89 + phí 5% (61.728,39) → 1.296.296,28; thuế 10% = 129.629,63; tổng 1.425.925,91
      expect(Number(d.items[1].amount)).toBe(1425925.91);
      expect(Number(d.row.subtotal) + Number(d.row.tax_amount)).toBeCloseTo(Number(d.row.total), 2);
      await expectError(q("select save_quote($1, '{}'::jsonb, $2::jsonb)", [id, JSON.stringify([{ description: "x", quantity: 0, unit_price: 1 }])]), "số lượng");
      await expectError(q("select save_quote($1, '{}'::jsonb, $2::jsonb)", [id, JSON.stringify([{ description: "x", quantity: 1, unit_price: 1, discount_percent: 120 }])]), "chiết khấu");
      await expectError(q("select save_quote($1, '{}'::jsonb, $2::jsonb)", [id, JSON.stringify([{ description: "x", quantity: 1 }])]), "thiếu đơn giá");
    });
  });

  it("khóa đồng thời: lưu với dấu thời gian cũ bị từ chối; chỉ bản nháp sửa được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      const stamp = (await detail(q, id)).q.stamp;
      await q("select save_quote($1, $2::jsonb, null, null, $3::timestamptz)", [id, JSON.stringify({ scope_of_work: "Phạm vi A" }), stamp]);
      await expectError(q("select save_quote($1, $2::jsonb, null, null, $3::timestamptz)", [id, JSON.stringify({ scope_of_work: "Phạm vi B" }), stamp]), "tải lại");
      await submitAndApproveAll(q, as, id);
      await expectError(q("select save_quote($1, $2::jsonb)", [id, JSON.stringify({ scope_of_work: "Sửa sau duyệt" })]), "nháp");
    });
  });

  it("giá vốn chỉ hiện với người có quyền; người không có quyền không làm mất giá vốn khi lưu", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q, undefined, { unit_cost: 7000000 });
      const first = (await detail(q, id)).items[0];
      await as(U.truongnhom);
      const t = await detail(q, id);
      expect(t.cost_ok).toBe(false);
      expect(t.items[0].unit_cost).toBeNull();
      expect(t.row.cost).toBeNull();
      expect(t.row.profit).toBeNull();
      await q("select save_quote($1, '{}'::jsonb, $2::jsonb)", [id, JSON.stringify([{ id: first.id, description: "Video 5 phút", quantity: 3, unit_price: 10000000, tax_percent: 8 }])]);
      await as(U.leader);
      expect(Number((await detail(q, id)).items[0].unit_cost)).toBe(7000000);
      await as(U.ketoan);
      expect((await detail(q, id)).cost_ok).toBe(true);
    });
  });
});

describe("Phê duyệt nhiều cấp theo phiên bản", () => {
  it("báo giá thường: 1 cấp (trưởng nhóm); chiết khấu / giá trị lớn kích hoạt thêm cấp; duyệt tuần tự đúng quyền", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const small = await mkQuote(q);
      expect((await detail(q, small)).required_levels.map((x: J) => x.level)).toEqual([1]);
      const big = await mkQuote(q, undefined, { unit_price: 400000000, quantity: 2, discount_percent: 25 }); // 800tr, chiết khấu 25% → cấp 2 (và giá trị > 500tr)
      const need = (await detail(q, big)).required_levels as J[];
      expect(need.map((x) => x.level)).toEqual([1, 2]);
      expect(need[1]!.reasons.join(" ")).toMatch(/Chiết khấu vượt 20%/);
      await q("select submit_quote($1)", [big]);
      expect((await detail(q, big)).row.approval_state).toBe("pending");
      await as(U.truongnhom); // chỉ có cấp 1
      await q("select decide_quote_approval($1, 'approve', 'Cấp 1 đồng ý')", [big]);
      expect(await status(q, big)).toBe("pending_approval");
      await expectError(q("select decide_quote_approval($1, 'approve', null)", [big]), "quyền duyệt cấp 2");
      await as(U.leader); // manager có cấp 2
      await q("select decide_quote_approval($1, 'approve', 'Cấp 2 đồng ý')", [big]);
      expect(await status(q, big)).toBe("approved");
      const d = await detail(q, big);
      expect(d.approvals.filter((x: J) => x.status === "approved")).toHaveLength(2);
      expect(d.row.approval_hours).not.toBeNull();
    });
  });

  it("từ chối bắt buộc lý do và trả về nháp; thay đổi nội dung giữa các bước phải gửi lại; rút lại phê duyệt", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      await q("select submit_quote($1)", [id]);
      await expectError(q("select decide_quote_approval($1, 'reject', ' ')", [id]), "lý do");
      await q("select decide_quote_approval($1, 'reject', 'Giá chưa hợp lý')", [id]);
      expect(await status(q, id)).toBe("draft");
      expect((await detail(q, id)).approvals.some((x: J) => x.status === "rejected" && x.comment === "Giá chưa hợp lý")).toBe(true);
      await q("select submit_quote($1)", [id]);
      await q("select cancel_quote_approval($1)", [id]);
      expect(await status(q, id)).toBe("draft");
      // chặn gửi duyệt khi thiếu dữ liệu
      await q("select save_quote($1, '{}'::jsonb, '[]'::jsonb)", [id]);
      await expectError(q("select submit_quote($1)", [id]), "chưa có dòng");
    });
  });

  it("lịch thanh toán phải cộng đúng 100%", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      await q("select save_quote($1, '{}'::jsonb, null, $2::jsonb)", [id, JSON.stringify([{ label: "Đặt cọc", percent: 30, due_rule: "on_signing" }, { label: "Nghiệm thu", percent: 60, due_rule: "after_acceptance", due_days: 15 }])]);
      await expectError(q("select submit_quote($1)", [id]), "100%");
      await q("select save_quote($1, '{}'::jsonb, null, $2::jsonb)", [id, JSON.stringify([{ label: "Đặt cọc", percent: 30, due_rule: "on_signing" }, { label: "Nghiệm thu", percent: 70, due_rule: "after_acceptance", due_days: 15 }])]);
      await q("select submit_quote($1)", [id]);
      const d = await detail(q, id);
      expect(d.payment_lines.map((p: J) => Number(p.amount))).toEqual([6480000, 15120000]);
    });
  });
});

describe("Phát hành, phản hồi khách, phiên bản mới", () => {
  it("phát hành chụp bản điều kiện và khóa nội dung; không thể tạo hợp đồng khi chưa được khách chấp nhận", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      await submitAndApproveAll(q, as, id);
      expect(await status(q, id)).toBe("approved");
      await as(U.leader);
      await expectError(q("select release_quote($1)", [await mkQuote(q)]), "đã duyệt");
      await q("select release_quote($1)", [id]);
      const d = await detail(q, id);
      expect(d.row.status).toBe("sent");
      expect(d.q.terms_snapshot.fingerprint).toBeTruthy();
      expect(Number(d.q.terms_snapshot.total)).toBe(Number(d.row.total));
      await expectError(q("update public.quote_items set unit_price = 1 where quote_id = $1", [id]), "permission denied"); // bảng chỉ ghi qua RPC
      await expectError(q("select create_contract($1)", [id]), "chấp nhận");
    });
  });

  it("phản hồi: chấp nhận cần người xác nhận khi có hình thức; từ chối cần lý do; hết hạn không chấp nhận được; ghi nhận bản ghi", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      await submitAndApproveAll(q, as, id);
      await as(U.leader);
      await q("select release_quote($1)", [id]);
      await expectError(q("select record_quote_response($1, 'accepted', null, null, 'email', null)", [id]), "người xác nhận");
      await expectError(q("select record_quote_response($1, 'rejected', 'A', null, 'email', ' ')", [id]), "lý do");
      await expectError(q("select record_quote_response($1, 'accepted', 'A', current_date + 3, 'email', null)", [id]), "tương lai");
      await q("select record_quote_response($1, 'negotiating', 'Bà Lan', null, 'meeting', 'Xin giảm 5%')", [id]);
      expect(await status(q, id)).toBe("negotiating");
      await q("select record_quote_response($1, 'accepted', 'Bà Lan', null, 'email', 'Đồng ý giá hiện tại')", [id]);
      const d = await detail(q, id);
      expect(d.row.status).toBe("accepted");
      expect(d.acceptances).toHaveLength(2);
      await expectError(q("select record_quote_response($1, 'rejected', 'A', null, 'email', 'đổi ý')", [id]), "đã gửi");
    });
  });

  it("phiên bản mới: v2 sao chép dòng, v1 bị thay thế; không chấp nhận phiên bản cũ; so sánh; KPI chỉ tính bản mới nhất", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const k0 = (await q("select quote_kpis() j"))[0]!.j as J;
      const id = await mkQuote(q);
      await submitAndApproveAll(q, as, id);
      await as(U.leader);
      await q("select release_quote($1)", [id]);
      const v2 = (await q("select revise_quote($1, 'Khách xin điều chỉnh') id", [id]))[0]!.id as string;
      expect(await status(q, id)).toBe("superseded");
      const d2 = await detail(q, v2);
      expect(d2.row.version).toBe(2);
      expect(d2.row.code).toMatch(/-V2$/);
      expect(d2.row.is_latest).toBe(true);
      expect(d2.items).toHaveLength(1);
      expect(d2.versions.map((v: J) => v.version)).toEqual([2, 1]);
      await expectError(q("select record_quote_response($1, 'accepted', 'A', null, 'email', null)", [id]), "đã gửi");
      // sửa v2 rồi so sánh
      await q("select save_quote($1, '{}'::jsonb, $2::jsonb)", [v2, JSON.stringify([{ description: "Video 5 phút", quantity: 3, unit_price: 9000000, tax_percent: 8 }, { description: "Thumbnail", quantity: 5, unit_price: 300000 }])]);
      const cmp = (await q("select quote_compare($1, $2) j", [id, v2]))[0]!.j as J;
      expect(cmp.lines.map((l: J) => l.change).sort()).toEqual(["added", "changed"]);
      expect(Number(cmp.delta_total)).toBeCloseTo(Number(cmp.b.total) - Number(cmp.a.total), 2);
      // KPI: thêm 1 báo giá gốc (2 phiên bản) → tổng chỉ +1, không +2
      const k1 = (await q("select quote_kpis() j"))[0]!.j as J;
      expect(Number(k1.total) - Number(k0.total)).toBe(1);
      expect(Number(k1.draft) - Number(k0.draft)).toBe(1); // v2 nháp; v1 bị thay thế không tính
      // danh sách mặc định: chỉ bản mới nhất; chọn 'all' mới thấy mọi phiên bản
      const l1 = (await q("select quote_list(null, null, '{}'::jsonb, 'and', 'created', 'desc', 100, 0) j"))[0]!.j as J;
      const l2 = (await q("select quote_list(null, null, '{\"versions\":\"all\"}'::jsonb, 'and', 'created', 'desc', 100, 0) j"))[0]!.j as J;
      expect(Number(l2.total) - Number(l1.total)).toBe(1);
      await expectError(q("select quote_compare($1, (select id from public.quotes where root_id <> $2 limit 1))", [v2, (await detail(q, v2)).row.root_id]), "cùng một báo giá");
    });
  });

  it("thu hồi cần quyền + lý do; báo giá đã thu hồi không chấp nhận được và không tính vào KPI", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      await submitAndApproveAll(q, as, id);
      await as(U.leader);
      await q("select release_quote($1)", [id]);
      await as(U.truongnhom);
      await expectError(q("select revoke_quote($1, 'x')", [id]), "quyền thu hồi");
      await as(U.leader);
      await expectError(q("select revoke_quote($1, ' ')", [id]), "lý do");
      const before = Number(((await q("select quote_kpis() j"))[0]!.j as J).sent);
      await q("select revoke_quote($1, 'Sai thông tin giá')", [id]);
      expect(await status(q, id)).toBe("revoked");
      expect(Number(((await q("select quote_kpis() j"))[0]!.j as J).sent)).toBe(before - 1);
      await expectError(q("select record_quote_response($1, 'accepted', 'A', null, 'email', null)", [id]), "đã gửi");
    });
  });
});

describe("Chuyển báo giá thành hợp đồng", () => {
  it("chỉ từ phiên bản mới nhất đã chấp nhận, đủ thông tin; không tạo trùng hợp đồng", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const opp = await newOpp(q);
      const id = await mkQuote(q, opp);
      await expectError(q("select create_contract($1)", [id]), "chấp nhận");
      await q("select save_quote($1, $2::jsonb)", [id, JSON.stringify({ payment_terms: "Thanh toán 2 đợt 50/50" })]);
      await submitAndApproveAll(q, as, id);
      await as(U.leader);
      await q("select release_quote($1)", [id]);
      await q("select record_quote_response($1, 'accepted', 'Bà Lan', null, 'signed_copy', 'Bản ký')", [id]);
      const d = await detail(q, id);
      expect(d.blockers.contract).toEqual([]);
      const ct = (await q("select create_contract($1, current_date, current_date + 90, null) id", [id]))[0]!.id as string;
      expect((await q("select initial_value::numeric v from public.contracts where id = $1", [ct]))[0]!.v).toBe("21600000.00");
      await expectError(q("select create_contract($1)", [id]), "hợp đồng đang mở");
      expect((await detail(q, id)).contracts).toHaveLength(1);
      expect((await detail(q, id)).row.contract_id).toBe(ct);
    });
  });
});

describe("KPI, danh sách, quyền", () => {
  it("KPI khớp danh sách; tỷ lệ chuyển đổi không chia cho 0; công thức nằm ở Metric Registry", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const k = (await q("select quote_kpis() j"))[0]!.j as J;
      const l = (await q("select quote_list(null, null, '{}'::jsonb, 'and', 'created', 'desc', 500, 0) j"))[0]!.j as J;
      expect(Number(k.total)).toBe(Number(l.total) - Number(l.counts.all) + Number(k.total)); // cùng phạm vi
      expect(Number(l.total)).toBe(Number(k.total));
      expect(Number(l.counts.accepted)).toBe(Number(k.accepted));
      expect(Number(l.counts.draft)).toBe(Number(k.draft));
      const empty = (await q("select quote_kpis(date '2000-01-01', date '2000-01-31') j"))[0]!.j as J;
      expect(empty.conversion).toBeNull();
      expect(empty.approval_hours).toBeNull();
      const m = await q("select code, formula, source, permission from public.metric_definitions where domain = 'quote' order by sort_order");
      expect(m).toHaveLength(20);
      expect(m.every((x) => x.formula && x.source)).toBe(true);
      expect(m.find((x) => x.code === "quote.profit")!.permission).toBe("quotes.view_cost");
      const s = (await q("select quote_list('Chien dich video', null, '{}'::jsonb, 'and', 'created', 'desc', 50, 0) j"))[0]!.j as J; // tìm không dấu
      expect(Number(s.total)).toBeGreaterThanOrEqual(0);
    });
  });

  it("phạm vi: cộng tác viên không xem; người ngoài doanh nghiệp không xem; truy vấn bảng trực tiếp cũng bị chặn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mkQuote(q);
      await as(U.ctv);
      await expectError(q("select quote_list() j"), "quyền xem báo giá");
      expect(await q("select id from public.quotes where id = $1", [id])).toHaveLength(0);
      await as(U.outsider);
      expect(await q("select id from public.quotes where id = $1", [id])).toHaveLength(0);
      expect((await q("select quote_detail($1) j", [id]))[0]!.j).toBeNull();
      await as(U.truongnhom);
      await expectError(q("select revise_quote($1)", [id]), "Chỉ tạo phiên bản mới"); // chưa phát hành
    });
  });
});
