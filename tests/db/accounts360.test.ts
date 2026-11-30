// Kiểm thử Tài khoản / Customer 360 trên CSDL thật: quyền (kể cả truy cập theo ID), quy tắc vòng đời, nhật ký, chấm điểm, lọc / phân trang, hiệu năng.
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

const A1 = "00000000-0000-4000-d000-000000000001"; // Công ty TNHH Nông sản Xanh (có hợp đồng, dự án, thu / công nợ)
const A2 = "00000000-0000-4000-d000-000000000002"; // Công ty Du lịch Mặt Trời (chưa có giao dịch)
const CON1 = "00000000-0000-4000-d100-000000000001";

async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), (u) => switchUser(c, u));
  } finally {
    await c.query("rollback");
  }
}
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const list = async (q: Q, over: Record<string, unknown> = {}): Promise<J> => {
  const p = { q: null, view: null, f: {}, mode: "and", archived: false, ids: null, sort: "name", dir: "asc", limit: 50, offset: 0, ...over };
  return (await q("select account_list($1, $2, $3::jsonb, $4, $5, $6::uuid[], $7, $8, $9, $10) j", [p.q, p.view, JSON.stringify(p.f), p.mode, p.archived, p.ids, p.sort, p.dir, p.limit, p.offset]))[0]!.j as J;
};
const rowsOf = (j: J) => j.rows as J[];
const newAcc = async (q: Q, p: Record<string, unknown>) => (await q("select save_account(null, $1::jsonb) as id", [JSON.stringify(p)]))[0]!.id as string;
const noViewAll = (q: Q) => q("delete from public.role_permissions where role = 'team_lead' and permission = 'crm.view_all'");

describe("Quyền và phạm vi dữ liệu", () => {
  it("Content (không có crm.view) không xem, không ghi được bằng mọi RPC", async () => {
    await scenario(async (q, as) => {
      await as(U.hieu);
      await expectError(q("select account_kpis()"), "Bạn không có quyền xem khách hàng");
      await expectError(list(q), "Bạn không có quyền xem khách hàng");
      await expectError(q("select account_detail($1)", [A1]), "Bạn không có quyền xem khách hàng");
      await expectError(q("select save_account(null, '{\"name\":\"X\"}'::jsonb)"), "Bạn không có quyền thao tác dữ liệu CRM");
      await expectError(q("select assign_accounts(array[$1::uuid], $2)", [A1, U.hoa]), "Bạn không có quyền");
      expect(await q("select id from public.accounts")).toHaveLength(0);
      expect(await q("select account_timeline($1) j", [A1]).then((r) => r[0]!.j)).toEqual([]);
    });
  });

  it("Kế toán xem được (có tiền) nhưng không sửa / giao / lưu trữ; người ngoài doanh nghiệp không thấy gì", async () => {
    await scenario(async (q, as) => {
      await as(U.ketoan);
      const j = await list(q);
      expect(j.total).toBeGreaterThanOrEqual(2);
      expect(rowsOf(j)[0]!.money_ok).toBe(true);
      await expectError(q("select save_account($1, '{\"name\":\"Đổi tên\"}'::jsonb)", [A1]), "Bạn không có quyền thao tác dữ liệu CRM");
      await expectError(q("select set_account_stage($1, 'approached')", [A2]), "Bạn không có quyền thao tác dữ liệu CRM");
      await expectError(q("select archive_accounts(array[$1::uuid])", [A2]), "Bạn không có quyền");
      await as(U.outsider); // quản trị của doanh nghiệp KHÁC: không thấy bất cứ dữ liệu nào của doanh nghiệp này
      expect((await list(q)).total).toBe(0);
      expect((await q("select account_detail($1) j", [A1]))[0]!.j).toBeNull();
      expect(await q("select id from public.accounts where id = $1", [A1])).toHaveLength(0);
      const r = (await q("select assign_accounts(array[$1::uuid], $2) j", [A1, U.outsider]))[0]!.j as J;
      expect(r.updated).toBe(0); // không tác động được lên khách của doanh nghiệp khác
      await as(U.leader);
      expect((await q("select owner_id from public.accounts where id = $1", [A1]))[0]!.owner_id).toBe(U.leader);
    });
  });

  it("không có crm.view_all: chỉ thấy khách mình phụ trách — kể cả khi truy vấn bảng trực tiếp hoặc biết ID", async () => {
    await scenario(async (q, as) => {
      await noViewAll(q);
      await as(U.truongnhom);
      expect((await list(q)).total).toBe(0);
      expect(await q("select id from public.accounts")).toHaveLength(0);
      expect(await q("select id from public.accounts where id = $1", [A1])).toHaveLength(0); // biết ID vẫn không thấy
      expect(await q("select id from public.opportunities")).toHaveLength(0);
      expect(await q("select id from public.contracts")).toHaveLength(0);
      expect(await q("select id from public.contacts where id = $1", [CON1])).toHaveLength(0);
      expect(await q("select account_detail($1) j", [A1]).then((r) => r[0]!.j)).toBeNull();
      expect(await q("select account_timeline($1) j", [A1]).then((r) => r[0]!.j)).toEqual([]);
      expect(await q("select account_finance($1) j", [A1]).then((r) => r[0]!.j)).toBeNull();
      await expectError(q("select log_account_activity($1, 'call', 'Gọi thử')", [A1]), "Không tìm thấy khách hàng");
      await expectError(q("select save_account($1, '{\"name\":\"Chiếm quyền\"}'::jsonb)", [A1]), "Không tìm thấy khách hàng");
      await expectError(q("select save_account_contact($1, null, '{\"last_name\":\"X\"}'::jsonb)", [A1]), "Không tìm thấy khách hàng");
      // được giao thì thấy đúng khách đó và dữ liệu con của khách đó
      await as(U.leader);
      const r = (await q("select assign_accounts(array[$1::uuid], $2) j", [A1, U.truongnhom]))[0]!.j as J;
      expect(r.updated).toBe(1);
      await as(U.truongnhom);
      expect((await list(q)).total).toBe(1);
      expect(await q("select id from public.accounts")).toHaveLength(1);
      expect((await q("select account_detail($1) j", [A1]))[0]!.j).not.toBeNull();
      expect(await q("select id from public.contacts where id = $1", [CON1])).toHaveLength(1);
      expect((await q("select count(*)::int n from public.opportunities where account_id <> $1", [A1]))[0]!.n).toBe(0);
    });
  });

  it("không có finance.view: số tiền bị che ở danh sách, KPI, chi tiết; tab tài chính trả null", async () => {
    await scenario(async (q, as) => {
      await as(U.truongnhom); // team_lead: có crm.view_all nhưng không có finance.view
      const j = await list(q, { ids: [A1] });
      const r = rowsOf(j)[0]!;
      expect(r.money_ok).toBe(false);
      expect(r.revenue).toBeNull();
      expect(r.debt).toBeNull();
      expect(r.credit_limit).toBeNull();
      const k = (await q("select account_kpis() j"))[0]!.j as J;
      expect(k.money_ok).toBe(false);
      expect(k.revenue).toBeNull();
      expect(k.debt).toBeNull();
      expect((await q("select account_finance($1) j", [A1]))[0]!.j).toBeNull();
      const d = (await q("select account_detail($1) j", [A1]))[0]!.j as J;
      expect(d.score_factors.find((f: J) => f.key === "revenue").value).toBeNull();
      expect(((await q("select account_report() j"))[0]!.j as J).top_revenue).toEqual([]);
      await as(U.leader);
      expect(rowsOf(await list(q, { ids: [A1] }))[0]!.money_ok).toBe(true);
      expect(Number(((await q("select account_finance($1) j", [A1]))[0]!.j as J).revenue)).toBeGreaterThan(0);
    });
  });

  it("lưu trữ / khôi phục / cấu hình chấm điểm / xuất chỉ cho người có đúng quyền", async () => {
    await scenario(async (q, as) => {
      await as(U.truongnhom); // có crm.assign + crm.export, không có crm.archive / crm.settings
      await expectError(q("select archive_accounts(array[$1::uuid])", [A2]), "Bạn không có quyền lưu trữ");
      await expectError(q("select restore_accounts(array[$1::uuid])", [A2]), "Bạn không có quyền khôi phục");
      await expectError(list(q, { archived: true }), "Bạn không có quyền xem khách hàng đã lưu trữ");
      await expectError(q("select save_score_settings('{}'::jsonb, '{}'::jsonb, 1, 1, 30)"), "Bạn không có quyền cấu hình chấm điểm");
      await q("select log_account_export(3, 'thử')");
      await as(U.ketoan);
      await q("select log_account_export(1)");
      await as(U.hoa);
      await expectError(q("select log_account_export(1)"), "Bạn không có quyền xuất dữ liệu khách hàng");
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'account.export'"))[0]!.n).toBe(2);
    });
  });
});

describe("Tạo / sửa tài khoản", () => {
  it("mã khách hàng tự tăng, ghi vòng đời + nhật ký; mã số thuế trùng / định dạng sai bị chặn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = await newAcc(q, { name: "  Công ty Alpha  ", tax_code: "0101234567", phones: ["0901112223"], emails: ["a@alpha.example"] });
      const b = await newAcc(q, { name: "Công ty Beta", type: "partner" });
      const ra = (await q("select code, name, stage::text, owner_id from public.accounts where id = $1", [a]))[0]!;
      const rb = (await q("select code from public.accounts where id = $1", [b]))[0]!;
      expect(ra.name).toBe("Công ty Alpha");
      expect(ra.stage).toBe("prospect");
      expect(ra.owner_id).toBe(U.leader); // mặc định người tạo
      expect(Number(String(rb.code).slice(2))).toBe(Number(String(ra.code).slice(2)) + 1);
      expect((await q("select count(*)::int n from public.account_stage_history where account_id = $1 and from_stage is null", [a]))[0]!.n).toBe(1);
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'account.create' and entity_id = $1", [a]))[0]!.n).toBe(1);
      await as(U.leader);
      await expectError(newAcc(q, { name: "Alpha 2", tax_code: "0101234567" }), "Mã số thuế đã có ở khách hàng");
      await expectError(newAcc(q, { name: "Alpha 3", tax_code: "01-ABC" }), "Mã số thuế gồm 10 số");
      await expectError(newAcc(q, { name: "X", emails: ["khong-hop-le"] }), "Email không hợp lệ");
      await expectError(newAcc(q, { name: "X", phones: ["abc"] }), "Số điện thoại không hợp lệ");
      await expectError(newAcc(q, { name: "   " }), "Nhập tên khách hàng");
      await expectError(newAcc(q, { name: "X", segment: "khong-co" }), "Phân khúc không hợp lệ");
      await expectError(newAcc(q, { name: "X", stage: "signed" }), "Khách hàng mới chỉ bắt đầu");
      const dups = (await q("select account_duplicates(null, $1::jsonb) j", [JSON.stringify({ name: "công ty alpha", tax_code: "010 1234 567", phones: ["0901112223"] })]))[0]!.j as J[];
      expect(dups).toHaveLength(1);
      expect(dups[0]!.why).toEqual(expect.arrayContaining(["Trùng mã số thuế", "Trùng tên", "Trùng số điện thoại"]));
      // sửa giữ nguyên MST của chính mình không bị coi là trùng
      await q("select save_account($1, $2::jsonb)", [a, JSON.stringify({ name: "Công ty Alpha Mới", tax_code: "0101234567" })]);
      expect((await q("select name from public.accounts where id = $1", [a]))[0]!.name).toBe("Công ty Alpha Mới");
    });
  });

  it("đổi người phụ trách cần crm.assign; mọi thay đổi vào nhật ký với giá trị trước / sau", async () => {
    await scenario(async (q, as) => {
      await q("delete from public.role_permissions where role = 'team_lead' and permission = 'crm.assign'");
      await as(U.truongnhom); // có crm.manage nhưng đã bị bỏ crm.assign
      const a = await newAcc(q, { name: "Công ty Gamma" });
      await expectError(q("select save_account($1, $2::jsonb)", [a, JSON.stringify({ owner_id: U.hoa })]), "Bạn không có quyền đổi nhân viên phụ trách");
      await expectError(newAcc(q, { name: "Delta", owner_id: U.hoa }), "Bạn không có quyền đổi nhân viên phụ trách");
      await as(U.leader);
      await q("select save_account($1, $2::jsonb)", [a, JSON.stringify({ owner_id: U.hoa, name: "Công ty Gamma 2", priority: "high" })]);
      await as(U.admin);
      const log = (await q("select action, details from public.audit_logs where entity_id = $1 and action like 'account.%' order by id desc limit 1", [a]))[0]!;
      expect(log.action).toBe("account.owner_change");
      const ch = (log.details as J).changes as J;
      expect(ch.owner_id).toEqual({ from: U.truongnhom, to: U.hoa });
      expect(ch.name).toEqual({ from: "Công ty Gamma", to: "Công ty Gamma 2" });
      await as(U.leader);
      await q("select save_account($1, $2::jsonb)", [a, JSON.stringify({ province: "Huế" })]);
      await as(U.admin);
      expect((await q("select action from public.audit_logs where entity_id = $1 order by id desc limit 1", [a]))[0]!.action).toBe("account.update");
      await as(U.leader);
      await expectError(q("select assign_accounts(array[$1::uuid], $2)", [a, "00000000-0000-4000-c000-0000000000ff"]), "Chọn nhân viên phụ trách hợp lệ");
    });
  });
});

describe("Vòng đời khách hàng", () => {
  it("quy tắc chuyển giai đoạn: cần hợp đồng đã ký, cần lý do khi ngừng hợp tác; ghi lịch sử; không áp dụng cho đối thủ", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await expectError(q("select set_account_stage($1, 'signed')", [A2]), "Cần có hợp đồng đã ký");
      await expectError(q("select set_account_stage($1, 'implementing')", [A2]), "Cần có hợp đồng đã ký hoặc dự án");
      await expectError(q("select set_account_stage($1, 'churned')", [A2]), "Nhập lý do ngừng hợp tác");
      await expectError(q("select set_account_stage($1, 'prospect')", [A2]), "Đã ở giai đoạn này");
      await q("select set_account_stage($1, 'consulting', 'Khách yêu cầu tư vấn')", [A2]);
      expect((await q("select stage::text s from public.accounts where id = $1", [A2]))[0]!.s).toBe("consulting");
      const h = (await q("select from_stage::text f, to_stage::text t, note from public.account_stage_history where account_id = $1 order by id desc limit 1", [A2]))[0]!;
      expect(h).toMatchObject({ f: "prospect", t: "consulting", note: "Khách yêu cầu tư vấn" });
      // có hợp đồng đã ký → được chuyển sang Đã ký
      await c.query("reset role"); // quay về quyền hệ thống để dựng hợp đồng mẫu
      const opp = (await q("select id from public.opportunities where account_id = $1 limit 1", [A2]))[0]!.id as string;
      await q("insert into public.contracts (org_id, code, opportunity_id, status, initial_value, current_value, effective_date, expiry_date) values ($1, 'HD-TEST-1', $2, 'active', 10000000, 10000000, current_date, current_date + 20)", [ORG, opp]);
      await as(U.leader);
      await q("select set_account_stage($1, 'signed')", [A2]);
      expect((await q("select stage::text s from public.accounts where id = $1", [A2]))[0]!.s).toBe("signed");
      // hợp đồng sắp hết hạn được đánh dấu
      expect(rowsOf(await list(q, { ids: [A2] }))[0]).toMatchObject({ contract_count: 1, contract_active: 1, expiring30: true });
      expect((await list(q, { view: "expiring" })).total).toBe(1);
      // ngừng hợp tác → is_active false; quay lại → true
      await q("select set_account_stage($1, 'churned', 'Chuyển sang đối thủ')", [A2]);
      expect((await q("select is_active from public.accounts where id = $1", [A2]))[0]!.is_active).toBe(false);
      expect((await list(q, { view: "churned" })).total).toBe(1);
      await q("select set_account_stage($1, 'caring')", [A2]);
      expect((await q("select is_active from public.accounts where id = $1", [A2]))[0]!.is_active).toBe(true);
      const comp = await newAcc(q, { name: "Đối thủ X", type: "competitor" });
      await expectError(q("select set_account_stage($1, 'approached')", [comp]), "Vòng đời chỉ áp dụng cho khách hàng");
    });
  });

  it("thao tác hàng loạt: báo rõ dòng bị bỏ qua và lý do; lưu trữ chặn khi còn hợp đồng / dự án / cơ hội mở; khôi phục", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const free = await newAcc(q, { name: "Khách trống 1" });
      const comp = await newAcc(q, { name: "Đối thủ Y", type: "competitor" });
      const r = (await q("select set_accounts_stage(array[$1::uuid, $2::uuid, $3::uuid], 'approached') j", [free, comp, A2]))[0]!.j as J;
      expect(r.updated).toBe(2);
      expect(r.skipped).toHaveLength(1);
      expect(r.skipped[0].reason).toMatch(/Vòng đời chỉ áp dụng/);
      await expectError(q("select set_accounts_stage(array[]::uuid[], 'approached')"), "Chọn ít nhất một khách hàng");
      const arch = (await q("select archive_accounts(array[$1::uuid, $2::uuid, $3::uuid]) j", [free, A1, A2]))[0]!.j as J;
      expect(arch.archived).toBe(1); // chỉ khách trống
      expect(arch.skipped.map((s: J) => s.reason).join("|")).toMatch(/hợp đồng đang hiệu lực|dự án đang thực hiện|cơ hội kinh doanh đang mở/);
      expect(await q("select id from public.accounts where id = $1", [free])).toHaveLength(0); // khỏi danh sách thường
      expect(rowsOf(await list(q, { archived: true })).map((x) => x.id)).toEqual([free]);
      await as(U.admin);
      expect((await q("select action from public.audit_logs where entity_id = $1 order by id desc limit 1", [free]))[0]!.action).toBe("account.archive");
      await as(U.leader);
      expect(((await q("select restore_accounts(array[$1::uuid]) j", [free]))[0]!.j as J).restored).toBe(1);
      expect((await list(q, { ids: [free] })).total).toBe(1);
      await as(U.admin);
      expect((await q("select action from public.audit_logs where entity_id = $1 order by id desc limit 1", [free]))[0]!.action).toBe("account.restore");
    });
  });
});

describe("Danh sách, tìm kiếm, lọc, phân trang", () => {
  it("tìm theo tên / mã / MST / email / điện thoại / website / người liên hệ; số đếm và p_ids", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const byTax = await list(q, { q: "0312345678" });
      expect(rowsOf(byTax).map((r) => r.id)).toEqual([A1]);
      expect(rowsOf(await list(q, { q: "nongsanxanh.example" })).map((r) => r.id)).toEqual([A1]); // email / website
      expect(rowsOf(await list(q, { q: "0987654321" })).map((r) => r.id)).toEqual([A2]); // điện thoại
      expect(rowsOf(await list(q, { q: "Minh Tuấn" })).map((r) => r.id)).toEqual([A2]); // người liên hệ
      const code = rowsOf(await list(q, { ids: [A1] }))[0]!.code as string;
      expect(rowsOf(await list(q, { q: code })).map((r) => r.id)).toEqual([A1]);
      expect((await list(q, { q: "không-tồn-tại-xyz" })).total).toBe(0);
      expect((await list(q, { q: "%" })).total).toBe(0); // ký tự đặc biệt không thành mẫu so khớp
      const j = await list(q);
      expect(j.counts.all).toBe(j.total);
      expect(j.counts.customers).toBeLessThanOrEqual(j.counts.all);
      expect((await list(q, { ids: [A2] })).total).toBe(1);
    });
  });

  it("phân trang phía máy chủ, sắp xếp, lọc AND / OR", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      for (let i = 1; i <= 25; i++) await newAcc(q, { name: `Phân trang ${String(i).padStart(2, "0")}`, province: i % 2 ? "Hà Nội" : "Đà Nẵng" });
      const p1 = await list(q, { q: "Phân trang", limit: 10, offset: 0 });
      const p3 = await list(q, { q: "Phân trang", limit: 10, offset: 20 });
      expect(p1.total).toBe(25);
      expect(rowsOf(p1)).toHaveLength(10);
      expect(rowsOf(p3)).toHaveLength(5);
      expect(rowsOf(p1)[0]!.name).toBe("Phân trang 01");
      expect(rowsOf(await list(q, { q: "Phân trang", sort: "name", dir: "desc", limit: 1 }))[0]!.name).toBe("Phân trang 25");
      const hn = await list(q, { q: "Phân trang", f: { province: "hà nội" } });
      expect(hn.total).toBe(13);
      // AND: Hà Nội & ưu tiên cao = 0; OR: Hà Nội hoặc Đà Nẵng = 25
      expect((await list(q, { q: "Phân trang", f: { province: "Hà Nội", priority: "high" } })).total).toBe(0);
      expect((await list(q, { q: "Phân trang", f: { province: "Hà Nội", priority: "high" }, mode: "or" })).total).toBe(13);
      expect((await list(q, { q: "Phân trang", f: { province: "Hà Nội", types: ["partner"] }, mode: "or" })).total).toBe(13);
      expect((await list(q, { f: { owner: "none" } })).total).toBe(0);
      expect((await list(q, { f: { created_from: "2999-01-01" } })).total).toBe(0);
      expect((await list(q, { f: { rev_min: "1" } })).total).toBeGreaterThanOrEqual(1);
      await expectError(list(q, { f: { owner: "khong-phai-uuid" } }), "22P02"); // giá trị được ép kiểu — không chèn được câu lệnh
      expect((await list(q, { f: { province: "'; drop table public.accounts; --" } })).total).toBe(0); // chuỗi đưa vào chỉ là giá trị so khớp
      expect((await q("select count(*)::int n from public.accounts"))[0]!.n).toBeGreaterThanOrEqual(2);
    });
  });

  it("KPI: so sánh kỳ trước chỉ có khi có dữ liệu kỳ trước; tỷ lệ null khi thiếu mẫu", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const k = (await q("select account_kpis() j"))[0]!.j as J;
      expect(k.total).toBeGreaterThanOrEqual(2);
      expect(k.new_prev_month).toBe(0);
      expect(k.growth_pct).toBeNull(); // không bịa tăng trưởng khi tháng trước = 0
      expect(k.retention_pct).toBeNull();
      expect(k.money_ok).toBe(true);
    });
  });
});

describe("Chấm điểm khách hàng", () => {
  it("chưa có giao dịch → 'chưa đủ dữ liệu'; có giao dịch → điểm + nguyên nhân; thay cấu hình đổi phân nhóm; cấu hình sai bị chặn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a2 = rowsOf(await list(q, { ids: [A2] }))[0]!;
      expect(a2.scored).toBe(false);
      expect(a2.score).toBeNull();
      expect(a2.tier).toBeNull();
      const d1 = (await q("select account_detail($1) j", [A1]))[0]!.j as J;
      expect(d1.scored).toBe(true);
      expect(d1.score).toBeGreaterThanOrEqual(0);
      expect(d1.score).toBeLessThanOrEqual(100);
      expect(d1.score_factors.map((f: J) => f.key)).toEqual(["revenue", "frequency", "payment", "debt", "interaction", "contract", "renewal", "satisfaction"]);
      expect(d1.score_factors.find((f: J) => f.key === "satisfaction").evaluable).toBe(false); // chưa có nguồn dữ liệu hài lòng
      expect(d1.score_settings.computed_at).toBeTruthy();
      // đưa mọi ngưỡng xuống thấp → khách đang chấm điểm thành VIP
      await q("select save_score_settings($1::jsonb, $2::jsonb, 500000000, 1000000000, 30)", [
        JSON.stringify({ revenue: 20, frequency: 10, payment: 20, debt: 15, interaction: 15, contract: 10, renewal: 10 }),
        JSON.stringify({ vip: 5, strategic: 4, high_potential: 3, normal: 2, needs_care: 1 }),
      ]);
      expect(((await q("select account_detail($1) j", [A1]))[0]!.j as J).tier).toBe("vip");
      expect((await list(q, { view: "vip" })).total).toBeGreaterThanOrEqual(1);
      await as(U.admin);
      expect((await q("select action from public.audit_logs where action = 'account.score_settings' limit 1")).length).toBe(1);
      await as(U.leader);
      await expectError(q("select save_score_settings($1::jsonb, $2::jsonb, 1, 1, 30)", [JSON.stringify({ revenue: 10, frequency: 10, payment: 10, debt: 10, interaction: 10, contract: 10, renewal: 10 }), JSON.stringify({ vip: 50, strategic: 60, high_potential: 40, normal: 30, needs_care: 20 })]), "Ngưỡng điểm phải giảm dần");
      await expectError(q("select save_score_settings($1::jsonb, $2::jsonb, 1, 1, 30)", [JSON.stringify({ revenue: 0, frequency: 0, payment: 0, debt: 0, interaction: 0, contract: 0, renewal: 0 }), JSON.stringify({ vip: 80, strategic: 70, high_potential: 60, normal: 40, needs_care: 20 })]), "Tổng trọng số");
      await expectError(q("select save_score_settings($1::jsonb, $2::jsonb, 1, 1, 30)", [JSON.stringify({ revenue: 101, frequency: 0, payment: 0, debt: 0, interaction: 0, contract: 0, renewal: 0 }), JSON.stringify({ vip: 80, strategic: 70, high_potential: 60, normal: 40, needs_care: 20 })]), "phải từ 0 đến 100");
    });
  });
});

describe("Tương tác, người liên hệ, công việc", () => {
  it("ghi tương tác cập nhật ngày tương tác gần nhất và bỏ cờ 'chưa chăm sóc'; chặn tương lai và người liên hệ lạ", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      expect(rowsOf(await list(q, { ids: [A2] }))[0]!.uncared).toBe(true);
      await q("select log_account_activity($1, 'call', 'Gọi hỏi thăm', null, null)", [A2]);
      const r = rowsOf(await list(q, { ids: [A2] }))[0]!;
      expect(r.uncared).toBe(false);
      expect(r.last_interaction).toBeTruthy();
      await expectError(q("select log_account_activity($1, 'call', 'Tương lai', now() + interval '3 days')", [A2]), "không được ở tương lai");
      await expectError(q("select log_account_activity($1, 'call', ' ')", [A2]), "Nhập nội dung tương tác");
      await expectError(q("select log_account_activity($1, 'khac-la', 'x')", [A2]), "Loại tương tác không hợp lệ");
      await expectError(q("select log_account_activity($1, 'call', 'x', null, $2)", [A2, CON1]), "Người liên hệ không thuộc khách hàng này");
      const tl = (await q("select account_timeline($1) j", [A2]))[0]!.j as J[];
      expect(tl.some((x) => x.kind === "activity:call" && x.detail === "Gọi hỏi thăm")).toBe(true);
      // đưa vào công việc đã hoàn thành cũng tính là tương tác
      expect((await list(q, { view: "uncared" })).rows.some((x: J) => x.id === A2)).toBe(false);
    });
  });

  it("chỉ một người liên hệ chính mỗi khách hàng; email / điện thoại sai bị chặn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const c2 = (await q("select save_account_contact($1, null, $2::jsonb) id", [A1, JSON.stringify({ last_name: "Lê", first_name: "Hoa", is_primary: true, is_decision_maker: true, emails: ["hoa@nongsanxanh.example"] })]))[0]!.id as string;
      const prim = await q("select id from public.contacts where account_id = $1 and is_primary and deleted_at is null", [A1]);
      expect(prim.map((p) => p.id)).toEqual([c2]);
      expect(rowsOf(await list(q, { ids: [A1] }))[0]!.primary_contact_id).toBe(c2);
      await expectError(q("select save_account_contact($1, null, $2::jsonb)", [A1, JSON.stringify({ last_name: "Z", emails: ["sai"] })]), "Email không hợp lệ");
      await expectError(q("select save_account_contact($1, null, $2::jsonb)", [A1, JSON.stringify({ last_name: " " })]), "Nhập họ tên");
      await expectError(q("select save_account_contact($1, $2, $3::jsonb)", [A2, c2, JSON.stringify({ last_name: "Lê" })]), "Không tìm thấy người liên hệ"); // sai khách hàng
    });
  });

  it("cấu hình cá nhân và góc nhìn: riêng từng người, dùng chung chỉ người quản lý được lưu", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await q("select set_pref('account.kpis', '[\"total\",\"vip\"]'::jsonb)");
      await q("select save_account_view('Khách nợ', 'loc=has_debt', false)");
      await q("select save_account_view('Cả công ty', 'loc=vip', true)");
      await as(U.ketoan);
      expect(await q("select key from public.user_prefs")).toHaveLength(0); // không thấy cấu hình người khác
      const v = await q("select name, shared from public.saved_views where scope = 'account' order by name");
      expect(v).toEqual([{ name: "Cả công ty", shared: true }]); // chỉ thấy góc nhìn dùng chung
      await expectError(q("select save_account_view('Của kế toán', 'loc=vip', true)"), "Chỉ người quản lý CRM");
      await expectError(q("select set_pref('khong hop le!', '1'::jsonb)"), "check");
      await as(U.hieu);
      await expectError(q("select save_account_view('x', '', false)"), "Bạn không có quyền");
    });
  });
});

describe("Báo cáo", () => {
  it("báo cáo có dữ liệu thật, tỷ lệ null khi thiếu mẫu, CLV chỉ khi đủ mẫu; khoảng thời gian sai bị chặn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const r = (await q("select account_report() j"))[0]!.j as J;
      expect(r.growth).toHaveLength(12);
      expect(r.by_stage.length).toBeGreaterThan(0);
      expect(r.clv.enough).toBe(false); // < 5 khách có doanh thu trong dữ liệu mẫu cơ bản
      expect(r.top_revenue.length).toBeGreaterThanOrEqual(1);
      expect(r.by_owner[0]).toHaveProperty("conversion_pct");
      await expectError(q("select account_report('2026-12-31', '2026-01-01')"), "Khoảng thời gian không hợp lệ");
    });
  });
});

describe("Hiệu năng với bộ dữ liệu lớn", () => {
  it("5.000 tài khoản: danh sách phân trang, tìm kiếm, KPI trong ngưỡng chấp nhận", async () => {
    await scenario(async (q, as) => {
      await q(
        `insert into public.accounts (org_id, name, type, tax_code, phones, emails, owner_id, stage, province, created_at)
         select $1, 'Khách quy mô ' || g, (array['customer','customer','customer','partner','competitor'])[1 + g % 5]::public.account_type, lpad((1000000000 + g)::text, 10, '0'),
                array['09' || lpad(g::text, 8, '0')], array['kh' || g || '@scale.example'], $2,
                (array['prospect','approached','consulting','quoted','negotiating','signed','implementing','caring','renewed','churned'])[1 + g % 10]::public.account_stage,
                (array['Hà Nội','TP. Hồ Chí Minh','Đà Nẵng'])[1 + g % 3], now() - (g % 400) * interval '1 day'
         from generate_series(1, 5000) g`,
        [ORG, U.leader],
      );
      await q("analyze public.accounts");
      await as(U.leader);
      const t0 = performance.now();
      const j = await list(q, { limit: 20, offset: 2000, sort: "created", dir: "desc" });
      const t1 = performance.now();
      const s = await list(q, { q: "Khách quy mô 4999" });
      const t2 = performance.now();
      const k = (await q("select account_kpis() j"))[0]!.j as J;
      const t3 = performance.now();
      expect(j.total).toBeGreaterThanOrEqual(5002);
      expect(rowsOf(j)).toHaveLength(20);
      expect(s.total).toBe(1);
      expect(k.total).toBeGreaterThanOrEqual(5002);
      // ngưỡng rộng để không chập chờn trên máy chậm; số liệu thật được in ra để theo dõi
      console.log(`[perf] danh sách trang 100/250: ${Math.round(t1 - t0)} ms · tìm kiếm: ${Math.round(t2 - t1)} ms · KPI: ${Math.round(t3 - t2)} ms`);
      expect(t1 - t0).toBeLessThan(5000);
      expect(t2 - t1).toBeLessThan(5000);
      expect(t3 - t2).toBeLessThan(5000);
    });
  });
});
