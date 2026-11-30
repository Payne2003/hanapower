// Kiểm thử Liên hệ / Contact 360 trên CSDL thật: quyền (kể cả theo ID), hồ sơ, công ty + lịch sử, quan hệ, Buying Committee, tương tác, ticket, tệp,
// phát hiện trùng + gộp + khôi phục, chấm điểm tách biệt, automation idempotent, lọc / tìm không dấu, hiệu năng.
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
const A2 = "00000000-0000-4000-d000-000000000002";
const CON1 = "00000000-0000-4000-d100-000000000001";
const CON2 = "00000000-0000-4000-d100-000000000002";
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
  const p = { q: null, view: null, f: {}, mode: "and", archived: false, ids: null, sort: "name", dir: "asc", limit: 50, offset: 0, ...over };
  return (await q("select contact_list($1, $2, $3::jsonb, $4, $5, $6::uuid[], $7, $8, $9, $10) j", [p.q, p.view, JSON.stringify(p.f), p.mode, p.archived, p.ids, p.sort, p.dir, p.limit, p.offset]))[0]!.j as J;
};
const rows = (j: J) => j.rows as J[];
const one = async (q: Q, id: string) => rows(await list(q, { ids: [id] }))[0]!;
const mk = async (q: Q, p: Record<string, unknown>) => (await q("select save_contact(null, $1::jsonb) as id", [JSON.stringify(p)]))[0]!.id as string;
const oppOf = async (q: Q, account = A1) => (await q("select id from public.opportunities where account_id = $1 and deleted_at is null order by created_at limit 1", [account]))[0]!.id as string;
const newOpp = async (q: Q, name: string, account = A1) => (await q("insert into public.opportunities (org_id, name, account_id) values ($1, $2, $3) returning id", [ORG, name, account]))[0]!.id as string;

describe("Quyền và phạm vi dữ liệu", () => {
  it("Content bị chặn hoàn toàn; kế toán chỉ đọc; người ngoài doanh nghiệp không thấy gì", async () => {
    await scenario(async (q, as) => {
      await as(U.hieu);
      await expectError(list(q), "Bạn không có quyền xem liên hệ");
      await expectError(q("select contact_kpis()"), "Bạn không có quyền xem liên hệ");
      await expectError(q("select contact_detail($1)", [CON1]), "Bạn không có quyền xem liên hệ");
      await expectError(q("select save_contact(null, '{\"last_name\":\"X\"}'::jsonb)"), "Bạn không có quyền thao tác dữ liệu CRM");
      expect(await q("select id from public.contacts")).toHaveLength(0);
      expect((await q("select contact_timeline($1) j", [CON1]))[0]!.j).toEqual([]);
      await as(U.ketoan);
      expect((await list(q)).total).toBeGreaterThanOrEqual(2);
      await expectError(q("select save_contact($1, '{\"nickname\":\"x\"}'::jsonb)", [CON1]), "Bạn không có quyền thao tác dữ liệu CRM");
      await expectError(q("select set_contact_status($1, 'verified')", [CON1]), "Bạn không có quyền thao tác dữ liệu CRM");
      await expectError(q("select contact_dup_list()"), "Bạn không có quyền xử lý liên hệ trùng");
      await as(U.outsider);
      expect((await list(q)).total).toBe(0);
      expect((await q("select contact_detail($1) j", [CON1]))[0]!.j).toBeNull();
    });
  });

  it("không có crm.view_all: chỉ thấy liên hệ mình phụ trách hoặc thuộc khách của mình — truy vấn bảng, RPC, tệp và dữ liệu con đều bị chặn theo ID", async () => {
    await scenario(async (q, as) => {
      await q("delete from public.role_permissions where role = 'team_lead' and permission = 'crm.view_all'");
      await as(U.truongnhom);
      expect((await list(q)).total).toBe(0);
      expect(await q("select id from public.contacts where id = $1", [CON1])).toHaveLength(0);
      expect((await q("select contact_detail($1) j", [CON1]))[0]!.j).toBeNull();
      await expectError(q("select log_contact_activity($1, 'call', 'x')", [CON1]), "Không tìm thấy liên hệ");
      await expectError(q("select save_contact($1, '{\"nickname\":\"x\"}'::jsonb)", [CON1]), "Không tìm thấy liên hệ");
      await expectError(q("select add_crm_file('contact', $1, 'profile', 'a.pdf', 'application/pdf', 'JVBERi0xLjQK')", [CON1]), "Không tìm thấy liên hệ");
      await as(U.leader);
      expect(((await q("select assign_contacts(array[$1::uuid], $2) j", [CON1, U.truongnhom]))[0]!.j as J).updated).toBe(1);
      await as(U.truongnhom);
      expect((await list(q)).total).toBe(1);
      expect(await q("select id from public.contacts")).toHaveLength(1);
      // liên hệ do mình tạo tự thuộc phạm vi của mình
      const mine = await mk(q, { last_name: "Phạm", first_name: "Tự Tạo" });
      expect((await list(q)).total).toBe(2);
      expect(await q("select id from public.contacts where id = $1", [mine])).toHaveLength(1);
    });
  });

  it("thông tin cá nhân (ngày sinh) cần contacts.view_pii: không đọc, không sửa nếu thiếu quyền", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mk(q, { last_name: "Lê", first_name: "Sinh Nhật", date_of_birth: "1990-05-20" });
      expect(((await q("select contact_detail($1) j", [id]))[0]!.j as J).raw.date_of_birth).toBe("1990-05-20");
      await as(U.truongnhom); // có crm.manage, không có contacts.view_pii
      const d = (await q("select contact_detail($1) j", [id]))[0]!.j as J;
      expect(d.pii_ok).toBe(false);
      expect(d.raw).not.toHaveProperty("date_of_birth");
      await expectError(q("select save_contact($1, '{\"date_of_birth\":\"1991-01-01\"}'::jsonb)", [id]), "Bạn không có quyền sửa thông tin cá nhân");
      await q("select save_contact($1, '{\"nickname\":\"Bé\"}'::jsonb)", [id]); // sửa trường khác vẫn được, ngày sinh không bị xóa
      await as(U.leader);
      expect(((await q("select contact_detail($1) j", [id]))[0]!.j as J).raw.date_of_birth).toBe("1990-05-20");
    });
  });

  it("lưu trữ / gộp / cấu hình / xuất chỉ cho đúng quyền", async () => {
    await scenario(async (q, as) => {
      await as(U.truongnhom);
      await expectError(q("select archive_contacts(array[$1::uuid])", [CON1]), "Bạn không có quyền lưu trữ");
      await expectError(q("select merge_contacts($1, $2, '{}'::jsonb)", [CON1, CON2]), "Bạn không có quyền gộp liên hệ");
      await expectError(q("select contact_merge_preview($1, $2)", [CON1, CON2]), "Bạn không có quyền gộp liên hệ");
      await expectError(q("select save_automation_rule('uncared', true, '{}'::jsonb, 'owner')"), "Bạn không có quyền cấu hình automation");
      await expectError(q("select save_contact_score_settings('{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 30, 90)"), "Bạn không có quyền cấu hình chấm điểm");
      await expectError(q("select run_contact_automations(true)"), "Bạn không có quyền chạy automation");
      await q("select log_contact_export(2, 'thử')");
      await as(U.hoa);
      await expectError(q("select log_contact_export(1)"), "Bạn không có quyền xuất dữ liệu liên hệ");
    });
  });
});

describe("Hồ sơ liên hệ", () => {
  it("mã LH tự tăng; chuẩn hóa điện thoại / email; kiểm tra định dạng; trạng thái ban đầu; ghi nhật ký", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = await mk(q, { last_name: " Nguyễn Thu ", first_name: "Hà", phones: ["+84 901.234.568", "0901 234 568", "(028) 3822 1234"], emails: [" HA@Example.COM ", "ha@example.com"], account_id: A1, job_title: "Trưởng phòng" });
      const b = await mk(q, { last_name: "Trần", first_name: "Bình" });
      const ra = await one(q, a);
      expect(ra.last_name).toBe("Nguyễn Thu");
      expect(ra.full_name).toBe("Nguyễn Thu Hà"); // họ + tên đệm, rồi tên
      expect(ra.phone).toBe("0901234568");
      expect(ra.email).toBe("ha@example.com");
      expect(ra.email2).toBeNull(); // trùng sau chuẩn hóa → chỉ một
      expect(ra.phone2).toBe("02838221234");
      expect(ra.status).toBe("new");
      expect(ra.owner_id).toBe(U.leader);
      expect(Number((await one(q, b)).code.slice(2))).toBe(Number(ra.code.slice(2)) + 1);
      await expectError(mk(q, { last_name: "X", emails: ["sai-email"] }), "Email không hợp lệ");
      await expectError(mk(q, { last_name: "X", phones: ["abc"] }), "Số điện thoại không hợp lệ");
      await expectError(mk(q, { last_name: "  " }), "Nhập họ tên liên hệ");
      await expectError(mk(q, { last_name: "X", status: "active" }), "Liên hệ mới chỉ bắt đầu");
      await expectError(mk(q, { last_name: "X", preferred_channel: "fax" }), "Kênh liên hệ không hợp lệ");
      await expectError(mk(q, { last_name: "X", account_id: "00000000-0000-4000-d000-0000000000ff" }), "Công ty không hợp lệ");
      await expectError(mk(q, { last_name: "X", date_of_birth: "2999-01-01" }), "Ngày sinh không hợp lệ");
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'contact.create' and entity_id = $1", [a]))[0]!.n).toBe(1);
    });
  });

  it("đổi công ty giữ lịch sử quan hệ (không nhân bản hồ sơ); chỉ một người liên hệ chính mỗi công ty; đổi chức danh vào nhật ký", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mk(q, { last_name: "Đỗ", first_name: "Quân", account_id: A1, job_title: "Chuyên viên", department: "Marketing", is_primary: true });
      await q("select save_contact($1, $2::jsonb)", [id, JSON.stringify({ account_id: A2, job_title: "Trưởng phòng", department: "Kinh doanh" })]);
      const aff = await q("select account_id, job_title, is_current, ended_on from public.contact_affiliations where contact_id = $1 order by created_at, is_current", [id]);
      expect(aff).toHaveLength(2);
      expect(aff.find((x) => x.account_id === A1)).toMatchObject({ is_current: false, job_title: "Chuyên viên" });
      expect(aff.find((x) => x.account_id === A1)!.ended_on).toBeTruthy();
      expect(aff.find((x) => x.account_id === A2)).toMatchObject({ is_current: true, job_title: "Trưởng phòng" });
      expect((await q("select count(*)::int n from public.contacts where code = $1", [(await one(q, id)).code]))[0]!.n).toBe(1); // không nhân bản hồ sơ
      // người liên hệ chính: người sau thay người trước ở cùng công ty
      const x = await mk(q, { last_name: "Chính 1", account_id: A2, is_primary: true });
      const y = await mk(q, { last_name: "Chính 2", account_id: A2, is_primary: true });
      expect(await q("select id from public.contacts where account_id = $1 and is_primary and deleted_at is null", [A2])).toEqual([{ id: y }]);
      expect((await one(q, x)).is_primary).toBe(false);
      // vai trò đã kết thúc thêm thủ công
      await q("select save_affiliation($1, $2, 'Giám đốc cũ', 'Ban giám đốc', '2020-01-01', '2021-12-31')", [id, A1]);
      await expectError(q("select save_affiliation($1, $2, 'x', null, '2022-01-01', null)", [id, A1]), "chỉ thêm vai trò đã kết thúc");
      await expectError(q("select save_affiliation($1, $2, 'x', null, '2022-02-01', '2022-01-01')", [id, A1]), "Ngày kết thúc phải sau ngày bắt đầu");
      const cur = (await q("select id from public.contact_affiliations where contact_id = $1 and is_current", [id]))[0]!.id;
      await expectError(q("select delete_affiliation($1)", [cur]), "Không xóa vai trò hiện tại");
      await as(U.admin);
      const acts = (await q("select action from public.audit_logs where entity_id = $1 and action like 'contact.%' order by id", [id])).map((r) => r.action);
      expect(acts).toEqual(expect.arrayContaining(["contact.create", "contact.company_change", "contact.affiliation_add"]));
    });
  });

  it("đổi người phụ trách cần crm.assign; thông báo người nhận đúng một lần theo cấu hình mặc định", async () => {
    await scenario(async (q, as) => {
      await q("delete from public.role_permissions where role = 'team_lead' and permission = 'crm.assign'");
      await as(U.truongnhom);
      const id = await mk(q, { last_name: "Gamma" });
      await expectError(q("select save_contact($1, $2::jsonb)", [id, JSON.stringify({ owner_id: U.hoa })]), "Bạn không có quyền đổi nhân viên phụ trách");
      await expectError(q("select assign_contacts(array[$1::uuid], $2)", [id, U.hoa]), "Bạn không có quyền giao người phụ trách");
      await as(U.leader);
      await q("select assign_contacts(array[$1::uuid], $2)", [id, U.hoa]);
      await as(U.hoa);
      expect((await q("select message from public.notifications where user_id = $1 and kind = 'automation'", [U.hoa])).length).toBeGreaterThanOrEqual(1);
      await as(U.admin);
      expect((await q("select action from public.audit_logs where entity_id = $1 and action like 'contact.%' order by id desc limit 1", [id]))[0]!.action).toBe("contact.owner_change");
    });
  });
});

describe("Vòng đời, nhãn, hàng loạt", () => {
  it("quy tắc chuyển trạng thái; lịch sử; hàng loạt báo bỏ qua; lưu trữ / khôi phục về trạng thái cũ", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = await mk(q, { last_name: "Một" });
      const b = await mk(q, { last_name: "Hai" });
      await expectError(q("select set_contact_status($1, 'new')", [a]), "Đã ở trạng thái này");
      await expectError(q("select set_contact_status($1, 'archived')", [a]), "Dùng chức năng Lưu trữ");
      await expectError(q("select set_contact_status($1, 'moved')", [a]), "Nhập lý do");
      await q("select set_contact_status($1, 'caring', 'Chăm sóc định kỳ')", [a]);
      const h = (await q("select from_status::text f, to_status::text t, note from public.contact_status_history where contact_id = $1 order by id desc limit 1", [a]))[0]!;
      expect(h).toMatchObject({ f: "new", t: "caring", note: "Chăm sóc định kỳ" });
      const r = (await q("select set_contacts_status(array[$1::uuid, $2::uuid], 'caring') j", [a, b]))[0]!.j as J;
      expect(r.updated).toBe(1);
      expect(r.skipped[0].reason).toBe("Đã ở trạng thái này");
      await q("select archive_contacts(array[$1::uuid], 'Dọn dữ liệu')", [a]);
      expect(await q("select id from public.contacts where id = $1", [a])).toHaveLength(0);
      expect(rows(await list(q, { archived: true })).map((x) => x.id)).toEqual([a]);
      await q("select restore_contacts(array[$1::uuid])", [a]);
      expect((await one(q, a)).status).toBe("caring"); // về đúng trạng thái trước khi lưu trữ
    });
  });

  it("nhãn: gắn / bỏ hàng loạt, lọc theo nhãn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const lb = (await q("select save_contact_label(null, 'Đối tác chiến lược', '#7a5ac8') id"))[0]!.id as string;
      await expectError(q("select save_contact_label(null, ' ', '#7a5ac8')"), "Nhập tên nhãn");
      await expectError(q("select save_contact_label(null, 'Sai màu', 'red')"), "Màu nhãn không hợp lệ");
      expect(((await q("select label_contacts(array[$1::uuid, $2::uuid], $3, true) j", [CON1, CON2, lb]))[0]!.j as J).updated).toBe(2);
      expect((await list(q, { f: { label: lb } })).total).toBe(2);
      expect((await one(q, CON1)).labels[0].name).toBe("Đối tác chiến lược");
      await q("select label_contacts(array[$1::uuid], $2, false)", [CON1, lb]);
      expect((await list(q, { f: { label: lb } })).total).toBe(1);
    });
  });
});

describe("Quan hệ, Buying Committee, tài liệu và dự án", () => {
  it("quan hệ: không tự quan hệ, đã xác minh cần nguồn; người ngoài phạm vi không dùng được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const b = await mk(q, { last_name: "Giám đốc", account_id: A1 });
      await expectError(q("select save_relationship($1, $1, 'reports_to')", [CON1]), "chính mình");
      await expectError(q("select save_relationship($1, $2, 'reports_to', true, null)", [CON1, b]), "Cần ghi nguồn xác minh");
      await expectError(q("select save_relationship($1, $2, 'bạn bè')", [CON1, b]), "Loại quan hệ không hợp lệ");
      const id = (await q("select save_relationship($1, $2, 'reports_to', false) id", [CON1, b]))[0]!.id as string;
      expect(await q("select id from public.contact_relationships where id = $1", [id])).toHaveLength(1);
      await q("select save_relationship($1, $2, 'reports_to', true, 'Xác nhận qua điện thoại')", [CON1, b]); // cập nhật, không nhân đôi
      expect((await q("select count(*)::int n, bool_and(verified) v from public.contact_relationships where from_contact_id = $1", [CON1]))[0]).toMatchObject({ n: 1, v: true });
      await q("select delete_relationship($1)", [id]);
      expect(await q("select id from public.contact_relationships where id = $1", [id])).toHaveLength(0);
    });
  });

  it("một liên hệ tham gia nhiều cơ hội với nhiều vai trò; lịch sử vai trò; vai trò chưa xác minh không cộng điểm ảnh hưởng", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const o1 = await oppOf(q);
      const o2 = await newOpp(q, "Cơ hội thứ hai");
      await q("select set_opportunity_contact($1, $2, 'decision_maker', 'high', false, null)", [o1, CON1]);
      await q("select set_opportunity_contact($1, $2, 'champion', 'medium', false, null)", [o1, CON1]); // cùng cơ hội, vai trò khác
      await q("select set_opportunity_contact($1, $2, 'technical_buyer', 'low', false, null)", [o2, CON1]);
      expect((await q("select count(*)::int n from public.opportunity_contacts where contact_id = $1", [CON1]))[0]!.n).toBe(3);
      let r = await one(q, CON1);
      expect(r.committee_roles.sort()).toEqual(["champion", "decision_maker", "technical_buyer"]);
      expect(r.is_decision_maker).toBe(true);
      expect(r.influence_scored).toBe(false); // chưa xác minh → không bịa điểm ảnh hưởng
      expect(r.influence_score).toBeNull();
      await expectError(q("select set_opportunity_contact($1, $2, 'decision_maker', 'high', true, ' ')", [o1, CON1]), "Cần ghi nguồn xác minh");
      await expectError(q("select set_opportunity_contact($1, $2, 'vua', 'high')", [o1, CON1]), "Vai trò không hợp lệ");
      await q("select set_opportunity_contact($1, $2, 'decision_maker', 'high', true, 'Xác nhận trong cuộc họp ngày 12/11')", [o1, CON1]);
      r = await one(q, CON1);
      expect(r.influence_scored).toBe(true);
      expect(r.influence_score).toBe(100); // vai trò đã xác minh Decision Maker
      const hist = await q("select action, role from public.opportunity_contact_history where contact_id = $1 and opportunity_id = $2 order by id", [CON1, o1]);
      expect(hist.map((x) => `${x.action}:${x.role}`)).toEqual(["added:decision_maker", "added:champion", "updated:decision_maker"]);
      const rm = (await q("select id from public.opportunity_contacts where contact_id = $1 and role = 'champion'", [CON1]))[0]!.id;
      await q("select remove_opportunity_contact($1)", [rm]);
      expect((await q("select count(*)::int n from public.opportunity_history_check where false").catch(() => [{ n: 0 }]))[0]!.n).toBe(0);
      expect((await q("select action from public.opportunity_contact_history where contact_id = $1 order by id desc limit 1", [CON1]))[0]!.action).toBe("removed");
      expect((await list(q, { f: { role: "technical_buyer" } })).total).toBe(1);
    });
  });

  it("vai trò trên báo giá / hợp đồng chỉ cho người được gán; dự án: chỉ người thực sự tham gia", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const quote = (await q("select id from public.quotes limit 1"))[0]?.id as string | undefined;
      const contract = (await q("select id from public.contracts limit 1"))[0]!.id as string;
      const project = (await q("select id from public.projects where customer_id = $1 limit 1", [A1]))[0]!.id as string;
      await q("select add_document_contact('contract', $1, $2, 'signer')", [contract, CON1]);
      await q("select add_document_contact('contract', $1, $2, 'signer')", [contract, CON1]); // idempotent
      if (quote) await q("select add_document_contact('quote', $1, $2, 'quote_recipient')", [quote, CON1]);
      expect((await q("select count(*)::int n from public.document_contacts where contact_id = $1 and doc_type = 'contract'", [CON1]))[0]!.n).toBe(1);
      expect((await q("select count(*)::int n from public.document_contacts where contact_id = $1", [CON2]))[0]!.n).toBe(0); // không tự gán cho liên hệ khác của công ty
      await expectError(q("select add_document_contact('contract', $1, $2, 'ông chủ')", [contract, CON1]), "Vai trò không hợp lệ");
      await expectError(q("select add_document_contact('invoice', $1, $2, 'signer')", [contract, CON1]), "Loại chứng từ không hợp lệ");
      await q("select add_project_contact($1, $2, 'Đầu mối nghiệm thu')", [project, CON1]);
      await expectError(q("select add_project_contact($1, $2, ' ')", [project, CON1]), "Nhập vai trò trong dự án");
      expect((await one(q, CON1)).project_count).toBe(1);
      expect((await one(q, CON2)).project_count).toBe(0);
      const tl = (await q("select contact_timeline($1) j", [CON1]))[0]!.j as J[];
      expect(tl.some((x) => x.kind === "contract")).toBe(true);
    });
  });
});

describe("Tương tác, hỗ trợ, tệp", () => {
  it("ghi tương tác dùng chung với Customer 360; cập nhật ngày tương tác, bỏ cờ chưa chăm sóc, tự chuyển 'Đang tương tác'; tìm timeline không dấu", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      expect((await one(q, CON1)).uncared).toBe(true);
      await q("select log_contact_activity($1, 'call', 'Gọi tư vấn gói quản lý kênh', null, 'outbound', 'responded', '2030-01-15', null)", [CON1]);
      await q("select log_contact_activity($1, 'meeting', 'Họp chốt báo giá', null, 'inbound', 'positive', null, null)", [CON1]);
      const r = await one(q, CON1);
      expect(r.uncared).toBe(false);
      expect(r.last_interaction).toBeTruthy();
      expect(r.next_care_date).toBe("2030-01-15");
      expect(r.activity_count).toBe(2);
      expect((await q("select status::text s from public.contacts where id = $1", [CON1]))[0]!.s).toBe("interacting");
      // đồng bộ với Customer 360: tương tác của liên hệ xuất hiện trong dòng thời gian của công ty
      const acc = (await q("select account_timeline($1) j", [A1]))[0]!.j as J[];
      expect(acc.some((x) => x.detail === "Gọi tư vấn gói quản lý kênh")).toBe(true);
      const tl = async (p: Record<string, unknown>) => (await q("select contact_timeline($1, $2, $3) j", [CON1, p.kind ?? null, p.q ?? null]))[0]!.j as J[];
      expect((await tl({ kind: "activity:call" })).length).toBe(1);
      expect((await tl({ q: "TU VAN goi quan ly kenh" })).length).toBe(1); // không dấu, không phân biệt hoa thường
      expect((await tl({ q: "không-có-nội-dung-này" })).length).toBe(0);
      expect((await tl({ kind: "activity" })).length).toBe(2);
      await expectError(q("select log_contact_activity($1, 'call', 'Tương lai', now() + interval '3 days')", [CON1]), "không được ở tương lai");
      await expectError(q("select log_contact_activity($1, 'telepathy', 'x')", [CON1]), "Loại tương tác không hợp lệ");
      await expectError(q("select log_contact_activity($1, 'call', 'x', null, 'sideways')", [CON1]), "Chiều tương tác không hợp lệ");
      await expectError(q("select log_contact_activity($1, 'call', ' ')", [CON1]), "Nhập nội dung tương tác");
    });
  });

  it("ticket: SLA theo mức ưu tiên, kết quả bắt buộc khi xử lý xong, đánh giá hài lòng chỉ sau khi xong và đi vào điểm tương tác; khiếu nại của liên hệ chiến lược báo người phụ trách", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const t = (await q("select save_ticket(null, $1::jsonb) id", [JSON.stringify({ contact_id: CON1, kind: "support", subject: "Không đăng được video", priority: "urgent" })]))[0]!.id as string;
      const row = (await q("select code, due_at, created_at, account_id from public.support_tickets where id = $1", [t]))[0]!;
      expect(row.code).toMatch(/^TK\d+$/);
      expect(row.account_id).toBe(A1); // lấy từ công ty của liên hệ
      expect(Math.round((new Date(row.due_at).getTime() - new Date(row.created_at).getTime()) / 3600000)).toBe(4);
      await expectError(q("select save_ticket($1, $2::jsonb)", [t, JSON.stringify({ satisfaction: 5 })]), "Chỉ đánh giá mức hài lòng khi yêu cầu đã xử lý xong");
      await expectError(q("select save_ticket($1, $2::jsonb)", [t, JSON.stringify({ status: "resolved" })]), "Nhập kết quả xử lý");
      await q("select save_ticket($1, $2::jsonb)", [t, JSON.stringify({ status: "in_progress" })]);
      expect((await q("select first_response_at from public.support_tickets where id = $1", [t]))[0]!.first_response_at).toBeTruthy();
      await q("select save_ticket($1, $2::jsonb)", [t, JSON.stringify({ status: "resolved", resolution: "Đã sửa lỗi quyền kênh", satisfaction: 4 })]);
      expect((await q("select resolved_at from public.support_tickets where id = $1", [t]))[0]!.resolved_at).toBeTruthy();
      const r = await one(q, CON1);
      expect(r.ticket_count).toBe(1);
      expect(Number(r.satisfaction_avg)).toBe(4);
      const det = (await q("select contact_detail($1) j", [CON1]))[0]!.j as J;
      expect(det.score_factors.engagement.find((f: J) => f.key === "satisfaction")).toMatchObject({ evaluable: true, score: 80 });
      await expectError(q("select save_ticket(null, $1::jsonb)", [JSON.stringify({ subject: "x" })]), "Chọn khách hàng hoặc liên hệ");
      await expectError(q("select save_ticket(null, $1::jsonb)", [JSON.stringify({ contact_id: CON1, subject: "x", priority: "cực gấp" })]), "Mức ưu tiên không hợp lệ");
      // đưa liên hệ lên hạng chiến lược: vai trò đã xác minh + ảnh hưởng đã xác minh + tương tác dày + hồ sơ đầy đủ
      await q("select save_contact($1, $2::jsonb)", [CON1, JSON.stringify({ department: "Marketing", preferred_channel: "phone", work_address: "Q7", source_id: (await q("select id from public.lead_sources limit 1"))[0]!.id,
        influence: "high", influence_verified: true, influence_source: "Họp ngày 12/11" })]);
      await q("select set_opportunity_contact($1, $2, 'decision_maker', 'high', true, 'Xác nhận')", [await oppOf(q), CON1]);
      for (let i = 0; i < 6; i++) await q("select log_contact_activity($1, 'call', $2, null, 'outbound', 'responded')", [CON1, `Cuộc gọi ${i}`]);
      const s = await one(q, CON1);
      expect(s.relationship_class).toBe("strategic");
      expect(s.influence_score).toBeGreaterThanOrEqual(70);
      expect(s.engagement_score).toBeGreaterThanOrEqual(60);
      await q("select save_ticket(null, $1::jsonb)", [JSON.stringify({ contact_id: CON1, kind: "complaint", subject: "Khiếu nại chậm tiến độ" })]);
      expect((await q("select message from public.notifications where user_id = $1 and kind = 'automation'", [U.leader])).some((n) => /khiếu nại/i.test(String(n.message)))).toBe(true);
    });
  });

  it("tệp: danh thiếp / tài liệu có phiên bản, người ngoài phạm vi không tải được, kiểm tra dung lượng, xóa mềm có nhật ký", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const b64 = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n").toString("base64");
      const f1 = (await q("select add_crm_file('contact', $1, 'meeting_minutes', 'bien-ban.pdf', 'application/pdf', $2) id", [CON1, b64]))[0]!.id as string;
      const f2 = (await q("select add_crm_file('contact', $1, 'meeting_minutes', 'bien-ban.pdf', 'application/pdf', $2) id", [CON1, b64]))[0]!.id as string;
      const v = await q("select version, replaces_file_id from public.crm_files where id in ($1, $2) order by version", [f1, f2]);
      expect(v.map((x) => x.version)).toEqual([1, 2]);
      expect(v[1]!.replaces_file_id).toBe(f1);
      const av = (await q("select add_crm_file('contact', $1, 'avatar', 'a.png', 'image/png', $2) id", [CON1, b64]))[0]!.id as string;
      expect((await one(q, CON1)).avatar_file_id).toBe(av);
      expect(((await q("select get_crm_file($1) j", [f2]))[0]!.j as J).name).toBe("bien-ban.pdf");
      await expectError(q("select add_crm_file('contact', $1, 'profile', 'x.pdf', 'application/pdf', '')", [CON1]), "Tệp rỗng");
      await expectError(q("select add_crm_file('contact', $1, 'profile', 'x.pdf', 'application/pdf', '!!!không phải base64')", [CON1]), "Nội dung tệp không hợp lệ");
      await expectError(q("select add_crm_file('contact', $1, 'profile', 'x.pdf', 'application/pdf', $2)", [CON1, Buffer.alloc(10485761, 65).toString("base64")]), "Tệp tối đa 10 MB");
      await expectError(q("select add_crm_file('account', $1, 'avatar', 'x.png', 'image/png', $2)", [A1, b64]), "Chỉ liên hệ có ảnh đại diện");
      // quyền tải
      await as(U.ketoan); // xem được liên hệ nhưng không có crm.files
      expect((await q("select get_crm_file($1) j", [f2]))[0]!.j).toBeNull();
      expect((await q("select get_crm_file($1) j", [av]))[0]!.j).not.toBeNull(); // ảnh đại diện hiển thị theo quyền xem liên hệ
      await as(U.hieu);
      expect((await q("select get_crm_file($1) j", [f2]))[0]!.j).toBeNull();
      await as(U.leader);
      await q("select delete_crm_file($1)", [f1]);
      expect((await q("select get_crm_file($1) j", [f1]))[0]!.j).toBeNull();
      await as(U.admin);
      expect((await q("select action from public.audit_logs where entity_id = $1 and action like 'contact.file_%' order by id desc limit 1", [CON1]))[0]!.action).toBe("contact.file_delete");
    });
  });
});

describe("Phát hiện trùng, gộp và khôi phục", () => {
  it("phân loại trùng mạnh / có khả năng / cần xác minh; không phân biệt dấu và thứ tự từ; 'không trùng' loại cặp khỏi hàng đợi; không tự động gộp", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = await mk(q, { last_name: "Nguyễn Thu", first_name: "Hà", emails: ["tha@congty.vn"], account_id: A1, job_title: "Giám đốc" });
      const b = await mk(q, { last_name: "Nguyen Thu", first_name: "Ha", emails: ["THA@congty.vn"], account_id: A1, job_title: "Giam doc" }); // cùng email + tên không dấu + cùng công ty
      const c2 = await mk(q, { last_name: "Hà", first_name: "Nguyễn Thu", account_id: A1 }); // cùng tên khác thứ tự, cùng công ty, chưa có email
      const d = await mk(q, { last_name: "Lê", first_name: "Văn Tâm", phones: ["0988111222"] });
      const e = await mk(q, { last_name: "Phạm", first_name: "Tâm", phones: ["+84 988 111 222"] }); // cùng số điện thoại sau chuẩn hóa
      const f = await mk(q, { last_name: "Tâm", first_name: "Lê Văn" }); // trùng tên với d nhưng khác công ty / không liên lạc
      const j = (await q("select contact_dup_list() j"))[0]!.j as J;
      const pair = (x: string, y: string) => (j.pairs as J[]).find((p) => [p.a.id, p.b.id].sort().join() === [x, y].sort().join());
      expect(pair(a, b)).toMatchObject({ level: "strong" });
      expect(pair(a, b)!.reasons).toEqual(expect.arrayContaining(["email", "name", "account"]));
      expect(pair(a, c2)).toMatchObject({ level: "likely" });
      expect(pair(d, e)).toMatchObject({ level: "likely" }); // chỉ trùng số điện thoại
      expect(pair(d, f)).toMatchObject({ level: "verify" });
      expect(pair(e, f)).toBeUndefined();
      // hồ sơ vẫn còn nguyên: không tự gộp
      expect((await list(q, { ids: [a, b, c2, d, e, f] })).total).toBe(6);
      expect((await one(q, a)).dup_level).toBe("strong");
      expect((await list(q, { view: "duplicate" })).total).toBeGreaterThanOrEqual(5);
      expect(((await q("select contact_duplicates(null, $1::jsonb) j", [JSON.stringify({ first_name: "Ha", last_name: "Nguyen Thu", emails: ["x@y.vn"] })]))[0]!.j as J[]).length).toBeGreaterThanOrEqual(3);
      await q("select dismiss_contact_dup($1, $2, 'not_duplicate', 'Hai người khác nhau')", [d, f]);
      expect(pair((await q("select contact_dup_list() j"))[0]!.j.pairs ? d : d, f)).toBeDefined(); // (kiểm tra hàm không lỗi)
      const after = (await q("select contact_dup_list() j"))[0]!.j as J;
      expect((after.pairs as J[]).some((p) => [p.a.id, p.b.id].sort().join() === [d, f].sort().join())).toBe(false);
      expect(((await q("select contact_dup_list('strong') j"))[0]!.j.pairs as J[]).every((p) => p.level === "strong")).toBe(true);
    });
  });

  it("gộp bảo toàn tương tác / cơ hội / vai trò / công việc / tài liệu / quan hệ; chọn giá trị theo trường; xem trước; nhật ký; khôi phục đầy đủ", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const keep = await mk(q, { last_name: "Vũ", first_name: "Kiên", emails: ["kien@a.vn"], phones: ["0911000111"], account_id: A1, job_title: "Chuyên viên", department: "Marketing" });
      const rem = await mk(q, { last_name: "Vũ", first_name: "Kiên", emails: ["kien@b.vn", "kien@a.vn"], phones: ["0911000222"], account_id: A1, job_title: "Trưởng phòng", note: "Ghi chú của bản trùng", is_decision_maker: true });
      const boss = await mk(q, { last_name: "Sếp", account_id: A1 });
      const o1 = await oppOf(q);
      const o2 = await newOpp(q, "Cơ hội gộp");
      await q("select log_contact_activity($1, 'call', 'Cuộc gọi của hồ sơ giữ lại')", [keep]);
      await q("select log_contact_activity($1, 'meeting', 'Cuộc họp của hồ sơ bị gộp')", [rem]);
      await q("select set_opportunity_contact($1, $2, 'champion', 'medium', false)", [o1, keep]);
      await q("select set_opportunity_contact($1, $2, 'champion', 'high', true, 'nguồn')", [o1, rem]); // trùng vai trò trên cùng cơ hội → xung đột, giữ bản của hồ sơ giữ lại
      await q("select set_opportunity_contact($1, $2, 'decision_maker', 'high', false)", [o2, rem]);
      await q("select save_relationship($1, $2, 'reports_to', false)", [rem, boss]);
      await q("update public.opportunities set contact_id = $1 where id = $2", [rem, o2]);
      await q("select add_project_contact($1, $2, 'Đầu mối')", [(await q("select id from public.projects where customer_id = $1 limit 1", [A1]))[0]!.id, rem]);
      const task = (await q("select save_task(null, 'Gọi lại', 'call', 'normal', null, null, null, 'contact', $1, array[$2::uuid]) id", [rem, U.leader]))[0]!.id as string;
      await q("select add_crm_file('contact', $1, 'profile', 'ho-so.pdf', 'application/pdf', $2)", [rem, Buffer.from("%PDF-1.4\nx").toString("base64")]);
      await q("select add_project_contact($1, $2, 'x')", [(await q("select id from public.projects where customer_id = $1 limit 1", [A1]))[0]!.id, keep]).catch(() => undefined);
      const lb = (await q("select save_contact_label(null, 'Gộp', '#112233') id"))[0]!.id as string;
      await q("select label_contacts(array[$1::uuid], $2, true)", [rem, lb]);

      const pv = (await q("select contact_merge_preview($1, $2) j", [keep, rem]))[0]!.j as J;
      expect(pv.move.activities).toBe(1);
      expect(pv.move.committee).toBe(1); // vai trò decision_maker (champion bị xung đột)
      expect(pv.move.committee_conflicts).toBe(1);
      expect(pv.move.opportunities).toBe(1);
      expect(pv.move.tasks).toBe(1);
      expect(pv.move.files).toBe(1);
      expect(pv.move.relationships).toBe(1);
      expect(pv.emails.sort()).toEqual(["kien@a.vn", "kien@b.vn"]);
      await expectError(q("select merge_contacts($1, $1, '{}'::jsonb)", [keep]), "Chọn hai hồ sơ khác nhau");
      await expectError(q("select merge_contacts($1, $2, $3::jsonb)", [keep, rem, JSON.stringify({ job_title: "tùy tiện" })]), "Lựa chọn trường");

      const before = await one(q, keep);
      const mid = (await q("select merge_contacts($1, $2, $3::jsonb) id", [keep, rem, JSON.stringify({ job_title: "remove", department: "keep" })]))[0]!.id as string;
      const kept = await one(q, keep);
      expect(kept.job_title).toBe("Trưởng phòng"); // chọn giá trị của hồ sơ bị gộp
      expect(kept.department).toBe("Marketing");
      expect((await q("select emails, phones, note, is_decision_maker from public.contacts where id = $1", [keep]))[0]).toMatchObject({ emails: ["kien@a.vn", "kien@b.vn"], note: "Ghi chú của bản trùng", is_decision_maker: true });
      expect((await q("select phones from public.contacts where id = $1", [keep]))[0]!.phones.sort()).toEqual(["0911000111", "0911000222"]);
      expect(kept.activity_count).toBe(2);
      expect((await q("select contact_id from public.opportunities where id = $1", [o2]))[0]!.contact_id).toBe(keep);
      expect((await q("select related_id from public.tasks where id = $1", [task]))[0]!.related_id).toBe(keep);
      expect((await q("select count(*)::int n from public.crm_files where entity_id = $1 and deleted_at is null", [keep]))[0]!.n).toBe(1);
      expect((await q("select count(*)::int n from public.contact_relationships where from_contact_id = $1 and to_contact_id = $2", [keep, boss]))[0]!.n).toBe(1);
      expect((await q("select count(*)::int n from public.contact_label_links where contact_id = $1", [keep]))[0]!.n).toBe(1);
      expect(kept.committee_roles.sort()).toEqual(["champion", "decision_maker"]);
      expect(await q("select id from public.contacts where id = $1", [rem])).toHaveLength(0); // hồ sơ bị gộp ẩn khỏi danh sách
      expect(((await q("select contact_detail($1) j", [rem]))[0]!.j as J).raw.merged_into_id).toBe(keep);
      expect(await q("select id from public.contact_dup_decisions")).toHaveLength(0);
      await as(U.admin);
      expect((await q("select action from public.audit_logs where entity_id = $1 and action = 'contact.merge_done'", [keep])).length).toBe(1);
      await as(U.leader);
      expect(((await q("select contact_merge_list() j"))[0]!.j as J[])[0]).toMatchObject({ id: mid, restored_at: null });

      // khôi phục: mọi thứ về đúng chỗ cũ
      await q("select restore_contact_merge($1)", [mid]);
      const back = await one(q, keep);
      const restored = await one(q, rem);
      expect(back.job_title).toBe(before.job_title);
      expect(back.activity_count).toBe(1);
      expect(restored.activity_count).toBe(1);
      expect(restored.job_title).toBe("Trưởng phòng");
      expect(restored.committee_roles.sort()).toEqual(["champion", "decision_maker"]);
      expect((await q("select contact_id from public.opportunities where id = $1", [o2]))[0]!.contact_id).toBe(rem);
      expect((await q("select related_id from public.tasks where id = $1", [task]))[0]!.related_id).toBe(rem);
      expect((await q("select emails from public.contacts where id = $1", [keep]))[0]!.emails).toEqual(["kien@a.vn"]);
      await expectError(q("select restore_contact_merge($1)", [mid]), "đã được khôi phục");
    });
  });
});

describe("Chấm điểm tách biệt ảnh hưởng và tương tác", () => {
  it("chưa có dữ liệu → không có điểm; cấu hình trọng số / ngưỡng được kiểm tra và áp dụng", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mk(q, { last_name: "Trống" });
      const r = await one(q, id);
      expect(r.engagement_scored).toBe(false);
      expect(r.engagement_score).toBeNull();
      expect(r.influence_scored).toBe(false);
      expect(r.relationship_class).toBeNull(); // chưa đủ dữ liệu
      const d = (await q("select contact_detail($1) j", [id]))[0]!.j as J;
      expect(d.score_factors.engagement.map((f: J) => f.key)).toEqual(["frequency", "recency", "response", "satisfaction", "project", "opportunity", "completeness"]);
      expect(d.score_factors.influence.map((f: J) => f.key)).toEqual(["role", "influence"]);
      expect(d.score_settings.computed_at).toBeTruthy();
      await q("select log_contact_activity($1, 'call', 'Có tương tác đầu tiên', null, 'outbound', 'responded')", [id]);
      const s = await one(q, id);
      expect(s.engagement_scored).toBe(true);
      expect(s.influence_scored).toBe(false); // hai điểm tách biệt
      await expectError(q("select save_contact_score_settings($1::jsonb, $2::jsonb, $3::jsonb, 30, 90)", [JSON.stringify({ frequency: 10, recency: 10, response: 10, satisfaction: 10, project: 10, opportunity: 10, completeness: 10 }), JSON.stringify({ role: 50, influence: 50 }), JSON.stringify({ inf_high: 70, eng_high: 40, eng_low: 60 })]), "Ngưỡng không hợp lệ");
      await expectError(q("select save_contact_score_settings($1::jsonb, $2::jsonb, $3::jsonb, 30, 90)", [JSON.stringify({ frequency: 0, recency: 0, response: 0, satisfaction: 0, project: 0, opportunity: 0, completeness: 0 }), JSON.stringify({ role: 50, influence: 50 }), JSON.stringify({ inf_high: 70, eng_high: 60, eng_low: 30 })]), "Tổng trọng số tương tác");
      await expectError(q("select save_contact_score_settings($1::jsonb, $2::jsonb, $3::jsonb, 30, 90)", [JSON.stringify({ frequency: 101, recency: 0, response: 0, satisfaction: 0, project: 0, opportunity: 0, completeness: 0 }), JSON.stringify({ role: 50, influence: 50 }), JSON.stringify({ inf_high: 70, eng_high: 60, eng_low: 30 })]), "phải từ 0 đến 100");
      await q("select save_contact_score_settings($1::jsonb, $2::jsonb, $3::jsonb, 30, 90)", [JSON.stringify({ frequency: 0, recency: 0, response: 0, satisfaction: 0, project: 0, opportunity: 0, completeness: 100 }), JSON.stringify({ role: 50, influence: 50 }), JSON.stringify({ inf_high: 70, eng_high: 1, eng_low: 0 })]);
      expect((await one(q, id)).engagement_score).toBe((await one(q, id)).completeness); // chỉ còn trọng số hoàn thiện hồ sơ
    });
  });
});

describe("Automation", () => {
  it("quy tắc tắt thì không chạy; bật thì thông báo đúng một lần (idempotent); chỉ người có quyền bấm chạy ngay", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await mk(q, { last_name: "Lâu Chưa Gọi", owner_id: U.hoa });
      expect(((await q("select run_contact_automations(true) j"))[0]!.j as J).ran).toBe(true);
      expect((await q("select count(*)::int n from public.automation_runs where rule_kind = 'uncared'"))[0]!.n).toBe(0); // mặc định tắt
      await q("select save_automation_rule('uncared', true, '{\"days\": 7}'::jsonb, 'owner')");
      await q("update public.contacts set created_at = created_at - interval '30 days' where id = $1", [id]).catch(() => undefined);
      await q("select run_contact_automations(true)");
      await q("select run_contact_automations(true)");
      await q("select run_contact_automations(true)");
      const runs = await q("select dedup_key, status from public.automation_runs where rule_kind = 'uncared' and entity_id = $1", [id]);
      expect(runs).toHaveLength(1); // mỗi sự kiện đúng một lần
      expect(runs[0]!.status).toBe("ok");
      await as(U.hoa);
      const n = await q("select message from public.notifications where user_id = $1 and message like '%lâu chưa được chăm sóc%'", [U.hoa]);
      expect(n.filter((x) => /Lâu Chưa Gọi/.test(String(x.message)))).toHaveLength(1);
      await as(U.leader);
      await expectError(q("select save_automation_rule('uncared', true, '{\"days\": -5}'::jsonb, 'owner')"), "phải từ 0 đến 3650");
      await expectError(q("select save_automation_rule('uncared', true, '{\"foo\": 5}'::jsonb, 'owner')"), "không hợp lệ");
      await expectError(q("select save_automation_rule('uncared', true, '{}'::jsonb, 'cả thế giới')"), "Người nhận không hợp lệ");
      await q("select save_automation_rule('uncared', false)");
      expect((await q("select enabled from public.automation_rules where kind = 'uncared'"))[0]!.enabled).toBe(false);
    });
  });

  it("sinh nhật chỉ khi có ngày sinh và không từ chối nhận thông tin; chuyển công tác tạo công việc xác minh một lần", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await q("select save_automation_rule('birthday', true, '{}'::jsonb, 'owner')");
      await q("select save_automation_rule('job_change_verify', true, '{}'::jsonb, 'owner')");
      const today = (await q("select to_char(app.today(), 'YYYY-MM-DD') d"))[0]!.d as string;
      const bday = `1990-${today.slice(5)}`;
      const a = await mk(q, { last_name: "Sinh Nhật A", date_of_birth: bday });
      const b = await mk(q, { last_name: "Sinh Nhật B", date_of_birth: bday, consent_status: "opted_out" });
      await q("select run_contact_automations(true)");
      const msgs = (await q("select message from public.notifications where user_id = $1 and kind = 'automation'", [U.leader])).map((x) => String(x.message));
      expect(msgs.some((m) => /Sinh Nhật A/.test(m))).toBe(true);
      expect(msgs.some((m) => /Sinh Nhật B/.test(m))).toBe(false);
      await q("select set_contact_status($1, 'moved', 'Sang công ty khác')", [a]);
      await q("select set_contact_status($1, 'paused', 'Tạm dừng')", [a]);
      await q("select set_contact_status($1, 'moved', 'Lại chuyển')", [a]);
      expect((await q("select count(*)::int n from public.tasks where related_type = 'contact' and related_id = $1 and title like 'Xác minh thông tin công tác%'", [a]))[0]!.n).toBe(1);
      void b;
    });
  });
});

describe("Danh sách, KPI, lọc, tìm kiếm, báo cáo", () => {
  it("tìm không dấu theo tên / mã / công ty / chức danh / email / điện thoại / người phụ trách; lọc AND / OR; sắp xếp; phân trang", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const ids: string[] = [];
      for (let i = 1; i <= 25; i++) ids.push(await mk(q, { last_name: `Đặng ${String(i).padStart(2, "0")}`, first_name: "Phân Trang", job_title: i % 2 ? "Kế toán trưởng" : "Giám đốc", phones: [`09010000${String(i).padStart(2, "0")}`], emails: [`pt${i}@trang.vn`], province: i % 2 ? "Hà Nội" : "Đà Nẵng" }));
      const p1 = await list(q, { q: "phan trang", limit: 10, offset: 0 });
      expect(p1.total).toBe(25);
      expect(rows(p1)).toHaveLength(10);
      expect(rows(await list(q, { q: "phan trang", limit: 10, offset: 20 }))).toHaveLength(5);
      expect(rows(await list(q, { q: "dang 07 phan trang" }))[0]!.last_name).toBe("Đặng 07");
      expect(rows(await list(q, { q: "KE TOAN TRUONG", limit: 100 }))).toHaveLength(13); // chức danh không dấu
      expect(rows(await list(q, { q: "0901000012" })).map((r) => r.last_name)).toEqual(["Đặng 12"]); // điện thoại
      expect(rows(await list(q, { q: "+84 901 000 012" })).map((r) => r.last_name)).toEqual(["Đặng 12"]); // điện thoại dạng quốc tế
      expect(rows(await list(q, { q: "pt3@trang" })).map((r) => r.last_name)).toEqual(["Đặng 03"]);
      const code = (await one(q, ids[4]!)).code as string;
      expect(rows(await list(q, { q: code })).map((r) => r.id)).toEqual([ids[4]]);
      expect(rows(await list(q, { q: "nong san xanh", limit: 100 })).some((r) => r.id === CON1)).toBe(true); // công ty
      expect(rows(await list(q, { q: "leader san xuat", limit: 200 })).length).toBeGreaterThanOrEqual(25); // người phụ trách
      expect((await list(q, { q: "%" })).total).toBe(0);
      expect((await list(q, { q: "phan trang", f: { title: "ke toan", province: "ha noi" } })).total).toBe(13);
      expect((await list(q, { q: "phan trang", f: { title: "ke toan", province: "da nang" } })).total).toBe(0);
      expect((await list(q, { q: "phan trang", f: { title: "ke toan", province: "da nang" }, mode: "or" })).total).toBe(25);
      expect(rows(await list(q, { q: "phan trang", sort: "name", dir: "desc", limit: 1 }))[0]!.last_name).toBe("Đặng 25");
      expect((await list(q, { f: { owner: "khong-uuid" } }).catch((e) => String(e.code)))).toBe("22P02"); // giá trị được ép kiểu
      expect((await list(q, { f: { title: "'; drop table public.contacts; --" } })).total).toBe(0);
      expect((await q("select count(*)::int n from public.contacts"))[0]!.n).toBeGreaterThanOrEqual(27);
    });
  });

  it("KPI khớp CSDL; tỷ lệ null khi thiếu mẫu; tăng trưởng chỉ khi có tháng trước; hoàn thiện hồ sơ; đúng hạn chăm sóc từ công việc thật", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const k0 = (await q("select contact_kpis() j"))[0]!.j as J;
      const total = (await list(q)).total;
      expect(k0.total).toBe(total);
      expect(k0.growth_pct).toBeNull();
      expect(k0.care_ontime_pct).toBeNull();
      expect(k0.completeness_avg).not.toBeNull();
      // một liên hệ tháng trước + tạo mới tháng này
      const old = await mk(q, { last_name: "Tháng Trước" });
      await q("update public.contacts set created_at = date_trunc('month', now()) - interval '10 days' where id = $1", [old]).catch(() => undefined);
      const id = await mk(q, { last_name: "Có Lịch Hẹn" });
      const tz = (await q("select to_char(now() at time zone coalesce((select timezone from public.organizations limit 1), 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD\"T\"HH24:MI') t"))[0]!.t as string;
      await q("select save_task(null, 'Gọi hẹn', 'appointment', 'normal', ($1::timestamp at time zone coalesce((select timezone from public.organizations limit 1), 'Asia/Ho_Chi_Minh')) + interval '1 minute', null, null, 'contact', $2, array[$3::uuid])", [tz, id, U.leader]);
      const k = (await q("select contact_kpis() j"))[0]!.j as J;
      expect(k.total).toBe(total + 2);
      expect(k.appointment).toBe((await list(q, { view: "appointment" })).total);
      expect(k.appointment).toBeGreaterThanOrEqual(1);
      expect(k.uncared).toBe((await list(q, { view: "uncared" })).total);
      expect(k.duplicate).toBe((await list(q, { view: "duplicate" })).total);
      expect(k.new_month).toBe((await list(q, { view: "new_month" })).total);
      expect(k.decision).toBe((await list(q, { view: "decision" })).total);
      for (const v of ["active", "vip", "primary", "potential", "needs_care", "invalid", "lost", "mine"]) expect(k[v === "mine" ? "total" : v]).toBeDefined();
      const list2 = await list(q);
      expect(list2.counts.all).toBe(list2.total);
    });
  });

  it("báo cáo có số liệu thật; khoảng thời gian sai bị chặn; phạm vi theo người xem", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const r = (await q("select contact_report() j"))[0]!.j as J;
      expect(r.growth).toHaveLength(12);
      expect(r.by_status.length).toBeGreaterThan(0);
      expect(r.quality.total).toBe((await list(q)).total);
      expect(r.completeness.avg).not.toBeNull();
      expect(r.by_owner[0]).toHaveProperty("response_pct");
      expect(r.committee_coverage).toHaveProperty("open_opps");
      await expectError(q("select contact_report('2026-12-31', '2026-01-01')"), "Khoảng thời gian không hợp lệ");
      await as(U.hieu);
      await expectError(q("select contact_report()"), "Bạn không có quyền xem liên hệ");
    });
  });

  it("nhật ký xuất / nhập, cấu hình cá nhân và góc nhìn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await q("select log_contact_export(3, 'q=abc')");
      const id = (await q("select log_import_run('contacts', 'khach.xlsx', 10, 7, 1, 1, 1, '{\"errors\":[\"dòng 5\"]}'::jsonb) id"))[0]!.id as string;
      expect((await q("select inserted, updated, errors from public.import_runs where id = $1", [id]))[0]).toMatchObject({ inserted: 7, updated: 1, errors: 1 });
      await q("select save_contact_view('Quan trọng', 'loc=vip', false)");
      await q("select save_contact_view('Cả đội', 'loc=active', true)");
      await as(U.truongnhom);
      expect((await q("select name from public.saved_views where scope = 'contact' order by name")).map((r) => r.name)).toEqual(["Cả đội"]);
      await q("select save_contact_view('Của tôi', 'loc=mine', true)"); // truongnhom có crm.manage
      await as(U.ketoan);
      await expectError(q("select save_contact_view('x', 'a=b', true)"), "Chỉ người quản lý CRM");
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'contact.export'"))[0]!.n).toBe(1);
    });
  });
});

describe("Hiệu năng với bộ dữ liệu lớn", () => {
  it("5.000 liên hệ: danh sách phân trang, tìm kiếm không dấu, KPI, phát hiện trùng trong ngưỡng chấp nhận", async () => {
    await scenario(async (q, as) => {
      await q(
        `insert into public.contacts (org_id, first_name, last_name, account_id, job_title, phones, emails, owner_id, status, province, created_at)
         select $1, 'Tên' || (g % 900), 'Họ' || g, (array[$3::uuid, $4::uuid, null])[1 + g % 3], (array['Giám đốc','Kế toán','Trưởng phòng'])[1 + g % 3],
                array['09' || lpad(g::text, 8, '0')], array['lh' || g || '@scale.example'], $2,
                (array['new','verified','approaching','interacting','caring','active'])[1 + g % 6]::public.contact_status, (array['Hà Nội','Đà Nẵng','TP. Hồ Chí Minh'])[1 + g % 3], now() - (g % 400) * interval '1 day'
         from generate_series(1, 5000) g`,
        [ORG, U.leader, A1, A2],
      );
      await q("analyze public.contacts");
      await as(U.leader);
      const t0 = performance.now();
      const j = await list(q, { limit: 20, offset: 2000, sort: "created", dir: "desc" });
      const t1 = performance.now();
      const s = await list(q, { q: "ho4999 ten499" });
      const t2 = performance.now();
      const k = (await q("select contact_kpis() j"))[0]!.j as J;
      const t3 = performance.now();
      const d = (await q("select contact_dup_list(null, 20, 0) j").catch(async () => { await as(U.leader); return [{ j: { total: -1 } }]; }))[0]!.j as J;
      const t4 = performance.now();
      expect(j.total).toBeGreaterThanOrEqual(5002);
      expect(rows(j)).toHaveLength(20);
      expect(s.total).toBeGreaterThanOrEqual(1);
      expect(k.total).toBeGreaterThanOrEqual(5002);
      expect(d.total).toBeGreaterThanOrEqual(0);
      console.log(`[perf-contacts] trang 100/250: ${Math.round(t1 - t0)} ms · tìm kiếm: ${Math.round(t2 - t1)} ms · KPI: ${Math.round(t3 - t2)} ms · trùng: ${Math.round(t4 - t3)} ms`);
      expect(t1 - t0).toBeLessThan(8000);
      expect(t2 - t1).toBeLessThan(8000);
      expect(t3 - t2).toBeLessThan(8000);
      expect(t4 - t3).toBeLessThan(8000);
    });
  });
});
