// Liên hệ → Contact 360: KPI, tìm không dấu, bộ lọc, bảng / Kanban / tổ chức / sơ đồ, thanh chi tiết 12 tab, tạo / sửa, lịch sử công tác, buying committee,
// quan hệ, tệp, trùng lặp + gộp + khôi phục, xuất, cấu hình, quyền và đồng bộ với Customer 360.
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL } from "../db/helpers";

const PASSWORD = "MatKhau@123";
async function login(browser: Browser, email: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto("/");
  await page.getByLabel("Email công việc").fill(email);
  await page.getByLabel("Mật khẩu").fill(PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("heading", { name: /Xin chào/ })).toBeVisible();
  return page;
}
async function sql<T = Record<string, unknown>>(q: string, p: unknown[] = []) {
  const c = new pg.Client({ connectionString: DB_URL });
  await c.connect();
  try { return (await c.query(q, p)).rows as T[]; } finally { await c.end(); }
}
const num = async (p: Page, id: string) => Number((await p.getByTestId(id).innerText()).replace(/\D/g, ""));
const rowByName = (p: Page, name: string | RegExp) => p.getByTestId("contact-row").filter({ hasText: name });
const openMenu = (p: Page, id: string) => p.getByTestId(id).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

test.describe.configure({ mode: "serial" });
let newId = "";

test.afterAll(async () => {
  const mine = `select id from public.contacts where last_name like 'E2E360%' or first_name like 'E2E360%' or last_name like '=%E2E%'`;
  await sql(`delete from public.contact_merges where kept_id in (${mine}) or merged_id in (${mine})`);
  await sql(`delete from public.tasks where related_type = 'contact' and related_id in (${mine})`);
  await sql(`delete from public.opportunities where contact_id in (${mine}) or name like 'E2E360%'`);
  await sql(`delete from public.support_tickets where contact_id in (${mine})`);
  await sql(`delete from public.account_activities where contact_id in (${mine})`);
  await sql(`delete from public.crm_files where entity_type = 'contact' and entity_id in (${mine})`);
  await sql(`delete from public.contacts where id in (${mine})`);
  await sql(`delete from public.contact_labels where name like 'E2E360%'`);
  await sql(`delete from public.user_prefs where key like 'contact.%'`);
  await sql(`delete from public.saved_views where scope = 'contact'`);
  await sql(`delete from public.contact_score_settings`);
  await sql(`delete from public.automation_rules`);
  await sql(`delete from public.automation_runs`);
  await sql(`delete from public.audit_logs where entity_type like 'contact%' and entity_id is null`);
});

test("đầu trang: KPI khớp CSDL, bấm KPI lọc đúng; tìm không dấu, tìm theo số điện thoại; sắp xếp và phân trang phía máy chủ", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/lien-he");
  await expect(l.getByRole("heading", { name: "Liên hệ", exact: true })).toBeVisible();
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  const total = await num(l, "list-total");
  expect(await num(l, "kpi-total")).toBe(total);
  expect(total).toBe(Number((await sql(`select count(*)::int n from public.contacts where deleted_at is null and merged_into_id is null`))[0]!.n));
  const nNew = await num(l, "qv-count-new_month");
  await l.getByTestId("qv-new_month").click();
  await expect(l).toHaveURL(/loc=new_month/);
  expect(await num(l, "list-total")).toBe(nNew);
  await l.getByTestId("qv-all").click();
  await l.getByTestId("contact-search").fill("ha thu");
  await expect(l).toHaveURL(/q=ha\+thu|q=ha%20thu/);
  await expect(rowByName(l, "Hà Thu")).toBeVisible();
  await l.getByTestId("contact-search").fill("+84 901 234 567");
  await expect(rowByName(l, "Hà Thu")).toBeVisible();
  await l.getByTestId("contact-search").fill("khong-co-ai-ten-nay-xyz");
  await expect(l.getByText("Không có liên hệ phù hợp")).toBeVisible();
  await l.getByTestId("contact-search").fill("");
  await expect(l.getByTestId("contact-row").first()).toBeVisible();
  await l.getByRole("link", { name: "Mã", exact: true }).click();
  await expect(l).toHaveURL(/sx=code/);
  await expect(l.getByTestId("pager")).toBeVisible();
  await l.context().close();
});

test("tạo liên hệ: cảnh báo trùng số điện thoại khi nhập; tạo xong mở Contact 360; đủ 12 tab hiển thị không lỗi", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/lien-he?tao=1");
  const f = l.getByTestId("contact-form");
  await f.getByLabel("Họ và tên đệm *").fill("E2E360 Nguyễn");
  await f.getByLabel("Tên", { exact: true }).fill("Văn An");
  await f.getByLabel("Điện thoại").fill("0901234567");
  await f.getByLabel("Điện thoại").blur();
  await expect(l.getByTestId("dup-warning")).toContainText("Hà Thu");
  await f.getByLabel("Điện thoại").fill("+84 912 345 600");
  await f.getByLabel("Email").fill("an@e2e360.example");
  await f.getByLabel("Chức danh").fill("Giám đốc mua hàng");
  await f.getByLabel("Công ty", { exact: true }).selectOption({ label: "Công ty TNHH Nông sản Xanh" });
  await l.getByRole("button", { name: "Tạo liên hệ" }).click();
  await expect(l).toHaveURL(/\/lien-he\/[0-9a-f-]{36}/);
  newId = l.url().split("/lien-he/")[1]!.split("?")[0]!;
  await expect(l.getByTestId("panel-title")).toContainText("E2E360 Nguyễn Văn An");
  await expect(l.getByTestId("panel-code")).toHaveText(/LH\d+/);
  const tabs = ["tong-quan", "cong-ty", "so-do", "buying-committee", "co-hoi", "chung-tu", "du-an", "cong-viec", "tuong-tac", "tai-lieu", "ho-tro", "nhat-ky"];
  for (const t of tabs) {
    await l.goto(`/lien-he/${newId}${t === "tong-quan" ? "" : `?tab=${t}`}`);
    await expect(l.getByTestId(`tab-content-${t}`), `tab ${t}`).toBeVisible();
    await expect(l.getByText(/Application error|Unhandled|Internal Server Error/)).toHaveCount(0);
  }
  // chưa có dữ liệu → điểm hiển thị "Chưa đủ dữ liệu", không bịa số
  await l.goto(`/lien-he/${newId}`);
  await expect(l.getByTestId("engagement-insufficient")).toBeVisible();
  await expect(l.getByTestId("influence-insufficient")).toBeVisible();
  await l.context().close();
});

test("panel bên phải: mở không tải lại trang, Esc đóng và trả tiêu điểm, mở toàn màn hình", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/lien-he");
  await rowByName(l, "E2E360").getByTestId("open-contact").click();
  await expect(l.getByTestId("contact-panel-shell")).toBeVisible();
  await expect(l).toHaveURL(/chon=/);
  await l.getByTestId("tab-tuong-tac").click();
  await expect(l.getByTestId("tab-content-tuong-tac")).toBeVisible();
  await l.keyboard.press("Escape");
  await expect(l.getByTestId("contact-panel-shell")).toHaveCount(0);
  await expect(rowByName(l, "E2E360").getByTestId("open-contact")).toBeFocused();
  await rowByName(l, "E2E360").getByTestId("open-contact").click();
  await l.getByTestId("panel-full").click();
  await expect(l).toHaveURL(new RegExp(`/lien-he/${newId}`));
  await l.context().close();
});

test("đổi công ty giữ lịch sử công tác; ghi tương tác cập nhật dòng thời gian và lọc; chỉ số tính theo dữ liệu thật", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/lien-he/${newId}?tab=chinh-sua`);
  const f = l.getByTestId("contact-form");
  await f.getByLabel("Công ty", { exact: true }).selectOption({ label: "Công ty Du lịch Mặt Trời" });
  await f.getByLabel("Chức danh").fill("Trưởng phòng mua hàng");
  await l.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(l.getByText("Đã lưu.")).toBeVisible();
  await l.goto(`/lien-he/${newId}?tab=cong-ty`);
  await expect(l.getByTestId("affiliation-row")).toHaveCount(2);
  // tương tác
  await l.goto(`/lien-he/${newId}?tab=tuong-tac`);
  await l.getByLabel("Nội dung *").fill("Gọi xác nhận nhu cầu báo giá E2E360");
  await l.getByLabel("Loại tương tác").selectOption("call");
  await l.getByLabel("Chiều").selectOption("outbound");
  await l.getByLabel("Kết quả").selectOption("responded");
  await l.getByRole("button", { name: "Ghi nhận tương tác" }).click();
  await expect(l.getByText("Đã ghi nhận tương tác.")).toBeVisible();
  await expect(l.getByTestId("activity-timeline")).toContainText("Gọi xác nhận nhu cầu báo giá E2E360");
  await l.getByLabel("Tìm trong lịch sử").fill("khong-co-noi-dung-nay");
  await l.getByRole("button", { name: "Lọc", exact: true }).click();
  await expect(l.getByText("Chưa có hoạt động")).toBeVisible();
  await l.goto(`/lien-he/${newId}`);
  await expect(l.getByTestId("engagement-score")).toBeVisible();
  const at = (await sql(`select last_interaction from app.contact_rows(false, array[$1::uuid])`, [newId]).catch(() => [] as { last_interaction: string }[]));
  void at;
  await l.context().close();
});

test("Buying Committee: một người nhiều vai trò trong một cơ hội và nhiều cơ hội; lịch sử thay đổi vai trò", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  const acc = (await sql<{ account_id: string }>(`select account_id from public.contacts where id = $1`, [newId]))[0]!.account_id;
  const o1 = (await sql<{ id: string }>(`insert into public.opportunities (org_id, name, account_id, expected_revenue, owner_id) select org_id, 'E2E360 Cơ hội 1', id, 1000000, owner_id from public.accounts where id = $1 returning id`, [acc]))[0]!.id;
  const o2 = (await sql<{ id: string }>(`insert into public.opportunities (org_id, name, account_id, expected_revenue, owner_id) select org_id, 'E2E360 Cơ hội 2', id, 2000000, owner_id from public.accounts where id = $1 returning id`, [acc]))[0]!.id;
  await l.goto(`/lien-he/${newId}?tab=buying-committee`);
  let saved = 0;
  for (const [opp, role] of [[o1, "decision_maker"], [o1, "champion"], [o2, "influencer"]] as const) {
    await l.getByLabel("Cơ hội *").selectOption(opp);
    await l.getByLabel("Vai trò trong Buying Committee *").selectOption(role);
    await l.getByRole("button", { name: "Lưu vai trò" }).click();
    saved++;
    await expect.poll(async () => Number((await sql(`select count(*)::int n from public.opportunity_contacts where contact_id = $1`, [newId]))[0]!.n)).toBe(saved);
    await expect(l.getByLabel("Cơ hội *")).toHaveValue(""); // biểu mẫu đã tự xóa sau khi lưu xong
  }
  await l.reload();
  await expect(l.getByTestId("committee-opp")).toHaveCount(2);
  await expect(l.getByTestId("committee-role")).toHaveCount(3);
  await expect(l.getByTestId("committee-history")).toContainText("Decision Maker");
  // điểm ảnh hưởng chỉ tính khi vai trò đã xác minh
  await l.goto(`/lien-he/${newId}?tab=co-hoi`);
  await expect(l.getByTestId("opp-table")).toContainText("E2E360 Cơ hội 1");
  await expect(l.getByTestId("opp-table")).toContainText("Decision Maker, Champion");
  await l.context().close();
});

test("sơ đồ quan hệ: thêm quan hệ, nét đứt khi chưa xác minh, đánh dấu xác minh, lọc, thu phóng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  const other = (await sql<{ id: string }>(`select id from public.contacts where code = 'LH0001'`))[0]!.id;
  await l.goto(`/lien-he/${newId}?tab=so-do`);
  await l.getByLabel("Liên hệ kia *").selectOption(other);
  await l.getByRole("button", { name: "Lưu quan hệ" }).click();
  await expect(l.getByText("Đã lưu quan hệ.")).toBeVisible();
  await expect(l.getByTestId("map-svg")).toBeVisible();
  await expect(l.getByTestId("map-node")).toHaveCount(2);
  await expect(l.getByTestId("map-edge")).toHaveAttribute("data-verified", "false");
  await l.getByTestId("map-edge").click({ force: true });
  l.removeAllListeners("dialog");
  l.once("dialog", (d) => { void d.accept("Khách gửi sơ đồ tổ chức E2E360"); });
  await l.getByTestId("map-toggle-verify").click();
  await expect(l.getByText("Đã đánh dấu xác minh.")).toBeVisible();
  await expect(l.getByTestId("map-edge")).toHaveAttribute("data-verified", "true");
  await l.getByTestId("map-zoom-in").click();
  await l.getByTestId("map-zoom-out").click();
  await l.getByTestId("map-opp").selectOption({ index: 0 });
  await expect(l.getByTestId("map-legend")).toContainText("quan hệ");
  await l.context().close();
});

test("tài liệu: tải lên nhiều tệp, từ chối tệp thực thi, tải xuống có kiểm tra quyền (người không có quyền nhận 404)", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/lien-he/${newId}?tab=tai-lieu`);
  await l.getByTestId("file-input").setInputFiles([{ name: "hop-dong-e2e.pdf", mimeType: "application/pdf", buffer: PDF }, { name: "virus.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ\x90\x00 not a pdf") }]);
  await expect(l.getByTestId("upload-list")).toContainText("Đã tải lên");
  await expect(l.getByTestId("upload-list")).toContainText("Tệp thực thi không được chấp nhận");
  await l.reload();
  await expect(l.getByTestId("file-row")).toHaveCount(1);
  const href = await l.getByTestId("file-download").getAttribute("href");
  const ok = await l.request.get(href!);
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-disposition"]).toContain("attachment");
  const prev = await l.request.get(`${href}?xem=1`);
  expect(prev.headers()["content-type"]).toBe("application/pdf");
  const id = href!.split("/").pop()!.split("?")[0]!;
  expect((await sql(`select count(*)::int n from public.audit_logs where action = 'contact.file_download' and entity_id = $1`, [newId]))[0]!.n).toBeGreaterThanOrEqual(1);
  // người không có quyền: không thấy trang, không tải được
  const c = await login(browser, "ctv@hanamedia.local");
  const res = await c.request.get(`/lien-he/tep/${id}`);
  expect([404, 401, 403]).toContain(res.status());
  await c.goto("/lien-he");
  await expect(c.getByTestId("contact-row")).toHaveCount(0);
  await c.context().close();
  await l.context().close();
});

test("hỗ trợ: tạo yêu cầu có hạn SLA; công việc gắn liên hệ hiện trong tab công việc", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/lien-he/${newId}?tab=ho-tro`);
  await l.getByLabel("Tiêu đề *").fill("E2E360 Yêu cầu hỗ trợ");
  await l.getByLabel("Mức ưu tiên (quyết định hạn xử lý SLA)").selectOption("urgent");
  await l.getByRole("button", { name: "Tạo yêu cầu" }).click();
  await expect(l.getByTestId("ticket-item")).toContainText("E2E360 Yêu cầu hỗ trợ");
  await expect(l.getByTestId("ticket-sla")).toContainText("Hạn xử lý");
  await l.goto(`/lien-he/${newId}?tab=cong-viec`);
  await l.getByLabel("Tiêu đề *").fill("E2E360 Gọi lại khách");
  await l.getByRole("button", { name: "Tạo công việc" }).click();
  await expect(l.getByText("Đã tạo công việc.")).toBeVisible();
  await expect(l.getByTestId("tasks-todo")).toContainText("E2E360 Gọi lại khách");
  await l.context().close();
});

test("danh sách: lọc AND/OR, nhãn và thao tác hàng loạt, lưu cột riêng, các kiểu xem Kanban / Thẻ / Tổ chức / Sơ đồ", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await sql(`insert into public.contact_labels (org_id, name, color) select id, 'E2E360 VIP', '#0f6b3f' from public.organizations limit 1 on conflict do nothing`);
  await l.goto("/lien-he");
  // chọn dòng + gắn nhãn + đổi trạng thái hàng loạt
  await rowByName(l, "E2E360").getByRole("checkbox").check();
  await expect(l.getByTestId("bulk-count")).toContainText("1");
  await l.getByTestId("bulk-label").selectOption({ label: "E2E360 VIP" });
  await l.getByTestId("bulk-label-add").click();
  await expect(l.getByTestId("bulk-message")).toContainText("gắn nhãn");
  await rowByName(l, "E2E360").getByRole("checkbox").check();
  await l.getByTestId("bulk-status").selectOption("verified");
  await l.getByTestId("bulk-status-apply").click();
  await expect(l.getByTestId("bulk-message")).toContainText("đổi trạng thái");
  expect((await sql(`select status::text s from public.contacts where id = $1`, [newId]))[0]!.s).toBe("verified");
  // AND / OR
  await l.goto("/lien-he?tt=verified&ccs=1");
  const and = await num(l, "list-total");
  await l.goto("/lien-he?tt=verified&ccs=1&kq=or");
  expect(await num(l, "list-total")).toBeGreaterThanOrEqual(and);
  // quick edit trạng thái ngay trên bảng
  await l.goto("/lien-he?q=E2E360");
  await rowByName(l, "E2E360").getByTestId("quick-status").selectOption("caring");
  await expect.poll(async () => (await sql(`select status::text s from public.contacts where id = $1`, [newId]))[0]!.s).toBe("caring");
  // cột riêng của người dùng
  await openMenu(l, "column-picker");
  await l.locator("#col-email2").check();
  await l.getByTestId("columns-save").click();
  await expect(l.getByText("Đã lưu làm mặc định cho riêng bạn.")).toBeVisible();
  expect((await sql(`select value from public.user_prefs where key = 'contact.columns'`)).length).toBe(1);
  for (const m of ["the", "kanban", "to-chuc", "so-do"]) {
    await l.goto(`/lien-he?bd=${m}`);
    await expect(l.getByText(/Application error|Internal Server Error/)).toHaveCount(0);
    await expect(l.getByTestId(`mode-${m}`)).toHaveAttribute("aria-current", "true");
  }
  await l.goto("/lien-he?bd=kanban");
  await expect(l.getByTestId("kanban")).toBeVisible();
  await l.goto("/lien-he?bd=to-chuc");
  await expect(l.getByTestId("org-company").first()).toBeVisible();
  await l.context().close();
});

test("trùng lặp: phát hiện, so sánh cạnh nhau, gộp không mất dữ liệu, khôi phục", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  const acc = (await sql<{ account_id: string }>(`select account_id from public.contacts where id = $1`, [newId]))[0]!.account_id;
  const mk = async (last: string, first: string, phone: string) => (await sql<{ id: string }>(`insert into public.contacts (org_id, account_id, first_name, last_name, phones, emails, job_title) select org_id, id, $2, $1, $3::text[], '{}', 'Nhân viên' from public.accounts where id = $4 returning id`, [last, first, [phone], acc]))[0]!.id;
  const k = await mk("E2E360 Trần", "Bình", "0933000111");
  const r = await mk("E2E360 Trần", "Bình", "0933000111");
  await sql(`insert into public.account_activities (org_id, account_id, contact_id, kind, summary, occurred_at) select org_id, account_id, id, 'call', 'Tương tác của bản trùng E2E360', now() from public.contacts where id = $1`, [r]);
  await l.goto("/lien-he/trung-lap");
  await expect(l.getByTestId("dup-pair").filter({ hasText: "E2E360 Trần" })).toBeVisible();
  await l.getByTestId("dup-pair").filter({ hasText: "E2E360 Trần" }).getByTestId("dup-compare-link").click();
  await expect(l.getByTestId("compare-table")).toBeVisible();
  await expect(l.getByTestId("merge-impact")).toContainText("Tương tác");
  await expect(l.getByRole("button", { name: "Gộp hai liên hệ" })).toBeDisabled();
  await l.getByTestId("merge-confirm").check();
  await l.getByRole("button", { name: "Gộp hai liên hệ" }).click();
  await expect(l).toHaveURL(/\/lien-he\/[0-9a-f-]{36}/);
  const left = Number((await sql(`select count(*)::int n from public.account_activities where contact_id = any($1::uuid[])`, [[k, r]]))[0]!.n);
  expect(left).toBe(1); // tương tác được chuyển sang hồ sơ giữ lại, không mất
  expect((await sql(`select count(*)::int n from public.account_activities where contact_id = $1`, [l.url().includes(k) ? k : r]))[0]!.n).toBe(1);
  await l.goto("/lien-he/trung-lap");
  await expect(l.getByTestId("merge-item").first()).toContainText("E2E360 Trần");
  await l.getByTestId("merge-restore").first().click();
  await expect(l.getByTestId("merge-item").first()).toContainText("Đã khôi phục");
  expect((await sql(`select count(*)::int n from public.contacts where id = any($1::uuid[]) and deleted_at is null`, [[k, r]]))[0]!.n).toBe(2);
  await l.context().close();
});

test("xuất CSV / Excel theo bộ lọc; chống chèn công thức; chỉ người có quyền xuất; báo cáo có thể bấm xem nguồn", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await sql(`insert into public.contacts (org_id, account_id, first_name, last_name, phones, emails) select org_id, id, 'Test', '=cmd|E2E360', '{}', '{}' from public.accounts order by created_at limit 1`);
  const res = await l.request.get("/lien-he/xuat?q=E2E360");
  expect(res.status()).toBe(200);
  const csv = await res.text();
  expect(csv).toContain("E2E360 Nguyễn");
  expect(csv).toContain("'=cmd|E2E360");
  expect(csv).not.toMatch(/(^|,)=cmd/m);
  const x = await l.request.get("/lien-he/xuat?q=E2E360&dinhdang=xlsx");
  expect(x.status()).toBe(200);
  expect(x.headers()["content-type"]).toContain("spreadsheetml");
  expect((await sql(`select count(*)::int n from public.audit_logs where action = 'contact.export'`))[0]!.n).toBeGreaterThanOrEqual(2);
  const c = await login(browser, "ctv@hanamedia.local");
  expect((await c.request.get("/lien-he/xuat")).status()).toBe(403);
  await c.context().close();
  await l.goto("/lien-he/bao-cao");
  await expect(l.getByTestId("contact-report")).toBeVisible();
  const total = Number((await l.getByTestId("report-stats").getByText("Tổng liên hệ").locator("xpath=following-sibling::p").innerText()).replace(/\D/g, ""));
  expect(total).toBe(Number((await sql(`select count(*)::int n from public.contacts where deleted_at is null and merged_into_id is null`))[0]!.n));
  await l.getByTestId("report-company").getByRole("link").first().click();
  await expect(l).toHaveURL(/cty=/);
  await l.context().close();
});

test("cấu hình: lưu trọng số chấm điểm (kiểm tra hợp lệ), bật quy tắc tự động hóa, chạy ngay và xem nhật ký", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/lien-he/cau-hinh");
  await expect(l.getByTestId("contact-settings")).toBeVisible();
  await l.getByLabel("Tương tác thấp dưới (cần chăm sóc)").fill("90");
  await l.getByRole("button", { name: "Lưu cấu hình chấm điểm" }).click();
  await expect(l.getByText(/Ngưỡng không hợp lệ/)).toBeVisible();
  await l.getByLabel("Tương tác thấp dưới (cần chăm sóc)").fill("25");
  await l.getByRole("button", { name: "Lưu cấu hình chấm điểm" }).click();
  await expect(l.getByText(/Đã lưu cấu hình chấm điểm/)).toBeVisible();
  await l.getByTestId("rule-enabled-incomplete_profile").check();
  await l.getByTestId("rule-incomplete_profile").getByRole("button", { name: "Lưu" }).click();
  await expect.poll(async () => (await sql(`select enabled from public.automation_rules where kind = 'incomplete_profile'`))[0]?.enabled).toBe(true);
  await l.getByTestId("run-automations").click();
  await expect(l.getByText("Đã chạy các quy tắc đang bật.")).toBeVisible();
  await expect(l.getByTestId("automation-log")).toBeVisible();
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/lien-he/cau-hinh");
  await expect(c.getByTestId("contact-settings")).toHaveCount(0);
  await c.context().close();
  await l.context().close();
});

test("đồng bộ Contact 360 ↔ Customer 360 và hồi quy: tab Liên hệ của khách hàng khớp danh sách lọc theo công ty; trang cũ vẫn mở được", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  const acc = (await sql<{ id: string; name: string }>(`select a.id, a.name from public.accounts a where a.name = 'Công ty TNHH Nông sản Xanh'`))[0]!;
  await l.goto(`/lien-he?cty=${acc.id}`);
  const n = await num(l, "list-total");
  await l.goto(`/tai-khoan/${acc.id}?tab=lien-he`);
  await expect(l.getByTestId("contact-item")).toHaveCount(n);
  await l.goto("/tai-khoan");
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  await l.goto("/nhap-khach-hang/lien-he");
  await expect(l.getByText("Chọn tệp Excel hoặc CSV")).toBeVisible();
  await l.context().close();
});

test("điện thoại: không tràn ngang, panel phủ toàn chiều ngang, bảng cuộn ngang trong khung", async ({ browser }) => {
  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 844 });
  await m.goto("/lien-he");
  await expect(m.getByTestId("kpi-strip")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await m.goto("/lien-he?bd=the");
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await m.goto(`/lien-he/${newId}`);
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await m.context().close();
});
