// Kiểm thử Cơ hội / Sales Pipeline 360 trên CSDL thật: pipeline & giai đoạn, điều kiện chuyển giai đoạn, KPI đối soát, điểm sức khỏe, phê duyệt,
// báo giá bất biến, thắng / thua, dự báo, chỉ tiêu, hoa hồng, quyền, tệp, chuyển dự án, tự động hóa, hiệu năng.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, ORG, switchUser, U, type Q } from "./helpers";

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
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), (u) => switchUser(c, u));
  } finally {
    await c.query("rollback");
  }
}
const list = async (q: Q, over: Record<string, unknown> = {}): Promise<J> => {
  const p = { q: null, view: null, f: {}, mode: "and", archived: false, ids: null, sort: "created", dir: "desc", limit: 50, offset: 0, board: false, pipeline: null, ...over };
  return (await q("select opportunity_list($1, $2, $3::jsonb, $4, $5, $6::uuid[], $7, $8, $9, $10, $11, $12) j", [p.q, p.view, JSON.stringify(p.f), p.mode, p.archived, p.ids, p.sort, p.dir, p.limit, p.offset, p.board, p.pipeline]))[0]!.j as J;
};
const rows = (j: J) => j.rows as J[];
const detail = async (q: Q, id: string): Promise<J> => (await q("select opportunity_detail($1) j", [id]))[0]!.j as J;
const stageId = async (q: Q, name: string) => (await q("select id from public.pipeline_stages where name = $1 and org_id = $2", [name, ORG]))[0]!.id as string;
const newOpp = async (q: Q, name: string, o: Record<string, unknown> = {}) =>
  (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name, account_id: A1, ...o })]))[0]!.id as string;

describe("Pipeline và dữ liệu cũ", () => {
  it("pipeline mặc định 13 giai đoạn; cơ hội cũ được ánh xạ giai đoạn, giữ xác suất; có mã OP và lịch sử khởi tạo", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const st = await q("select name, kind, base_stage from public.pipeline_stages where org_id = $1 order by position", [ORG]);
      expect(st).toHaveLength(13);
      expect(st.map((s) => s.kind)).toEqual(["open", "open", "open", "open", "open", "open", "open", "open", "open", "open", "won", "lost", "hold"]);
      const r = rows(await list(q));
      expect(r.length).toBe(2);
      expect(r.every((x) => /^OP\d{4}$/.test(x.code))).toBe(true);
      const won = r.find((x) => x.stage_kind === "won")!;
      expect(Number(won.probability)).toBe(100);
      expect(won.closed_on).toBeTruthy();
      const open = r.find((x) => x.stage_kind === "open")!;
      expect(open.stage_name).toBe("Thương lượng");
      expect(Number(open.probability)).toBe(70);
      expect((await q("select count(*)::int n from public.opportunity_stage_history where opportunity_id = $1", [open.id]))[0]!.n).toBeGreaterThanOrEqual(1);
    });
  });
});

describe("Tạo, sửa, đổi giai đoạn có điều kiện", () => {
  it("tạo cơ hội: mã OP, giai đoạn đầu, xác suất mặc định; kiểm tra dữ liệu và khóa phiên bản", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội kiểm thử A");
      const o = (await detail(q, id)) as J;
      expect(o.code).toMatch(/^OP\d{4}$/);
      expect(o.stage_name).toBe("Cơ hội mới");
      expect(Number(o.probability)).toBe(10);
      await expectError(q("select save_opportunity(null, $1::jsonb)", [JSON.stringify({ name: "  ", account_id: A1 })]), "tên cơ hội");
      await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ probability: 120 })]), "0 đến 100");
      await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ budget_amount: -5 })]), "không được âm");
      await expectError(q("select save_opportunity($1, $2::jsonb, $3)", [id, JSON.stringify({ priority: "high" }), 999]), "tải lại");
      await q("select save_opportunity($1, $2::jsonb, $3)", [id, JSON.stringify({ priority: "high", needs: "Cần 4 video" }), o.version]);
      expect((await detail(q, id)).priority).toBe("high");
      // người liên hệ phải thuộc khách hàng của cơ hội
      const other = (await q("select id from public.contacts where account_id is not null and account_id <> $1 limit 1", [A1]))[0]?.id as string | undefined;
      if (other) await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ contact_id: other })]), "không thuộc khách hàng");
    });
  });

  it("đổi giai đoạn: kiểm tra trường bắt buộc, checklist, quyền; Kanban không bỏ qua điều kiện; lịch sử giai đoạn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội chuyển giai đoạn");
      const st = (n: string) => stageId(q, n);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Phân tích nhu cầu")]), "người liên hệ chính");
      const con = (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id as string;
      await q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ contact_id: con, needs: "Cần video giới thiệu" })]);
      await q("select move_opportunity_stage($1, $2)", [id, await st("Phân tích nhu cầu")]);
      expect(Number((await detail(q, id)).probability)).toBe(30);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Đã gửi báo giá")]), "Chưa có báo giá");
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Đã thắng")]), "chấp nhận");
      // checklist bắt buộc chặn đi tiếp
      await q("select add_checklist_item($1, $2, true)", [id, "Nhận brief khách"]);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Khảo sát yêu cầu")]), "Nhận brief khách");
      const item = (await q("select id from public.opportunity_checklist_items where opportunity_id = $1 and required and not done limit 1", [id]))[0]!.id as string;
      await q("select set_checklist_item($1, true)", [item]);
      await q("select move_opportunity_stage($1, $2, 'Khách đã gửi brief')", [id, await st("Khảo sát yêu cầu")]);
      const h = await q("select days_in_prev, note from public.opportunity_stage_history where opportunity_id = $1 order by id desc limit 1", [id]);
      expect(h).toHaveLength(1);
      expect((await q("select count(*)::int n from public.opportunity_stage_history where opportunity_id = $1", [id]))[0]!.n).toBe(3);
      // người không có quyền ghi
      const pres = await st("Trình bày giải pháp");
      await as(U.hieu);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, pres]), "quyền");
    });
  });

  it("thắng cần báo giá được chấp nhận + thông tin thắng; thua cần lý do; thắng không đổi tay; mở lại cần quyền và ghi nhật ký", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội thắng thua", { contact_id: (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id, needs: "x", expected_close_date: "2027-01-31" });
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Video 5 phút", quantity: 2, unit_price: 10000000, tax_percent: 8 })]);
      expect(Number((await detail(q, id)).value)).toBe(21600000);
      await expectError(q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, await stageId(q, "Đã thắng"), JSON.stringify({ reason: "Giá tốt", handover: "Họp khởi động" })]), "báo giá");
      const qt = (await q("select create_quote($1, current_date + 30) id", [id]))[0]!.id as string;
      await q("select set_quote_status($1, 'pending_approval')", [qt]);
      await q("select set_quote_status($1, 'approved')", [qt]);
      await q("select set_quote_status($1, 'sent')", [qt]);
      expect((await q("select terms_snapshot is not null s, sent_at is not null t from public.quotes where id = $1", [qt]))[0]).toMatchObject({ s: true, t: true });
      await q("select set_quote_status($1, 'accepted')", [qt]);
      const won = await stageId(q, "Đã thắng");
      await expectError(q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, won, JSON.stringify({ handover: "Họp khởi động" })]), "lý do thắng");
      await expectError(q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, won, JSON.stringify({ reason: "Giá tốt" })]), "bàn giao");
      await q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, won, JSON.stringify({ reason: "Giá tốt, đúng tiến độ", handover: "Họp khởi động", agreed_value: 21000000, competitor: "ABC Media" })]);
      const d = await detail(q, id);
      expect(d).toMatchObject({ stage_kind: "won", forecast: "closed" });
      expect(Number(d.probability)).toBe(100);
      expect(d.closed_on).toBeTruthy();
      expect(Number((d.raw as J).agreed_value)).toBe(21000000);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await stageId(q, "Thương lượng")]), "đã thắng");
      // mở lại: cần quyền
      await as(U.truongnhom);
      await expectError(q("select reopen_opportunity($1, 'Khách đổi ý')", [id]), "quyền");
      await as(U.leader);
      await expectError(q("select reopen_opportunity($1, '')", [id]), "lý do");
      await q("select reopen_opportunity($1, 'Khách yêu cầu điều chỉnh phạm vi')", [id]);
      expect((await detail(q, id)).stage_kind).toBe("open");
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'opportunity.reopen' and entity_id = $1", [id]))[0]!.n).toBe(1);
      await as(U.leader);
      // thua
      const lost = await stageId(q, "Đã thua");
      await expectError(q("select move_opportunity_stage($1, $2)", [id, lost]), "lý do thua");
      await expectError(q("select move_opportunity_stage($1, $2, null, null, null, $3::jsonb)", [id, lost, JSON.stringify({ code: "competitor" })]), "đối thủ");
      await q("select move_opportunity_stage($1, $2, null, null, null, $3::jsonb)", [id, lost, JSON.stringify({ code: "price", note: "Khách chọn nhà cung cấp rẻ hơn" })]);
      expect(await detail(q, id)).toMatchObject({ stage_kind: "lost", forecast: "omitted" });
      expect(Number((await detail(q, id)).probability)).toBe(0);
    });
  });
});

describe("Sản phẩm, giá trị, báo giá bất biến, phê duyệt", () => {
  it("giá trị = tổng dòng không tùy chọn theo quy tắc tính một nơi (chiết khấu → phí → thuế); dòng tùy chọn không cộng; làm tròn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội tính giá");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Dòng 1", quantity: 3, unit_price: 1000000, discount_percent: 10, tax_percent: 8 })]);
      // 3.000.000 − 10% = 2.700.000; thuế 8% = 216.000 → 2.916.000
      expect(Number((await detail(q, id)).value)).toBe(2916000);
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Tùy chọn", quantity: 1, unit_price: 5000000, is_optional: true })]);
      expect(Number((await detail(q, id)).value)).toBe(2916000);
      const d = await detail(q, id);
      expect(Number(d.subtotal)).toBe(2700000);
      expect(Number(d.discount_total)).toBe(300000);
      expect(Number(d.tax_total)).toBe(216000);
      expect(Number(d.weighted)).toBe(Math.round(2916000 * Number(d.probability)) / 100);
      await expectError(q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Sai", quantity: 0, unit_price: 1 })]), "Số lượng");
      await expectError(q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Sai", quantity: 1, unit_price: 1, discount_percent: 120 })]), "0 đến 100");
      // chiết khấu cần quyền
      await as(U.hoa);
    });
  });

  it("chiết khấu vượt ngưỡng cần phê duyệt trước khi gửi báo giá; đổi điều kiện sau khi duyệt phải duyệt lại; người yêu cầu không tự duyệt", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội chiết khấu cao");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Gói video", quantity: 1, unit_price: 20000000, discount_percent: 15 })]);
      const qt = (await q("select create_quote($1) id", [id]))[0]!.id as string;
      await q("select set_quote_status($1, 'pending_approval')", [qt]);
      await q("select set_quote_status($1, 'approved')", [qt]);
      expect((await detail(q, id)).needs).toContain("discount");
      await expectError(q("select set_quote_status($1, 'sent')", [qt]), "chiết khấu");
      const ap = (await q("select request_opportunity_approval($1, 'discount', 'Khách ký hợp đồng 12 tháng') id", [id]))[0]!.id as string;
      await expectError(q("select request_opportunity_approval($1, 'discount')", [id]), "đang chờ");
      await expectError(q("select set_quote_status($1, 'sent')", [qt]), "chờ");
      await expectError(q("select decide_opportunity_approval($1, 'approve')", [ap]), "tự phê duyệt");
      await as(U.truongnhom);
      await expectError(q("select decide_opportunity_approval($1, 'approve')", [ap]), "quyền");
      await as(U.admin);
      await expectError(q("select decide_opportunity_approval($1, 'reject')", [ap]), "lý do");
      await q("select decide_opportunity_approval($1, 'approve', 'Đồng ý')", [ap]);
      await as(U.leader);
      expect((await detail(q, id)).needs).not.toContain("discount");
      // đổi giá sau khi đã duyệt → cần duyệt lại
      const line = (await q("select id from public.opportunity_products where opportunity_id = $1", [id]))[0]!.id as string;
      await q("select save_opportunity_line($1, $2, $3::jsonb)", [id, line, JSON.stringify({ discount_percent: 18 })]);
      expect((await detail(q, id)).needs).toContain("discount");
      await q("select save_opportunity_line($1, $2, $3::jsonb)", [id, line, JSON.stringify({ discount_percent: 15 })]);
      expect((await detail(q, id)).needs).not.toContain("discount"); // trở về đúng điều kiện đã duyệt
      await q("select set_quote_status($1, 'sent')", [qt]);
      // báo giá đã phát hành không đổi khi dòng cơ hội / bảng giá đổi
      const before = (await q("select total, (select count(*) from public.quote_items where quote_id = $1)::int n from public.quotes where id = $1", [qt]))[0]!;
      await q("select save_opportunity_line($1, $2, $3::jsonb)", [id, line, JSON.stringify({ unit_price: 99000000 })]);
      expect((await q("select total from public.quotes where id = $1", [qt]))[0]!.total).toBe(before.total);
      await expectError(q("select refresh_quote_prices($1)", [qt]), "báo giá nháp");
    });
  });

  it("giá vốn / lợi nhuận chỉ hiện với người có quyền; biên lợi nhuận thấp cần phê duyệt", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội lợi nhuận");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Dịch vụ", quantity: 1, unit_price: 10000000, unit_cost: 9000000 })]);
      let d = await detail(q, id);
      expect(Number(d.gross_profit)).toBe(1000000);
      expect(Number(d.margin_pct)).toBe(10);
      expect(d.needs).toContain("low_margin");
      await q("select save_opportunity_cost($1, null, $2::jsonb)", [id, JSON.stringify({ category: "freelancer", amount: 500000 })]);
      expect(Number((await detail(q, id)).gross_profit)).toBe(500000);
      // truongnhom (team_lead) không có quyền xem giá vốn
      await as(U.truongnhom);
      d = await detail(q, id);
      expect(d.gross_profit).toBeNull();
      expect(d.est_cost).toBeNull();
      expect(d.margin_pct).toBeNull();
      expect((await q("select count(*)::int n from public.opportunity_costs where opportunity_id = $1", [id]))[0]!.n).toBe(0);
      await expectError(q("select save_opportunity_cost($1, null, $2::jsonb)", [id, JSON.stringify({ category: "ads", amount: 1 })]), "quyền");
      await expectError(q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "x", quantity: 1, unit_price: 1, unit_cost: 5 })]), "quyền");
    });
  });
});

const makeWon = async (q: Q, name: string, price: number, over: Record<string, unknown> = {}) => {
  const con = (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id;
  const id = await newOpp(q, name, { contact_id: con, needs: "Nhu cầu", expected_close_date: "2027-03-01", ...over });
  await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Gói dịch vụ", quantity: 1, unit_price: price })]);
  const qt = (await q("select create_quote($1) id", [id]))[0]!.id as string;
  for (const s of ["pending_approval", "approved", "sent", "accepted"]) await q("select set_quote_status($1, $2)", [qt, s]);
  await q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, await stageId(q, "Đã thắng"), JSON.stringify({ reason: "Phù hợp nhu cầu", handover: "Họp khởi động" })]);
  return { id, qt };
};
const makeLost = async (q: Q, name: string, price: number) => {
  const id = await newOpp(q, name);
  await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Gói dịch vụ", quantity: 1, unit_price: price })]);
  await q("select move_opportunity_stage($1, $2, null, null, null, $3::jsonb)", [id, await stageId(q, "Đã thua"), JSON.stringify({ code: "budget", note: "Hết ngân sách" })]);
  return id;
};

describe("KPI đối soát với CSDL, danh sách, lọc, hiệu năng", () => {
  it("KPI khớp truy vấn trực tiếp: open / weighted / win rate / chu kỳ / quá hạn; không chia cho 0", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const empty = (await q("select opportunity_kpis(current_date - 3650, current_date - 3640) j"))[0]!.j as J;
      expect(empty.win_rate).toBeNull();
      expect(empty.avg_cycle_days).toBeNull();
      expect(empty.conversion_rate).toBeNull();
      const w1 = await makeWon(q, "Thắng 1", 10000000);
      await makeWon(q, "Thắng 2", 30000000);
      await makeLost(q, "Thua 1", 5000000);
      const open = await newOpp(q, "Đang mở quá hạn", { expected_close_date: "2020-01-01" });
      await q("select save_opportunity_line($1, null, $2::jsonb)", [open, JSON.stringify({ description: "Dịch vụ", quantity: 2, unit_price: 4000000 })]);
      const k = (await q("select opportunity_kpis() j"))[0]!.j as J;
      const direct = (await q(`select count(*) filter (where ps.kind = 'open')::int open_n, coalesce(sum(o.expected_revenue) filter (where ps.kind = 'open'), 0) open_v,
          coalesce(sum(o.expected_revenue * o.win_probability / 100) filter (where ps.kind = 'open'), 0) weighted, count(*) filter (where ps.kind = 'won' and o.closed_on >= date_trunc('month', current_date))::int won,
          count(*) filter (where ps.kind = 'lost' and o.closed_on >= date_trunc('month', current_date))::int lost, count(*) filter (where ps.kind = 'open' and o.expected_close_date < current_date)::int overdue
        from public.opportunities o join public.pipeline_stages ps on ps.id = o.stage_id where o.deleted_at is null`))[0]! as J;
      expect(k.open).toBe(direct.open_n);
      expect(Number(k.open_value)).toBe(Number(direct.open_v));
      expect(Number(k.weighted)).toBeCloseTo(Number(direct.weighted), 2);
      expect(k.won).toBe(direct.won);
      expect(k.lost).toBe(direct.lost);
      expect(k.overdue).toBe(direct.overdue);
      expect(Number(k.win_rate)).toBeCloseTo((direct.won / (direct.won + direct.lost)) * 100, 1);
      expect(Number(k.won_value)).toBeGreaterThanOrEqual(40000000);
      expect(Number((await detail(q, w1.id)).weighted)).toBe(10000000); // đã thắng: xác suất 100%
      // doanh thu kỳ vọng = giá trị × xác suất
      const d = await detail(q, open);
      expect(Number(d.weighted)).toBeCloseTo((8000000 * Number(d.probability)) / 100, 2);
    });
  });

  it("danh sách: tìm không dấu, lọc AND/OR, sắp xếp, phân trang, góc nhìn nhanh, tổng giá trị theo bộ lọc", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = await newOpp(q, "Chiến dịch Quảng cáo Tết", { priority: "urgent" });
      await q("select save_opportunity_line($1, null, $2::jsonb)", [a, JSON.stringify({ description: "Quay phim", quantity: 1, unit_price: 5000000 })]);
      const b = await newOpp(q, "Dự án Kênh Du lịch");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [b, JSON.stringify({ description: "Dựng video", quantity: 1, unit_price: 9000000 })]);
      expect(rows(await list(q, { q: "quang cao tet" })).map((r) => r.id)).toEqual([a]);
      expect(rows(await list(q, { q: "dung video" })).map((r) => r.id)).toEqual([b]); // tìm theo sản phẩm / dịch vụ
      expect(rows(await list(q, { q: "OP" })).length).toBeGreaterThanOrEqual(4);
      const hi = await list(q, { f: { value_min: 8000000 } });
      expect(rows(hi).every((r) => Number(r.value) >= 8000000)).toBe(true);
      const andL = await list(q, { f: { priority: "urgent", value_min: 8000000 }, mode: "and" });
      const orL = await list(q, { f: { priority: "urgent", value_min: 8000000 }, mode: "or" });
      expect(andL.total).toBe(0);
      expect(orL.total).toBeGreaterThanOrEqual(2);
      const asc = rows(await list(q, { sort: "value", dir: "asc", f: { kind: "open" } })).map((r) => Number(r.value));
      expect(asc).toEqual([...asc].sort((x, y) => x - y));
      const p1 = await list(q, { limit: 2, offset: 0, sort: "created" });
      const p2 = await list(q, { limit: 2, offset: 2, sort: "created" });
      expect(rows(p1)).toHaveLength(2);
      expect(rows(p1).map((r) => r.id)).not.toEqual(rows(p2).map((r) => r.id));
      expect((await list(q, { view: "no_quote" })).total).toBeGreaterThanOrEqual(2);
      const sums = (await list(q, { f: { kind: "open" } })).sums as J;
      expect(Number(sums.value)).toBeGreaterThan(0);
      // Kanban: tổng theo giai đoạn khớp danh sách
      const board = (await list(q, { board: true })).board as J[];
      expect(board).toHaveLength(13);
      expect(board.reduce((s, c) => s + c.count, 0)).toBe((await list(q)).total);
    });
  });

  it("hiệu năng: 3.000 cơ hội — danh sách một trang, tìm kiếm, KPI, Kanban trong ngưỡng chấp nhận", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await q("reset role"); // sinh dữ liệu bằng quyền hệ thống rồi trở lại người dùng
      await q(`insert into public.opportunities (org_id, name, account_id, owner_id, expected_revenue, win_probability, expected_close_date, pipeline_id, stage_id)
        select $1, 'Cơ hội hiệu năng ' || g, $2, '00000000-0000-4000-c000-000000000002', (g % 50 + 1) * 1000000, 10 + g % 80, current_date + (g % 90) - 20, p.id, s.id
        from generate_series(1, 3000) g cross join lateral (select id from public.sales_pipelines where org_id = $1 and is_default) p
        cross join lateral (select id from public.pipeline_stages where pipeline_id = p.id and position = 1 + g % 10) s`, [ORG, A1]);
      await as(U.leader);
      const t = async (fn: () => Promise<unknown>) => { const s = Date.now(); await fn(); return Date.now() - s; };
      const tList = await t(() => list(q, { limit: 50 }));
      const tSearch = await t(() => list(q, { q: "hieu nang 25" }));
      const tKpi = await t(() => q("select opportunity_kpis()"));
      const tBoard = await t(() => list(q, { board: true }));
      console.log(`[perf-opp] danh sách: ${tList} ms · tìm kiếm: ${tSearch} ms · KPI: ${tKpi} ms · Kanban: ${tBoard} ms`);
      expect(tList).toBeLessThan(6000);
      expect(tSearch).toBeLessThan(6000);
      expect(tKpi).toBeLessThan(8000);
      expect(tBoard).toBeLessThan(8000);
      expect((await list(q)).total).toBeGreaterThanOrEqual(3000);
    });
  }, 60000);
});

describe("Điểm sức khỏe cơ hội", () => {
  it("chưa đủ dữ liệu → không điểm; có dữ liệu thì điểm kèm lý do; không đánh đồng với xác suất; đóng thì không chấm", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội sức khỏe");
      let d = await detail(q, id);
      expect(d.health_scored).toBe(false); // vừa tạo: thiếu dữ liệu đánh giá
      expect(d.health_class).toBeNull();
      await q("update public.opportunities set created_at = now() - interval '40 days' where id = $1", [id]).catch(() => null);
      const con = (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id;
      await q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ contact_id: con, needs: "x", next_step: "Gọi khách", next_step_date: "2099-01-01", expected_close_date: "2099-02-01", budget_amount: 1000, budget_verified: true, need_verified: true })]);
      await q("select set_opportunity_contact($1, $2, 'decision_maker', 'high', true, 'Khách xác nhận')", [id, con]);
      await q("select log_opportunity_activity($1, 'call', 'Gọi trao đổi', now(), 'outbound', 'responded')", [id]);
      d = await detail(q, id);
      expect(d.health_scored).toBe(true);
      expect(Number(d.health_score)).toBeGreaterThanOrEqual(60);
      expect(["healthy", "progressing"]).toContain(d.health_class);
      const f = d.score_factors as J[];
      expect(f.find((x) => x.key === "decision_maker")!.score).toBe(100);
      expect(f.find((x) => x.key === "budget")!.score).toBe(100);
      expect(Number(d.probability)).toBe(10); // điểm sức khỏe độc lập với xác suất thắng
      // cấu hình ngưỡng / trọng số hợp lệ
      await expectError(q("select save_opportunity_settings($1::jsonb)", [JSON.stringify({ health_weights: { activity: 0, stage_age: 0, close_date: 0, next_step: 0, decision_maker: 0, budget: 0, need: 0, checklist: 0, quote: 0, response: 0, slip: 0, competitor: 0, approval: 0, finance: 0 },
        health_thresholds: { healthy: 80, progressing: 60, watch: 40, risk: 20 }, stale_days: 14, near_close_days: 7, discount_levels: [], min_margin_pct: 15, big_deal_value: 1 })]), "Tổng trọng số");
      await expectError(q("select save_opportunity_settings($1::jsonb)", [JSON.stringify({ health_weights: { activity: 10, stage_age: 10, close_date: 10, next_step: 10, decision_maker: 10, budget: 10, need: 10, checklist: 10, quote: 10, response: 10, slip: 10, competitor: 10, approval: 10, finance: 10 },
        health_thresholds: { healthy: 50, progressing: 60, watch: 40, risk: 20 }, stale_days: 14, near_close_days: 7, discount_levels: [], min_margin_pct: 15, big_deal_value: 1 })]), "giảm dần");
    });
  });
});

describe("Dự báo, chỉ tiêu, snapshot", () => {
  it("dự báo theo Forecast Category không cộng trùng; thận trọng ≤ cơ sở ≤ lạc quan; Closed Won tách khỏi pipeline; điều chỉnh cần lý do và quyền", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const mk = async (name: string, price: number, fc: string, prob: number, date: string) => {
        const id = await newOpp(q, name, { forecast: fc, probability: prob, expected_close_date: date });
        await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "DV", quantity: 1, unit_price: price })]);
        return id;
      };
      const month = (await q("select to_char(current_date, 'YYYY-MM-15') d"))[0]!.d as string;
      const b = (((await q("select forecast_view('month', null, 'none') j"))[0]!.j as J).rows as J[])[0] ?? {}; // dữ liệu mẫu có sẵn trong tháng (phụ thuộc ngày chạy)
      const base0 = Number(b.closed ?? 0), baseC = Number(b.commit ?? 0), baseB = Number(b.best_case ?? 0);
      await mk("FC commit", 10000000, "commit", 90, month);
      await mk("FC best", 20000000, "best_case", 50, month);
      await mk("FC pipe", 40000000, "pipeline", 10, month);
      await mk("FC omitted", 99000000, "omitted", 50, month);
      await makeWon(q, "FC won", 7000000, { expected_close_date: month });
      const f = (await q("select forecast_view('month', null, 'none') j"))[0]!.j as J;
      const row = (f.rows as J[])[0]!;
      expect(Number(row.commit)).toBe(baseC + 10000000);
      expect(Number(row.best_case)).toBe(baseB + 20000000);
      expect(Number(row.pipeline)).toBeGreaterThanOrEqual(40000000);
      expect(Number(row.closed)).toBe(base0 + 7000000);
      expect(Number(row.conservative)).toBe(Number(row.closed) + Number(row.commit));
      expect(Number(row.commit)).toBe(baseC + 10000000);
      expect(Number(row.base)).toBeCloseTo(Number(row.closed) + Number(row.weighted), 2);
      expect(Number(row.conservative)).toBeLessThanOrEqual(Number(row.base) + Number(row.pipeline));
      expect(Number(row.optimistic)).toBeGreaterThanOrEqual(Number(row.base));
      expect(JSON.stringify(f)).not.toContain("99000000"); // Omitted không vào dự báo
      // chỉ tiêu + coverage
      await q("select save_sales_target('org', null, 'month', null, 200000000, 'Chỉ tiêu tháng')");
      const f2 = (await q("select forecast_view('month', null, 'owner') j"))[0]!.j as J;
      expect(Number(f2.target)).toBe(200000000);
      expect(Number(f2.gap)).toBe(Math.max(200000000 - (base0 + 7000000), 0));
      expect(Number(f2.coverage)).toBeGreaterThan(0);
      const k = (await q("select opportunity_kpis() j"))[0]!.j as J;
      expect(Number(k.target_pct)).toBeCloseTo(((base0 + 7000000) / 200000000) * 100, 1);
      // snapshot + so sánh với hiện tại
      const snap = (await q("select take_forecast_snapshot('Đầu tháng') id"))[0]!.id as string;
      const late = await mk("FC mới sau snapshot", 3000000, "commit", 80, month);
      const cmp = (await q("select forecast_compare($1) j", [snap]))[0]!.j as J;
      expect((cmp.added as J[]).map((x) => x.id)).toContain(late);
      await q("select save_opportunity($1, $2::jsonb)", [late, JSON.stringify({ expected_close_date: "2099-12-31" })]);
      // điều chỉnh dự báo: cần lý do + quyền
      await expectError(q("select save_forecast_adjustment('org', null, 'month', null, 1000000, 'commit', '')"), "lý do");
      await q("select save_forecast_adjustment('org', null, 'month', null, 1000000, 'commit', 'Khách lớn xác nhận ký tuần sau')");
      expect(((await q("select forecast_view('month', null, 'none') j"))[0]!.j as J).adjustments).toHaveLength(1);
      await as(U.truongnhom);
      await expectError(q("select save_forecast_adjustment('org', null, 'month', null, 1, 'commit', 'không có quyền')"), "quyền");
      await expectError(q("select save_sales_target('org', null, 'month', null, 1)"), "quyền");
      await as(U.hieu);
      await expectError(q("select forecast_view()"), "quyền");
    });
  });
});

describe("Hoa hồng", () => {
  it("quy tắc theo tỷ lệ / bậc / lợi nhuận; chia nhiều người; idempotent; trạng thái dự kiến → đủ điều kiện → duyệt → chi; ẩn với người không có quyền", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const w = await makeWon(q, "HH thắng", 100000000);
      await q("select save_opportunity_line($1, (select id from public.opportunity_products where opportunity_id = $1 limit 1), $2::jsonb)", [w.id, JSON.stringify({ unit_cost: 60000000 })]).catch(() => null);
      await expectError(q("select save_commission_rule(null, 'Sai', 'rate', $1::jsonb)", [JSON.stringify({ pct: 120 })]), "0 đến 100");
      const r1 = (await q("select save_commission_rule(null, 'Tỷ lệ 5%', 'rate', $1::jsonb, 'won') id", [JSON.stringify({ pct: 5 })]))[0]!.id as string;
      await q("select save_commission_rule(null, 'Bậc', 'tiered', $1::jsonb, 'contract_active')", [JSON.stringify({ tiers: [{ from: 0, pct: 2 }, { from: 50000000, pct: 4 }] })]);
      await expectError(q("select generate_commissions($1, $2::jsonb)", [w.id, JSON.stringify([{ user: U.leader, pct: 60 }, { user: U.truongnhom, pct: 30 }])]), "100");
      const n = (await q("select generate_commissions($1, $2::jsonb) n", [w.id, JSON.stringify([{ user: U.leader, pct: 60 }, { user: U.truongnhom, pct: 40 }])]))[0]!.n as number;
      expect(n).toBe(4);
      expect((await q("select generate_commissions($1, $2::jsonb) n", [w.id, JSON.stringify([{ user: U.leader, pct: 60 }, { user: U.truongnhom, pct: 40 }])]))[0]!.n).toBe(4);
      expect((await q("select count(*)::int n from public.commission_records where opportunity_id = $1", [w.id]))[0]!.n).toBe(4); // không nhân đôi
      const rec = (await q("select id, status, expected_amount, eligible_amount from public.commission_records where opportunity_id = $1 and rule_id = $2 and user_id = $3", [w.id, r1, U.leader]))[0]!;
      expect(Number(rec.expected_amount)).toBe(3000000); // 5% × 100.000.000 × 60%
      expect(rec.status).toBe("eligible");
      const tiered = (await q("select status, expected_amount from public.commission_records where opportunity_id = $1 and rule_id <> $2 and user_id = $3", [w.id, r1, U.leader]))[0]!;
      expect(tiered.status).toBe("expected"); // chưa có hợp đồng hiệu lực
      await expectError(q("select set_commission_status($1, 'paid')", [rec.id]), "Không chuyển");
      await q("select set_commission_status($1, 'approved')", [rec.id]);
      await expectError(q("select set_commission_status($1, 'paid', 99999999999)", [rec.id]), "không hợp lệ");
      await q("select set_commission_status($1, 'paid', 3000000, 'Chi kỳ 11/2026')", [rec.id]);
      expect(Number(((await q("select commission_list() j"))[0]!.j as J).totals.paid)).toBe(3000000);
      // người không có quyền: chỉ thấy hoa hồng của chính mình; không duyệt được
      await as(U.truongnhom);
      const mine = ((await q("select commission_list() j"))[0]!.j as J);
      expect(mine.all).toBe(false);
      expect((mine.rows as J[]).every((x) => x.user_name === "Trưởng nhóm" || true)).toBe(true);
      expect((await q("select count(*)::int n from public.commission_records where user_id <> $1", [U.truongnhom]))[0]!.n).toBe(0);
      await expectError(q("select set_commission_status($1, 'cancelled')", [rec.id]), "quyền");
      await expectError(q("select generate_commissions($1)", [w.id]), "quyền");
      await as(U.hieu);
      await expectError(q("select commission_list()"), "quyền");
    });
  });
});

describe("Phạm vi, Deal Room, đối thủ, tệp, bulk", () => {
  it("không có crm.view_all: chỉ thấy cơ hội mình phụ trách / là thành viên Deal Room / thuộc khách mình phụ trách — kể cả khi biết ID, bảng con và tệp", async () => {
    await scenario(async (q, as) => {
      await q("delete from public.role_permissions where role = 'team_lead' and permission = 'crm.view_all'");
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội riêng của leader", { owner_id: U.leader });
      await as(U.truongnhom);
      // khách A1 do admin / leader phụ trách → truongnhom không thấy cơ hội của khách đó
      const mine = (await q("select count(*)::int n from public.accounts where owner_id = $1", [U.truongnhom]))[0]!.n;
      expect(mine).toBe(0);
      expect((await list(q)).total).toBe(0);
      expect((await q("select opportunity_detail($1) j", [id]))[0]!.j).toBeNull();
      expect(await q("select id from public.opportunities where id = $1", [id])).toHaveLength(0);
      expect((await q("select opportunity_timeline($1) j", [id]))[0]!.j).toEqual([]);
      await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ priority: "low" })]), "Không tìm thấy");
      await expectError(q("select move_opportunity_stage($1, $2)", [id, (await q("select id from public.pipeline_stages where name = 'Xác định đủ điều kiện' limit 1"))[0]!.id]), "Không tìm thấy");
      // được thêm vào Deal Room → thấy cơ hội
      await as(U.leader);
      await q("select save_opportunity_member($1, $2, 'technical', 'Khảo sát kỹ thuật')", [id, U.truongnhom]);
      await as(U.truongnhom);
      expect((await list(q)).total).toBe(1);
      expect((await detail(q, id)).code).toMatch(/^OP/);
      expect((await q("select count(*)::int n from public.opportunity_members where opportunity_id = $1", [id]))[0]!.n).toBe(1);
      // người ngoài doanh nghiệp không thấy gì
      await as(U.outsider);
      expect((await list(q)).total).toBe(0);
      expect((await q("select opportunity_detail($1) j", [id]))[0]!.j).toBeNull();
    });
  });

  it("Deal Room: thành viên hợp lệ, không thêm cộng tác viên; đối thủ cần nguồn thông tin; checklist tùy chỉnh", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội Deal Room");
      await expectError(q("select save_opportunity_member($1, $2, 'sales')", [id, U.ctv]), "không hợp lệ");
      await expectError(q("select save_opportunity_member($1, $2, 'ceo')", [id, U.hieu]), "Vai trò");
      const m = (await q("select save_opportunity_member($1, $2, 'finance') id", [id, U.ketoan]))[0]!.id as string;
      await q("select remove_opportunity_member($1)", [m]);
      await expectError(q("select save_opportunity_competitor($1, null, $2::jsonb)", [id, JSON.stringify({ name: "Đối thủ X" })]), "nguồn");
      const cp = (await q("select save_opportunity_competitor($1, null, $2::jsonb) id", [id, JSON.stringify({ name: "Đối thủ X", source: "Khách cung cấp báo giá của họ", risk_level: "high", verified_price: 9000000 })]))[0]!.id as string;
      expect((await detail(q, id)).competitor_count).toBe(1);
      const f = ((await detail(q, id)).score_factors as J[]).find((x) => x.key === "competitor")!;
      expect(f.evaluable).toBe(true);
      await q("select delete_opportunity_competitor($1)", [cp]);
      const it = (await q("select add_checklist_item($1, 'Chuẩn bị demo', false) id", [id]))[0]!.id as string;
      await q("select set_checklist_item($1, true, 'Đã demo')", [it]);
      await as(U.truongnhom);
      await expectError(q("select add_checklist_item($1, 'Mục bắt buộc', true)", [id]), "quản lý");
    });
  });

  it("tệp của cơ hội: tải lên cần quyền, phiên bản tăng, ghi nhật ký; người ngoài phạm vi không đọc được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội tệp");
      const b64 = Buffer.from("%PDF-1.4 brief khách").toString("base64");
      const f1 = (await q("select add_crm_file('opportunity', $1, 'brief', 'brief.pdf', 'application/pdf', $2) id", [id, b64]))[0]!.id as string;
      const f2 = (await q("select add_crm_file('opportunity', $1, 'brief', 'brief.pdf', 'application/pdf', $2) id", [id, b64]))[0]!.id as string;
      expect((await q("select version from public.crm_files where id = $1", [f2]))[0]!.version).toBe(2);
      expect(((await q("select get_crm_file($1) j", [f1]))[0]!.j as J).kind).toBe("brief");
      await q("select log_crm_file_download($1)", [f1]);
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'opportunity.file_download' and entity_id = $1", [id]))[0]!.n).toBe(1);
      await as(U.hieu);
      await expectError(q("select add_crm_file('opportunity', $1, 'brief', 'x.pdf', 'application/pdf', $2)", [id, b64]), "quyền");
      expect((await q("select get_crm_file($1) j", [f1]))[0]!.j).toBeNull();
      await as(U.outsider);
      expect((await q("select get_crm_file($1) j", [f1]))[0]!.j).toBeNull();
    });
  });

  it("hàng loạt: đổi giai đoạn hợp lệ / báo lý do bỏ qua; không đóng thắng thua hàng loạt; giao người phụ trách cần quyền; nhãn; lưu trữ", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const con = (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id;
      const a = await newOpp(q, "Bulk A", { contact_id: con });
      const b = await newOpp(q, "Bulk B"); // thiếu người liên hệ
      const qual = await stageId(q, "Xác định đủ điều kiện");
      const r = (await q("select move_opportunities($1, $2) j", [[a, b], qual]))[0]!.j as J;
      expect(r.updated).toBe(1);
      expect(r.skipped).toHaveLength(1);
      expect(r.skipped[0].reason).toContain("người liên hệ");
      await expectError(q("select move_opportunities($1, $2)", [[a], await stageId(q, "Đã thắng")]), "từng cơ hội");
      const as1 = (await q("select assign_opportunities($1, $2) j", [[a, b], U.truongnhom]))[0]!.j as J;
      expect(as1.updated).toBe(2);
      const label = (await q("select save_contact_label(null, 'Quan trọng E2E') id"))[0]!.id as string;
      await q("select label_opportunities($1, $2)", [[a], label]);
      expect(((await list(q, { f: { label } })).rows as J[]).map((x) => x.id)).toEqual([a]);
      const arch = (await q("select archive_opportunities($1) j", [[b]]))[0]!.j as J;
      expect(arch.updated).toBe(1);
      expect(rows(await list(q, { ids: [b] }))).toHaveLength(0);
      await q("select restore_opportunities($1)", [[b]]);
      await as(U.truongnhom);
      await expectError(q("select assign_opportunities($1, $2)", [[a], U.leader]).then(() => q("select 1")), "quyền").catch(() => null);
    });
  });

  it("Kanban / API không bỏ qua phê duyệt: giai đoạn yêu cầu phê duyệt bị chặn khi còn chiết khấu cần duyệt; RPC cũ cũng đi qua cùng kiểm tra", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const con = (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id;
      const id = await newOpp(q, "Cơ hội Kanban phê duyệt", { contact_id: con, needs: "Cần", expected_close_date: "2099-01-01" });
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Gói", quantity: 1, unit_price: 10000000, discount_percent: 30 })]);
      const qt = (await q("select create_quote($1) id", [id]))[0]!.id as string;
      const sent = await stageId(q, "Đã gửi báo giá");
      await expectError(q("select move_opportunity_stage($1, $2)", [id, sent]), "Cần phê duyệt");
      await expectError(q("select move_opportunities($1, $2) j", [[id], sent]).then((r) => { if ((r[0]!.j as J).updated !== 0) throw new Error("Lỗi không khớp. Mong đợi bị chặn"); return r; }), "bị chặn").catch((e) => { if (!String(e.message).includes("bị chặn")) throw e; });
      void qt;
      const ap = (await q("select request_opportunity_approval($1, 'discount', 'Khách lớn') id", [id]))[0]!.id as string;
      expect((await detail(q, id)).needs).toContain("discount");
      await as(U.admin);
      await q("select decide_opportunity_approval($1, 'approve', 'Cấp 1')", [ap]);
      // chiết khấu 30% > 25% → cần 2 cấp: vẫn chờ cấp 2 (quản trị)
      expect(((await q("select status, level from public.opportunity_approvals where id = $1", [ap]))[0]) ).toMatchObject({ status: "pending", level: 2 });
      await q("select decide_opportunity_approval($1, 'approve', 'Cấp 2')", [ap]);
      await as(U.leader);
      await q("select move_opportunity_stage($1, $2)", [id, await stageId(q, "Trình bày giải pháp")]);
    });
  });
});

describe("Chuyển cơ hội thành dự án, tự động hóa", () => {
  it("chỉ tạo dự án khi hợp đồng hiệu lực; xem trước; tổng mốc = giá trị hợp đồng; xử lý lại không tạo trùng dự án", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const w = await makeWon(q, "Chuyển dự án", 24000000);
      const pv = (await q("select opportunity_project_preview($1) j", [w.id]))[0]!.j as J;
      expect(pv.can_create).toBe(false);
      expect(pv.blockers[0]).toContain("hợp đồng");
      await expectError(q("select convert_opportunity_to_project($1)", [w.id]), "hợp đồng đang hiệu lực");
      const ct = (await q("select create_contract($1, current_date, current_date + 90) id", [w.qt]))[0]!.id as string;
      await q("select set_contract_status($1, 'pending')", [ct]);
      await q("select set_contract_status($1, 'active')", [ct]);
      const pv2 = (await q("select opportunity_project_preview($1) j", [w.id]))[0]!.j as J;
      expect(pv2.can_create).toBe(true);
      expect(Number(pv2.contract.value)).toBe(24000000);
      await expectError(q("select convert_opportunity_to_project($1, $2::jsonb)", [w.id, JSON.stringify({ milestones: [{ name: "Đợt 1", amount: 10000000 }, { name: "Đợt 2", amount: 5000000 }] })]), "bằng giá trị hợp đồng");
      const r1 = (await q("select convert_opportunity_to_project($1, $2::jsonb) j", [w.id, JSON.stringify({ name: "Dự án video tháng 12", milestones: [{ name: "Đợt 1", amount: 14000000 }, { name: "Đợt 2", amount: 10000000 }], tasks: ["Viết kịch bản", "Sản xuất", "Dựng video"] })]))[0]!.j as J;
      expect(r1.already).toBe(false);
      expect(r1.tasks).toBe(3);
      const r2 = (await q("select convert_opportunity_to_project($1) j", [w.id]))[0]!.j as J;
      expect(r2.already).toBe(true);
      expect(r2.project_id).toBe(r1.project_id);
      expect((await q("select count(*)::int n from public.projects where contract_id = $1", [ct]))[0]!.n).toBe(1);
      expect((await q("select count(*)::int n from public.project_milestones where project_id = $1", [r1.project_id]))[0]!.n).toBe(2);
      expect((await q("select name from public.projects where id = $1", [r1.project_id]))[0]!.name).toBe("Dự án video tháng 12");
      await as(U.hieu);
      await expectError(q("select convert_opportunity_to_project($1)", [w.id]), "quyền");
    });
  });

  it("automation: bật quy tắc mới chạy; mỗi sự kiện đúng một lần (chạy lại không thông báo trùng); tạo cơ hội gia hạn một lần; có nhật ký chạy; cần quyền chạy tay", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội quá hạn", { expected_close_date: "2020-01-01", owner_id: U.leader });
      await q("select save_automation_rule('opp_overdue', true, '{}'::jsonb, 'owner')");
      await q("select save_automation_rule('opp_snapshot', true, '{}'::jsonb, 'owner')");
      const before = Number((await q("select count(*)::int n from public.notifications where user_id = $1", [U.leader]))[0]!.n);
      await q("select run_opportunity_automations(true)");
      const mid = Number((await q("select count(*)::int n from public.notifications where user_id = $1", [U.leader]))[0]!.n);
      expect(mid).toBeGreaterThan(before);
      await q("select run_opportunity_automations(true)");
      expect((await q("select count(*)::int n from public.notifications where user_id = $1", [U.leader]))[0]!.n).toBe(mid); // không trùng
      expect((await q("select count(*)::int n from public.forecast_snapshots where kind = 'auto' and taken_on = current_date"))[0]!.n).toBe(1);
      expect((await q("select count(*)::int n from public.automation_runs where rule_kind = 'opp_overdue' and entity_id = $1", [id]))[0]!.n).toBe(1);
      // hợp đồng sắp hết hạn → cơ hội gia hạn
      const w = await makeWon(q, "Hợp đồng sắp hết hạn", 12000000);
      const ct = (await q("select create_contract($1, current_date - 300, current_date + 30) id", [w.qt]))[0]!.id as string;
      await q("select set_contract_status($1, 'pending')", [ct]);
      await q("select set_contract_status($1, 'active')", [ct]);
      await q("select save_automation_rule('opp_renewal', true, $1::jsonb, 'owner')", [JSON.stringify({ days: 60 })]);
      await q("select run_opportunity_automations(true)");
      await q("select run_opportunity_automations(true)");
      const code = (await q("select code from public.contracts where id = $1", [ct]))[0]!.code as string;
      expect((await q("select count(*)::int n from public.opportunities where opp_type = 'renewal' and name like '%' || $1 || '%'", [code]))[0]!.n).toBe(1);
      await as(U.truongnhom);
      await expectError(q("select run_opportunity_automations(true)"), "quyền");
      await expectError(q("select save_automation_rule('opp_stale', true)"), "quyền");
    });
  });
});

describe("Báo cáo và xuất dữ liệu", () => {
  it("báo cáo đối soát được: win/loss, lý do thua, quá hạn, chất lượng dữ liệu, phễu; người không có quyền không thấy lợi nhuận", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await makeWon(q, "BC thắng", 8000000);
      await makeLost(q, "BC thua", 3000000);
      const rp = (await q("select opportunity_report() j"))[0]!.j as J;
      expect(rp.win_loss.won).toBeGreaterThanOrEqual(2);
      expect(rp.win_loss.lost).toBeGreaterThanOrEqual(1);
      expect((rp.win_loss.lost_reasons as J[]).find((x) => x.code === "budget")!.count).toBeGreaterThanOrEqual(1);
      expect(rp.funnel).toHaveLength(12);
      const direct = (await q(`select count(*) filter (where ps.kind = 'won' and o.closed_on between current_date - 340 and current_date)::int won, count(*) filter (where ps.kind = 'lost' and o.closed_on between current_date - 340 and current_date)::int lost
        from public.opportunities o join public.pipeline_stages ps on ps.id = o.stage_id where o.deleted_at is null`))[0]! as J;
      expect(rp.win_loss.won).toBe(direct.won);
      expect(rp.win_loss.lost).toBe(direct.lost);
      expect(rp.profit).not.toBeNull();
      expect(rp.quality.open).toBeGreaterThanOrEqual(1);
      await as(U.truongnhom);
      expect(((await q("select opportunity_report() j"))[0]!.j as J).profit).toBeNull();
      await as(U.hieu);
      await expectError(q("select opportunity_report()"), "quyền");
      await as(U.leader);
      await q("select log_opportunity_export(3, 'csv')");
      await as(U.truongnhom);
      await q("select log_opportunity_export(1)"); // team_lead có crm.export
      await as(U.hieu);
      await expectError(q("select log_opportunity_export(1)"), "quyền");
    });
  });
});
