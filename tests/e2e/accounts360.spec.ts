// Tài khoản khách hàng → Customer 360: KPI, bộ lọc, bảng / Kanban / thẻ, thanh chi tiết bên phải, tạo / sửa, vòng đời, hàng loạt, quyền, xuất, báo cáo.
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL } from "../db/helpers";

const PASSWORD = "MatKhau@123";
const ORG = "00000000-0000-4000-a000-000000000001";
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
// <details> giữ trạng thái mở khi chuyển trang mềm: chỉ mở nếu đang đóng (không bấm đảo trạng thái)
const openMenu = (p: Page, id: string) => p.getByTestId(id).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
const rowByName = (p: Page, name: string | RegExp) => p.getByTestId("account-row").filter({ hasText: name });

test.describe.configure({ mode: "serial" });
let createdId = "";

test.afterAll(async () => {
  // trả CSDL về như cũ để các bộ kiểm thử sau (cùng CSDL) không bị ảnh hưởng
  const mine = `select id from public.accounts where name like '%E2E 360%' or name like 'Bulk E2E%' or name like '=%E2E%'`;
  await sql(`delete from public.tasks where related_type = 'account' and related_id in (${mine})`);
  await sql(`delete from public.opportunities where account_id in (${mine})`);
  await sql(`delete from public.accounts where id in (${mine})`);
  await sql(`delete from public.user_prefs where key like 'account.%'`);
  await sql(`delete from public.saved_views where scope = 'account'`);
  await sql(`delete from public.account_score_settings`);
  await sql(`delete from public.audit_logs where entity_type = 'account' and entity_id is null`);
});

test("đầu trang: KPI lấy từ CSDL, bấm KPI lọc đúng danh sách; góc nhìn nhanh có số đếm; tìm kiếm phía máy chủ", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/tai-khoan");
  await expect(l.getByRole("heading", { name: "Tài khoản khách hàng" })).toBeVisible();
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  const total = await num(l, "list-total");
  expect(await num(l, "qv-count-all")).toBe(total);
  expect(await num(l, "kpi-total")).toBe(total);
  const dbTotal = Number((await sql(`select count(*)::int n from public.accounts where deleted_at is null`))[0]!.n);
  expect(total).toBe(dbTotal);

  const customers = await num(l, "kpi-customers");
  await l.getByTestId("kpi-link-customers").click();
  await expect(l).toHaveURL(/loc=customers/);
  expect(await num(l, "list-total")).toBe(customers);
  await expect(l.getByTestId("qv-customers")).toHaveAttribute("aria-current", "true");

  await l.getByTestId("qv-all").click();
  await l.getByTestId("account-search").fill("0312345678");
  await expect(l).toHaveURL(/q=0312345678/);
  await expect(l.getByTestId("account-row")).toHaveCount(1);
  await expect(rowByName(l, "Nông sản Xanh")).toBeVisible();
  await l.getByTestId("account-search").fill("không-có-khách-này-xyz");
  await expect(l.getByText("Không có tài khoản phù hợp")).toBeVisible();
  await l.getByTestId("account-search").fill("");
  await expect(l.getByTestId("account-row").first()).toBeVisible();
  // tiêu đề cột bấm để sắp xếp; phân trang phía máy chủ
  await l.getByRole("link", { name: "Mã", exact: true }).click();
  await expect(l).toHaveURL(/sx=code/);
  await expect(l.getByTestId("pager")).toBeVisible();
});

test("Customer 360 bên phải: mở không tải lại trang, các tab, Esc đóng và trả tiêu điểm về dòng, mở toàn màn hình", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/tai-khoan");
  const open = rowByName(l, "Nông sản Xanh").getByTestId("open-account");
  await open.click();
  await expect(l).toHaveURL(/chon=/);
  const panel = l.getByTestId("account-panel");
  await expect(panel.getByTestId("panel-title")).toContainText("Công ty TNHH Nông sản Xanh");
  await expect(panel.getByTestId("panel-code")).toHaveText(/KH\d+/);
  for (const t of ["tong-quan", "lien-he", "co-hoi", "bao-gia", "hop-dong", "du-an", "tai-chinh", "cong-viec", "tuong-tac", "nhat-ky", "chinh-sua"]) await expect(panel.getByTestId(`tab-${t}`)).toBeVisible();
  await expect(panel.getByTestId("score-card")).toBeVisible();
  await expect(panel.getByTestId("lifecycle")).toBeVisible();
  await panel.getByTestId("tab-hop-dong").click();
  await expect(l).toHaveURL(/tab=hop-dong/);
  await expect(panel.getByTestId("contract-table")).toContainText("HD0001");
  await panel.getByTestId("tab-tai-chinh").click();
  await expect(panel.getByTestId("finance-tab")).toBeVisible();
  await expect(panel.getByTestId("fin-revenue")).not.toHaveText("—");
  await panel.getByTestId("tab-du-an").click();
  await expect(panel.getByTestId("project-table")).toContainText("DA0001");
  await panel.getByTestId("tab-co-hoi").click();
  await expect(panel.getByTestId("opp-table")).toBeVisible();
  await panel.getByTestId("tab-bao-gia").click();
  await expect(panel.getByTestId("quote-table")).toBeVisible();
  // Esc đóng và trả tiêu điểm về dòng vừa mở
  await l.keyboard.press("Escape");
  await expect(l.getByTestId("account-panel")).toHaveCount(0);
  await expect(l).not.toHaveURL(/chon=/);
  await expect(open).toBeFocused();
  // mở lại rồi mở thành trang toàn màn hình
  await open.click();
  await l.getByTestId("panel-full").click();
  await expect(l).toHaveURL(/\/tai-khoan\/[0-9a-f-]{36}$/);
  await expect(l.getByRole("heading", { name: "Công ty TNHH Nông sản Xanh" })).toBeVisible();
  await l.getByTestId("tab-hop-dong").click();
  await expect(l.getByTestId("contract-table")).toBeVisible();
});

test("tạo tài khoản: cảnh báo trùng khi nhập, mã số thuế trùng bị chặn, tạo xong có mã KH tự động", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/tai-khoan");
  await l.getByTestId("create-account").click();
  const f = l.getByTestId("create-panel");
  await expect(f).toBeVisible();
  await f.getByLabel("Tên doanh nghiệp *").fill("Công ty E2E 360 Trùng");
  await f.getByLabel("Mã số thuế").fill("0312345678");
  await f.getByLabel("Mã số thuế").blur();
  await expect(l.getByTestId("dup-warning")).toContainText("Nông sản Xanh");
  await f.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(l.getByText(/Mã số thuế đã có ở khách hàng/)).toBeVisible();
  await f.getByLabel("Tên doanh nghiệp *").fill("Công ty E2E 360 Mới");
  await f.getByLabel("Mã số thuế").fill("0309999991");
  await f.getByLabel("Email").fill("lienhe@e2e360.example");
  await f.getByLabel("Điện thoại").fill("0909000111");
  await f.getByLabel("Khu vực (tỉnh / thành)").fill("Đà Nẵng");
  await f.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(l).toHaveURL(/\/tai-khoan\/[0-9a-f-]{36}$/);
  createdId = l.url().split("/").pop()!;
  await expect(l.getByRole("heading", { name: "Công ty E2E 360 Mới" })).toBeVisible();
  await expect(l.getByTestId("panel-code")).toHaveText(/KH\d+/);
  await expect(l.getByTestId("info")).toContainText("Đà Nẵng");
  // định dạng sai bị từ chối ở máy chủ
  await l.goto("/tai-khoan?tao=1");
  const g = l.getByTestId("create-panel");
  await g.getByLabel("Tên doanh nghiệp *").fill("Công ty E2E 360 Sai");
  await g.getByLabel("Email").fill("khong-hop-le");
  await g.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(l.getByText(/Email không hợp lệ/)).toBeVisible();
});

test("vòng đời: quy tắc chuyển giai đoạn có thông báo rõ, ghi lịch sử; chỉnh sửa và nhật ký trước / sau", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/tai-khoan/${createdId}`);
  const lc = l.getByTestId("lifecycle");
  await lc.getByLabel("Giai đoạn mới").selectOption("signed");
  await lc.getByRole("button", { name: "Đổi giai đoạn" }).click();
  await expect(lc.getByText(/Cần có hợp đồng đã ký/)).toBeVisible();
  await lc.getByLabel("Giai đoạn mới").selectOption("churned");
  await lc.getByRole("button", { name: "Đổi giai đoạn" }).click();
  await expect(lc.getByText(/Nhập lý do ngừng hợp tác/)).toBeVisible();
  await lc.getByLabel("Giai đoạn mới").selectOption("approached");
  await lc.getByLabel("Ghi chú / lý do").fill("Đã gọi giới thiệu");
  await lc.getByRole("button", { name: "Đổi giai đoạn" }).click();
  await expect(lc.getByText("Đã đổi giai đoạn.")).toBeVisible();
  await expect(l.getByTestId("panel-stage")).toHaveText("Đã tiếp cận");
  await expect(l.getByTestId("stage-history")).toContainText("Đã tiếp cận");
  await expect(l.getByTestId("stage-history")).toContainText("Đã gọi giới thiệu");

  await l.getByTestId("tab-chinh-sua").click();
  await l.getByLabel("Tên viết tắt").fill("E2E360");
  await l.getByLabel("Mức độ ưu tiên").selectOption("high");
  await l.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(l.getByText("Đã lưu.")).toBeVisible();
  await l.getByTestId("tab-nhat-ky").click();
  const audit = l.getByTestId("audit-item").filter({ hasText: "Chỉnh sửa thông tin" }).first();
  await expect(audit).toContainText("Tên viết tắt");
  await expect(audit).toContainText("E2E360");
  await expect(l.getByTestId("audit-item").filter({ hasText: "Thay đổi giai đoạn" }).first()).toBeVisible();
  await expect(l.getByTestId("audit-item").filter({ hasText: "Tạo khách hàng" })).toBeVisible();
});

test("tương tác, người liên hệ chính và công việc gắn với khách hàng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/tai-khoan/${createdId}?tab=tuong-tac`);
  await l.getByLabel("Nội dung *").fill("Gọi tư vấn gói quản lý kênh E2E");
  await l.getByRole("button", { name: "Ghi nhận tương tác" }).click();
  await expect(l.getByText("Đã ghi nhận tương tác.")).toBeVisible();
  await expect(l.getByTestId("activity-timeline")).toContainText("Gọi tư vấn gói quản lý kênh E2E");
  await expect(l.getByTestId("activity-timeline")).toContainText("Chuyển giai đoạn");

  await l.goto(`/tai-khoan/${createdId}?tab=lien-he`);
  await l.getByTestId("contact-form").getByLabel("Họ và tên đệm *").fill("Trần");
  await l.getByTestId("contact-form").getByLabel("Tên", { exact: true }).fill("Thử");
  await l.getByTestId("contact-form").getByLabel("Chức vụ").fill("Giám đốc");
  await l.getByTestId("contact-form").getByLabel("Người ra quyết định").check();
  await l.getByTestId("contact-form").getByRole("button", { name: "Thêm người liên hệ" }).click();
  await expect(l.getByTestId("contact-item").first()).toContainText("Thử Trần");
  await expect(l.getByTestId("contact-item").first()).toContainText("Liên hệ chính"); // người đầu tiên tự thành liên hệ chính
  await expect(l.getByTestId("contact-item").first()).toContainText("Ra quyết định");
  await l.getByTestId("contact-form").getByLabel("Họ và tên đệm *").fill("Lê");
  await l.getByTestId("contact-form").getByLabel("Tên", { exact: true }).fill("Hai");
  await l.getByTestId("contact-form").getByLabel("Người liên hệ chính").check();
  await l.getByTestId("contact-form").getByRole("button", { name: "Thêm người liên hệ" }).click();
  await expect(l.getByTestId("contact-item")).toHaveCount(2);
  await expect(l.getByTestId("contact-list").getByText("Liên hệ chính", { exact: true })).toHaveCount(1); // chỉ một người liên hệ chính
  await expect(l.getByTestId("contact-item").first()).toContainText("Hai Lê");

  await l.goto(`/tai-khoan/${createdId}?tab=cong-viec`);
  await l.getByTestId("task-form").getByLabel("Tiêu đề *").fill("Gọi lại báo giá E2E");
  await l.getByTestId("task-form").getByRole("button", { name: "Tạo công việc" }).click();
  await expect(l.getByTestId("tasks-todo")).toContainText("Gọi lại báo giá E2E");
  await l.goto(`/tai-khoan/${createdId}?tab=co-hoi`);
  await l.getByTestId("opp-form").getByLabel("Tên cơ hội *").fill("Cơ hội E2E 360");
  await l.getByTestId("opp-form").getByLabel("Giá trị dự kiến (₫)").fill("50000000");
  await l.getByTestId("opp-form").getByRole("button", { name: "Tạo cơ hội" }).click();
  await expect(l).toHaveURL(/\/co-hoi\/[0-9a-f-]{36}$/);
  await l.goto(`/tai-khoan/${createdId}?tab=co-hoi`);
  await expect(l.getByTestId("opp-table")).toContainText("Cơ hội E2E 360");
  // ngày tương tác gần nhất đã cập nhật
  await l.goto(`/tai-khoan/${createdId}`);
  await expect(l.getByTestId("overview-tiles")).not.toContainText("Chưa có");
});

test("thao tác hàng loạt: giao người phụ trách, đổi giai đoạn, báo dòng bị bỏ qua; Kanban và thẻ; lưu trữ rồi khôi phục", async ({ browser }) => {
  await sql(`insert into public.accounts (org_id, name, type, owner_id) values ($1, 'Bulk E2E Một', 'customer', null), ($1, 'Bulk E2E Hai', 'customer', null), ($1, 'Bulk E2E Đối tác', 'partner', null)`, [ORG]);
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/tai-khoan?q=Bulk%20E2E");
  await expect(l.getByTestId("account-row")).toHaveCount(3);
  await expect(rowByName(l, "Bulk E2E Một")).toContainText("Chưa giao");
  await rowByName(l, "Bulk E2E Một").getByRole("checkbox").check();
  await rowByName(l, "Bulk E2E Hai").getByRole("checkbox").check();
  await expect(l.getByTestId("bulk-count")).toHaveText("Đã chọn 2");
  await l.getByTestId("bulk-owner").selectOption({ label: "Hòa" });
  await l.getByTestId("bulk-assign").click();
  await expect(l.getByTestId("bulk-message")).toContainText("Đã giao 2 khách hàng");
  await expect(rowByName(l, "Bulk E2E Một")).toContainText("Hòa");
  await expect(l.getByTestId("bulk-bar")).toHaveCount(0); // bỏ chọn sau khi xong

  // đổi giai đoạn hàng loạt: đối tác bị bỏ qua kèm lý do
  await l.getByTestId("select-all").check();
  await l.getByTestId("bulk-stage").selectOption("approached");
  await l.getByTestId("bulk-stage-apply").click();
  await expect(l.getByTestId("bulk-message")).toContainText("Đã đổi giai đoạn 2 khách hàng, bỏ qua 1");
  await expect(l.getByTestId("bulk-message")).toContainText("Vòng đời chỉ áp dụng cho khách hàng");
  await expect(rowByName(l, "Bulk E2E Một")).toContainText("Đã tiếp cận");

  // Kanban: ô "Chuyển đến" (bàn phím / điện thoại) đổi giai đoạn; thẻ chỉ gồm khách hàng
  await l.goto("/tai-khoan?q=Bulk%20E2E&bd=kanban");
  await expect(l.getByTestId("kanban")).toBeVisible();
  await expect(l.getByTestId("kanban")).not.toContainText("Bulk E2E Đối tác");
  const card = l.locator("[data-card]").filter({ hasText: "Bulk E2E Một" }).first();
  await card.getByLabel(/Chuyển .* đến/).selectOption("consulting");
  await expect.poll(async () => (await sql<{ s: string }>(`select stage::text s from public.accounts where name = 'Bulk E2E Một'`))[0]!.s).toBe("consulting");
  await l.reload();
  await expect(l.locator('[data-column="consulting"]')).toContainText("Bulk E2E Một");
  // quy tắc nghiệp vụ trong Kanban: không thể chuyển sang Đã ký khi chưa có hợp đồng — thẻ trở về chỗ cũ kèm thông báo
  await l.locator("[data-card]").filter({ hasText: "Bulk E2E Hai" }).first().getByLabel(/Chuyển .* đến/).selectOption("signed");
  await expect(l.getByText(/Cần có hợp đồng đã ký/)).toBeVisible();
  await expect(l.locator('[data-column="approached"]')).toContainText("Bulk E2E Hai");

  await l.goto("/tai-khoan?q=Bulk%20E2E&bd=the");
  await expect(l.getByTestId("account-cards")).toContainText("Bulk E2E Một");

  // lưu trữ → không còn trong danh sách thường, có trong Lưu trữ → khôi phục
  await l.goto("/tai-khoan?q=Bulk%20E2E");
  await rowByName(l, "Bulk E2E Hai").getByRole("checkbox").check();
  await l.getByTestId("bulk-archive").click();
  await expect(l.getByTestId("bulk-message")).toContainText("Đã lưu trữ 1");
  await expect(l.getByTestId("account-row")).toHaveCount(2);
  await l.getByTestId("toggle-archived").click();
  await expect(l).toHaveURL(/lt=1/);
  await expect(rowByName(l, "Bulk E2E Hai")).toBeVisible();
  await rowByName(l, "Bulk E2E Hai").getByRole("checkbox").check();
  await l.getByTestId("bulk-restore").click();
  await expect(l.getByTestId("bulk-message")).toContainText("Đã khôi phục 1");
  // khách còn hợp đồng / dự án không lưu trữ được: báo rõ lý do
  await l.goto("/tai-khoan?q=N%C3%B4ng%20s%E1%BA%A3n%20Xanh");
  await rowByName(l, "Nông sản Xanh").getByRole("checkbox").check();
  await l.getByTestId("bulk-archive").click();
  await expect(l.getByTestId("bulk-message")).toContainText("bỏ qua 1");
  await expect(rowByName(l, "Nông sản Xanh")).toBeVisible();
});

test("cột hiển thị, góc nhìn đã lưu, bộ lọc AND / OR và cấu hình riêng của từng người dùng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/tai-khoan");
  await expect(l.getByRole("columnheader", { name: "Ngành nghề" })).toBeVisible();
  await openMenu(l, "column-picker");
  await l.getByLabel("Ngành nghề", { exact: true }).uncheck();
  await l.getByLabel("Mã số thuế", { exact: true }).check();
  await l.getByTestId("columns-apply").click();
  await expect(l).toHaveURL(/cot=/);
  await expect(l.getByRole("columnheader", { name: "Ngành nghề" })).toHaveCount(0);
  await expect(l.getByRole("columnheader", { name: "Mã số thuế" })).toBeVisible();
  await openMenu(l, "column-picker");
  await l.getByTestId("columns-save").click();
  await expect(l.getByText("Đã lưu làm mặc định cho riêng bạn.")).toBeVisible();
  await l.goto("/tai-khoan?loc="); // mở lại: cột lấy từ cấu hình riêng đã lưu
  await expect(l.getByRole("columnheader", { name: "Mã số thuế" })).toBeVisible();
  // người dùng khác không bị ảnh hưởng
  const k = await login(browser, "ketoan@hanamedia.local");
  await k.goto("/tai-khoan");
  await expect(k.getByRole("columnheader", { name: "Ngành nghề" })).toBeVisible();
  await expect(k.getByRole("columnheader", { name: "Mã số thuế" })).toHaveCount(0);

  // bộ lọc nâng cao: loại = đối tác HOẶC giai đoạn = đã tiếp cận
  await l.goto("/tai-khoan?loc=");
  await openMenu(l, "filter-panel");
  await l.getByLabel("Loại tài khoản").selectOption("partner");
  await l.getByLabel("Trạng thái / giai đoạn").selectOption("approached");
  const dbAnd = Number((await sql(`select count(*)::int n from public.accounts where deleted_at is null and type = 'partner' and stage = 'approached'`))[0]!.n);
  const dbOr = Number((await sql(`select count(*)::int n from public.accounts where deleted_at is null and (type = 'partner' or stage = 'approached')`))[0]!.n);
  await l.getByTestId("filter-apply").click();
  await expect(l.getByTestId("list-total")).toContainText(String(dbAnd));
  await openMenu(l, "filter-panel");
  await l.getByTestId("filter-mode").selectOption("or");
  await l.getByTestId("filter-apply").click();
  await expect(l).toHaveURL(/kq=or/);
  await expect(l.getByTestId("list-total")).toContainText(String(dbOr));
  await expect(l.getByTestId("filter-active-count")).toContainText("2");

  // lưu góc nhìn cá nhân, mở lại từ menu; đặt làm mặc định
  await openMenu(l, "views-menu");
  await l.getByTestId("save-view-form").getByLabel("Tên góc nhìn").fill("Đối tác hoặc mới tiếp cận");
  await l.getByTestId("save-view-form").getByRole("button", { name: "Lưu góc nhìn hiện tại" }).click();
  await expect(l.getByTestId("save-view-form").getByText("Đã lưu góc nhìn.")).toBeVisible();
  await l.goto("/tai-khoan?loc=");
  await openMenu(l, "views-menu");
  await l.getByTestId("saved-view-link").filter({ hasText: "Đối tác hoặc mới tiếp cận" }).click();
  await expect(l).toHaveURL(/kq=or/);
  await expect(l.getByTestId("list-total")).toContainText(String(dbOr));
  await openMenu(l, "views-menu");
  await l.getByTestId("set-default-view").click();
  await expect(l.getByText("Đã đặt làm chế độ xem mặc định của bạn.")).toBeVisible();
  await l.goto("/tai-khoan");
  await expect(l).toHaveURL(/kq=or/);
  // kế toán không thấy góc nhìn cá nhân của leader
  await k.goto("/tai-khoan");
  await openMenu(k, "views-menu");
  await expect(k.getByTestId("saved-views")).toHaveCount(0);
  // tùy chỉnh KPI hiển thị
  await l.goto("/tai-khoan?loc=");
  await expect(l.getByTestId("kpi-pipeline")).toHaveCount(0);
  await openMenu(l, "kpi-picker");
  await l.getByLabel("Giá trị cơ hội đang mở").check();
  await l.getByTestId("kpi-save").click();
  await expect(l.getByTestId("kpi-pipeline")).toBeVisible();
  // trả cấu hình cá nhân về mặc định để các ca sau không bị chế độ xem mặc định chi phối
  await sql(`delete from public.user_prefs where key like 'account.%'`);
});

test("phân quyền trên giao diện và qua đường dẫn trực tiếp", async ({ browser }) => {
  const k = await login(browser, "ketoan@hanamedia.local");
  await k.goto("/tai-khoan?loc=");
  await expect(k.getByTestId("account-table")).toBeVisible();
  await expect(k.getByTestId("kpi-revenue")).toBeVisible(); // kế toán có finance.view
  await expect(k.getByTestId("create-account")).toHaveCount(0);
  await expect(k.getByTestId("import-excel")).toHaveCount(0);
  await expect(k.getByTestId("toggle-archived")).toHaveCount(0);
  await expect(k.getByTestId("open-settings")).toHaveCount(0);
  await expect(k.getByTestId("export-csv")).toBeVisible();
  await rowByName(k, "Nông sản Xanh").getByTestId("open-account").click();
  await expect(k.getByTestId("tab-chinh-sua")).toHaveCount(0);
  await expect(k.getByTestId("tab-tai-chinh")).toBeVisible();
  await expect(k.getByTestId("tab-nhat-ky")).toHaveCount(0); // không có crm.audit
  await expect(k.getByTestId("quick-actions")).not.toContainText("Tạo cơ hội");
  const id = (await sql<{ id: string }>(`select id from public.accounts where name like '%Nông sản Xanh'`))[0]!.id;
  await k.goto(`/tai-khoan/${id}?tab=chinh-sua`); // đường dẫn trực tiếp tới tab không có quyền → về Tổng quan
  await expect(k.getByTestId("tab-content-tong-quan")).toBeVisible();
  await k.goto("/tai-khoan/cau-hinh");
  await expect(k.getByText(/chưa có quyền xem/)).toBeVisible();

  const t = await login(browser, "truongnhom@hanamedia.local"); // có crm.view nhưng không có finance.view
  await t.goto("/tai-khoan?loc=");
  await expect(t.getByTestId("account-table")).toBeVisible();
  await expect(t.getByTestId("kpi-revenue")).toHaveCount(0);
  await expect(t.getByTestId("kpi-debt")).toHaveCount(0);
  await expect(t.getByRole("columnheader", { name: "Doanh thu" })).toHaveCount(0);
  await expect(t.getByRole("columnheader", { name: "Công nợ" })).toHaveCount(0);
  await openMenu(t, "filter-panel");
  await expect(t.getByLabel("Doanh thu từ (₫)")).toHaveCount(0);
  await t.goto(`/tai-khoan/${id}`);
  await expect(t.getByTestId("tab-tai-chinh")).toHaveCount(0);
  await expect(t.getByTestId("tile-revenue")).toHaveCount(0);
  await expect(t.getByTestId("tile-debt")).toHaveCount(0);

  const h = await login(browser, "hieu@hanamedia.local"); // Content: không có quyền CRM
  await h.goto("/tai-khoan");
  await expect(h.getByText(/chưa có quyền xem/)).toBeVisible();
  await h.goto(`/tai-khoan/${id}`);
  await expect(h.getByText(/chưa có quyền xem/)).toBeVisible();
  await expect(h.getByTestId("customer360")).toHaveCount(0);
  expect((await h.request.get("/tai-khoan/xuat")).status()).toBe(403);
});

test("xuất CSV: theo bộ lọc / dòng chọn / cột chọn, chống chèn công thức, ghi nhật ký, chặn người không có quyền", async ({ browser }) => {
  await sql(`insert into public.accounts (org_id, name, type, owner_id) values ($1, '=HYPERLINK("http://x")E2E 360', 'customer', null)`, [ORG]);
  const before = Number((await sql(`select count(*)::int n from public.audit_logs where action = 'account.export'`))[0]!.n);
  const l = await login(browser, "leader@hanamedia.local");
  const res = await l.request.get("/tai-khoan/xuat");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  const text = await res.text();
  expect(text.startsWith("﻿")).toBe(true);
  expect(text).toContain("Khách hàng");
  expect(text).toContain("Công ty TNHH Nông sản Xanh");
  expect(text).toContain(`"'=HYPERLINK`); // ô bắt đầu bằng "=" được thêm dấu nháy
  expect(text).not.toMatch(/(^|,|\n)=HYPERLINK/);
  const filtered = await (await l.request.get("/tai-khoan/xuat?q=Mặt Trời")).text();
  expect(filtered).toContain("Du lịch Mặt Trời");
  expect(filtered).not.toContain("Nông sản Xanh");
  const id = (await sql<{ id: string }>(`select id from public.accounts where name like '%Nông sản Xanh'`))[0]!.id;
  const picked = await (await l.request.get(`/tai-khoan/xuat?ids=${id}&cot=code,tax_code`)).text();
  expect(picked.split("\r\n").filter(Boolean)).toHaveLength(2); // tiêu đề + 1 dòng
  expect(picked).toContain("Mã số thuế");
  expect(picked).not.toContain("Ngành nghề");
  const after = Number((await sql(`select count(*)::int n from public.audit_logs where action = 'account.export'`))[0]!.n);
  expect(after).toBe(before + 3);
  const t = await login(browser, "truongnhom@hanamedia.local");
  const tt = await (await t.request.get("/tai-khoan/xuat")).text();
  expect(tt).not.toContain("Doanh thu"); // không có finance.view → cột tiền bị bỏ
  const k = await login(browser, "ctv@hanamedia.local");
  expect((await k.request.get("/tai-khoan/xuat")).status()).toBe(403);
});

test("báo cáo khách hàng và cấu hình chấm điểm", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/tai-khoan");
  await l.getByTestId("open-report").click();
  await expect(l).toHaveURL(/\/tai-khoan\/bao-cao$/);
  for (const id of ["report-rates", "rp-growth", "rp-stage", "rp-industry", "rp-province", "rp-top", "rp-aging", "rp-owner", "rp-opps"]) await expect(l.getByTestId(id)).toBeVisible();
  await expect(l.getByTestId("report-clv")).toContainText(/Chưa đủ dữ liệu|₫|tr|tỷ/);
  await l.getByTestId("rp-owner").getByRole("link", { name: "Leader Sản xuất" }).click(); // drill-down sang danh sách nguồn
  await expect(l).toHaveURL(/\/tai-khoan\?nguoi=/);
  await expect(l.getByTestId("account-row").first()).toBeVisible();

  await l.goto("/tai-khoan/cau-hinh");
  await expect(l.getByTestId("score-settings-form")).toBeVisible();
  await l.getByLabel("VIP từ").fill("50"); // ngưỡng không giảm dần
  await l.getByRole("button", { name: "Lưu cấu hình" }).click();
  await expect(l.getByText(/Ngưỡng điểm phải giảm dần/)).toBeVisible();
  await l.getByLabel("VIP từ").fill("90");
  await l.getByLabel("Doanh thu", { exact: true }).fill("30");
  await l.getByRole("button", { name: "Lưu cấu hình" }).click();
  await expect(l.getByText(/Đã lưu cấu hình chấm điểm/)).toBeVisible();
  expect(Number((await sql<{ w: number }>(`select (weights->>'revenue')::int w from public.account_score_settings`))[0]!.w)).toBe(30);
  await l.goto("/tai-khoan");
  await rowByName(l, "Nông sản Xanh").getByTestId("open-account").click();
  await expect(l.getByTestId("score-card")).toContainText(/Điểm khách hàng/);
});

test("màn hình hẹp: thanh chi tiết là ngăn trượt đọc được; điện thoại không tràn ngang", async ({ browser }) => {
  const n = await login(browser, "leader@hanamedia.local", { width: 1100, height: 760 });
  await n.goto("/tai-khoan");
  await rowByName(n, "Nông sản Xanh").getByTestId("open-account").click();
  const shell = n.getByTestId("account-panel-shell");
  await expect(shell).toBeVisible();
  await expect(n.getByTestId("panel-title")).toBeVisible();
  const box = (await shell.boundingBox())!;
  expect(box.width).toBeGreaterThan(420);
  expect(box.x + box.width).toBeLessThanOrEqual(1100 + 1);
  await expect(n.getByTestId("panel-title")).toBeInViewport();
  expect(await n.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await n.getByTestId("panel-close").click();
  await expect(n.getByTestId("account-panel")).toHaveCount(0);

  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 800 });
  await m.goto("/tai-khoan");
  await expect(m.getByTestId("kpi-strip")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await m.goto("/tai-khoan?bd=the");
  await expect(m.getByTestId("account-cards")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await m.goto(`/tai-khoan/${createdId}`);
  await expect(m.getByTestId("panel-title")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
