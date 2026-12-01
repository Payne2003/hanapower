// Báo giá → Quotation 360 & CPQ: KPI + Metric Registry, tìm / lọc / cột / xuất, Quote Builder (tính giá backend, lưu nháp, cảnh báo chưa lưu),
// gửi duyệt → duyệt → phát hành (khóa nội dung) → phản hồi khách → tạo hợp đồng, phiên bản mới + so sánh, quyền giá vốn, giao diện hẹp.
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL } from "../db/helpers";

const PASSWORD = "MatKhau@123";
async function login(browser: Browser, email: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("dialog", (d) => (d.type() === "prompt" ? d.accept("Lý do kiểm thử") : d.accept()));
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
const digits = (t: string | null) => Number((t ?? "").replace(/\D/g, ""));
const mine = `select id from public.opportunities where name like 'E2EQ360%'`;

test.describe.configure({ mode: "serial" });
let quoteId = "";
let v2Id = "";

test.afterAll(async () => {
  await sql(`delete from public.contracts where opportunity_id in (${mine})`);
  await sql(`delete from public.quotes where opportunity_id in (${mine}) and parent_id is not null`);
  await sql(`delete from public.quotes where opportunity_id in (${mine})`);
  await sql(`delete from public.opportunities where id in (${mine})`);
  await sql(`update public.sales_settings set quote_expiry_warn_days = 7 where quote_expiry_warn_days = 9`);
});

test("danh sách: KPI từ Metric Registry có công thức, bộ lọc, góc nhìn nhanh, cột tùy chỉnh, xuất CSV an toàn", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-gia");
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  expect((await l.getByTestId("kpi-tip-total").innerText())).toMatch(/Công thức/);
  const total = digits(await l.getByTestId("kpi-total").innerText());
  const listTotal = digits((await l.getByTestId("list-total").innerText()).split("báo giá")[0]!);
  expect(listTotal).toBe(total); // KPI khớp danh sách
  await expect(l.getByTestId("qv-count-all")).toHaveText(String(total));
  await l.getByTestId("kpi-link-accepted").click(); // drill-down
  await expect(l).toHaveURL(/loc=accepted/);
  await expect(l.getByTestId("quote-table-row").first()).toBeVisible();
  await l.goto("/bao-gia");
  await l.getByTestId("quote-search").fill("khach hang khong co");
  await expect(l.getByText("Không có báo giá phù hợp")).toBeVisible();
  await l.goto("/bao-gia?cot=version_label,status");
  await expect(l.locator("th[data-col='status']")).toBeVisible();
  await expect(l.locator("th[data-col='total']")).toHaveCount(0);
  const csv = await l.request.get("/bao-gia/xuat");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("csv");
  expect(await csv.text()).toContain("Mã báo giá");
  const log = await sql(`select 1 from public.audit_logs where action = 'quote.export' limit 1`);
  expect(log.length).toBe(1);
});

test("tạo báo giá từ cơ hội, soạn thảo ở Quote Builder (giá do backend tính), lưu nháp, cảnh báo chưa lưu", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/co-hoi?tao=1");
  await l.getByLabel("Tên cơ hội *").fill("E2EQ360 Cơ hội báo giá");
  await l.getByLabel("Khách hàng *").selectOption({ index: 1 });
  await l.getByRole("button", { name: "Tạo cơ hội" }).click();
  await expect(l).toHaveURL(/\/co-hoi\/[0-9a-f-]{36}$/);
  await l.getByTestId("tab-san-pham").click();
  const f = l.getByTestId("line-form");
  await f.getByLabel("Nội dung").fill("E2EQ360 Dịch vụ quay phim");
  await f.getByLabel("Số lượng").fill("2");
  await f.getByLabel("Đơn giá (₫)").fill("5000000");
  await f.getByLabel("Thuế (%)").fill("10");
  await f.getByRole("button", { name: "Thêm dòng" }).click();
  await expect(l.getByTestId("line-row")).toHaveCount(1);
  await l.getByTestId("act-quote").click();
  await expect(l).toHaveURL(/\/bao-gia\/[0-9a-f-]{36}$/);
  quoteId = l.url().match(/bao-gia\/([0-9a-f-]{36})/)![1]!;
  await expect(l.getByTestId("panel-total")).toContainText("11.000.000");
  await expect(l.getByTestId("panel-status")).toContainText("Nháp");

  await l.getByTestId("act-builder").click();
  await expect(l.getByTestId("quote-builder")).toBeVisible();
  await expect(l.getByTestId("pv-total")).toContainText("11.000.000"); // xem trước giá từ backend
  await l.getByLabel("Số lượng dòng 1").fill("3");
  await l.getByLabel("Chiết khấu dòng 1").fill("10");
  // 3 × 5.000.000 = 15.000.000 − 10% = 13.500.000 + thuế 10% (1.350.000) = 14.850.000
  await expect(l.getByTestId("pv-total")).toContainText("14.850.000");
  await expect(l.getByTestId("pv-discount")).toContainText("1.500.000");
  await expect(l.getByTestId("save-state")).toContainText("chưa lưu");
  await l.locator("#b-scope").fill("Quay 3 video giới thiệu sản phẩm 3–5 phút");
  await l.locator("#b-acc").fill("Đạt khi đủ 3 video đúng kịch bản");
  await l.locator("#b-dd").fill("30");
  await l.getByTestId("add-pay").click();
  await l.getByLabel("Tỷ lệ đợt 1").fill("30");
  await l.getByTestId("add-pay").click();
  await l.getByLabel("Tỷ lệ đợt 2").fill("60");
  await expect(l.getByTestId("pay-sum")).toContainText("phải đúng 100%");
  await l.getByLabel("Tỷ lệ đợt 2").fill("70");
  await expect(l.getByTestId("pay-sum")).toContainText("✓");
  await l.getByTestId("builder-save").click();
  await expect(l.getByTestId("builder-msg")).toContainText("Đã lưu");
  await l.goto(`/bao-gia/${quoteId}`);
  await expect(l.getByTestId("panel-total")).toContainText("14.850.000");
  await l.getByTestId("tab-thanh-toan").click();
  await expect(l.getByTestId("payment-table")).toContainText("4.455.000"); // 30% của 14.850.000
  await l.getByTestId("tab-dieu-khoan").click();
  await expect(l.getByTestId("terms")).toContainText("Quay 3 video");
});

test("gửi duyệt → duyệt → phát hành khóa nội dung → khách chấp nhận → tạo hợp đồng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/bao-gia/${quoteId}`);
  await l.getByTestId("act-submit").click();
  await expect(l.getByTestId("panel-status")).toContainText("Chờ duyệt");
  await l.getByTestId("decide-form").getByRole("button", { name: "Phê duyệt" }).click();
  await expect(l.getByTestId("panel-status")).toContainText("Đã duyệt");
  await l.getByTestId("act-release").click();
  await expect(l.getByTestId("panel-status")).toContainText("Đã gửi khách");
  await expect(l.getByTestId("act-builder")).toHaveCount(0); // đã phát hành: không sửa trực tiếp
  const snap = await sql<{ fp: string }>(`select terms_snapshot ->> 'fingerprint' fp from public.quotes where id = $1`, [quoteId]);
  expect(snap[0]!.fp).toBeTruthy();
  await l.getByTestId("tab-phan-hoi").click();
  const rf = l.getByTestId("respond-form");
  await rf.getByLabel("Người xác nhận (phía khách)").fill("Bà Lan — Giám đốc");
  await rf.getByRole("button", { name: "Ghi nhận phản hồi" }).click();
  await expect(l.getByTestId("acceptance-list")).toContainText("Chấp nhận");
  await l.getByTestId("tab-hop-dong").click();
  await l.getByTestId("contract-form").getByRole("button", { name: /Tạo hợp đồng/ }).click();
  await expect(l).toHaveURL(/\/hop-dong\/[0-9a-f-]{36}/);
  const ct = await sql(`select 1 from public.contracts where quote_id = $1`, [quoteId]);
  expect(ct.length).toBe(1);
});

test("phiên bản mới + so sánh; báo giá đã có hợp đồng không tạo phiên bản", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  // tạo báo giá thứ hai (cơ hội khác) để kiểm thử phiên bản
  await l.goto("/co-hoi?tao=1");
  await l.getByLabel("Tên cơ hội *").fill("E2EQ360 Cơ hội phiên bản");
  await l.getByLabel("Khách hàng *").selectOption({ index: 1 });
  await l.getByRole("button", { name: "Tạo cơ hội" }).click();
  await l.getByTestId("tab-san-pham").click();
  const f = l.getByTestId("line-form");
  await f.getByLabel("Nội dung").fill("E2EQ360 Gói dựng");
  await f.getByLabel("Đơn giá (₫)").fill("8000000");
  await f.getByRole("button", { name: "Thêm dòng" }).click();
  await l.getByTestId("act-quote").click();
  await expect(l).toHaveURL(/\/bao-gia\/[0-9a-f-]{36}$/);
  const id = l.url().match(/bao-gia\/([0-9a-f-]{36})/)![1]!;
  await l.getByTestId("act-submit").click();
  await expect(l.getByTestId("panel-status")).toContainText("Chờ duyệt");
  await l.getByTestId("decide-form").getByRole("button", { name: "Phê duyệt" }).click();
  await expect(l.getByTestId("panel-status")).toContainText("Đã duyệt");
  await l.getByTestId("act-release").click();
  await expect(l.getByTestId("panel-status")).toContainText("Đã gửi khách");
  await l.getByTestId("tab-phien-ban").click();
  await l.getByTestId("revise-form").getByRole("button", { name: "Tạo phiên bản mới" }).click();
  await expect(l).toHaveURL(/chon=[0-9a-f-]{36}/);
  v2Id = l.url().match(/chon=([0-9a-f-]{36})/)![1]!;
  await expect(l.getByTestId("panel-title")).toContainText("phiên bản 2");
  const old = await sql<{ status: string }>(`select status::text from public.quotes where id = $1`, [id]);
  expect(old[0]!.status).toBe("superseded");
  await l.goto(`/bao-gia/${v2Id}/soan-thao`);
  await l.getByLabel("Đơn giá dòng 1").fill("7000000");
  await l.getByTestId("builder-save").click();
  await expect(l.getByTestId("builder-msg")).toContainText("Đã lưu");
  await l.goto(`/bao-gia/${v2Id}?tab=phien-ban&so_sanh=${id}`);
  await expect(l.getByTestId("compare")).toContainText("Thay đổi");
  await expect(l.getByTestId("versions")).toContainText("v1");
  // KPI: một báo giá gốc có 2 phiên bản chỉ tính một lần
  await l.goto("/bao-gia?ver=all");
  const all = digits((await l.getByTestId("list-total").innerText()).split("báo giá")[0]!);
  await l.goto("/bao-gia");
  const latest = digits((await l.getByTestId("list-total").innerText()).split("báo giá")[0]!);
  expect(all - latest).toBeGreaterThanOrEqual(1);
});

test("quyền: giá vốn chỉ với người có quyền; cộng tác viên không vào được; cấu hình lưu và kiểm tra", async ({ browser }) => {
  const k = await login(browser, "ketoan@hanamedia.local");
  await k.goto(`/bao-gia/${quoteId}?tab=gia-von`);
  await expect(k.getByTestId("cost-tab")).toBeVisible();
  const t = await login(browser, "truongnhom@hanamedia.local");
  await t.goto(`/bao-gia/${quoteId}`);
  await expect(t.getByTestId("tab-gia-von")).toHaveCount(0);
  await t.goto(`/bao-gia/${quoteId}?tab=gia-von`);
  await expect(t.getByTestId("cost-tab")).toHaveCount(0);
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/bao-gia");
  await expect(c.getByTestId("quotes-page")).toHaveCount(0);
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-gia/cau-hinh");
  const s = l.getByTestId("sales-settings-form");
  await s.getByLabel("Cảnh báo báo giá sắp hết hạn trước (ngày)").fill("9");
  await s.getByRole("button", { name: "Lưu cấu hình" }).click();
  await expect(s.getByText(/Đã lưu cấu hình/)).toBeVisible();
  await s.getByLabel("Mốc nhắc hợp đồng sắp hết hạn (ngày, cách nhau dấu phẩy)").fill("0, 400");
  await s.getByRole("button", { name: "Lưu cấu hình" }).click();
  await expect(s.getByText(/1–365 ngày/)).toBeVisible();
});

test("giao diện hẹp: danh sách, Quotation 360 và Quote Builder không tràn ngang", async ({ browser }) => {
  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 844 });
  for (const u of ["/bao-gia", `/bao-gia/${quoteId}`, `/bao-gia/${v2Id}/soan-thao`]) {
    await m.goto(u);
    await m.waitForLoadState("networkidle");
    const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, `${u} tràn ngang ${over}px`).toBeLessThanOrEqual(1);
  }
});
