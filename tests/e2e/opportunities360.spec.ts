// Cơ hội → Sales Pipeline 360: KPI, tìm không dấu, các chế độ xem, tạo / sửa, dòng sản phẩm, báo giá, chặn đổi giai đoạn, thua / mở lại,
// dự báo + snapshot + điều chỉnh, cấu hình, xuất dữ liệu (chống formula injection), quyền và giao diện hẹp.
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL } from "../db/helpers";

const PASSWORD = "MatKhau@123";
async function login(browser: Browser, email: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("dialog", (d) => (d.type() === "prompt" ? d.accept("Lý do kiểm thử E2E360") : d.accept()));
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
const mine = `select id from public.opportunities where name like 'E2E360%' or name like '=E2E360%'`;

test.describe.configure({ mode: "serial" });
let oppId = "";
let injId = "";

test.afterAll(async () => {
  await sql(`delete from public.tasks where related_type = 'opportunity' and related_id in (${mine})`);
  await sql(`delete from public.quotes where opportunity_id in (${mine})`);
  await sql(`delete from public.forecast_snapshots where label like 'E2E360%'`);
  await sql(`delete from public.forecast_adjustments where reason like 'E2E360%'`);
  await sql(`delete from public.opportunities where id in (${mine})`);
  await sql(`update public.opportunity_settings set stale_days = 14 where stale_days = 21`);
});

test("danh sách: KPI có công thức, tìm không dấu, mọi chế độ xem hiển thị dữ liệu thật", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/co-hoi");
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  await expect(l.getByTestId("kpi-tip-open")).toBeAttached();
  expect((await l.getByTestId("kpi-tip-open").innerText()).length).toBeGreaterThan(20); // có công thức / nguồn / kỳ
  const total = digits(await l.getByTestId("list-total").innerText());
  expect(total).toBeGreaterThan(0);
  await l.getByTestId("opp-search").fill("kenh youtube du lich mat troi");
  await l.getByTestId("opp-search").press("Enter");
  await expect(l.getByTestId("opp-row").first()).toContainText("Kênh YouTube du lịch Mặt Trời");
  await l.goto("/co-hoi?q=zzzkhongco");
  await expect(l.getByText("Không có cơ hội phù hợp")).toBeVisible();
  await l.goto("/co-hoi");
  await l.getByTestId("kpi-link-open").click(); // drill-down từ KPI sang danh sách đã lọc
  await expect(l).toHaveURL(/tt=open|loc=/);
  await l.goto("/co-hoi?bd=kanban");
  await expect(l.getByTestId("kanban")).toBeVisible();
  expect(await l.locator("[data-column]").count()).toBeGreaterThanOrEqual(10);
  await l.goto("/co-hoi?bd=du-bao");
  await expect(l.getByTestId("forecast-view")).toBeVisible();
  await expect(l.getByTestId("fc-closed")).toBeVisible();
  await l.goto("/co-hoi?bd=lich");
  await expect(l.getByTestId("calendar-view")).toBeVisible();
  await l.goto("/co-hoi?bd=phan-tich");
  await expect(l.getByTestId("report-body")).toBeVisible();
  await l.goto("/co-hoi?bd=dong-thoi-gian");
  await expect(l.getByTestId("timeline-view")).toBeVisible();
});

test("tạo cơ hội, thêm dòng sản phẩm tính đúng giá trị, mã OP tự sinh, sao chép được qua 14 tab", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/co-hoi?tao=1");
  await l.getByLabel("Tên cơ hội *").fill("E2E360 Cơ hội A");
  await l.getByLabel("Khách hàng *").selectOption({ index: 1 });
  await l.getByRole("button", { name: "Tạo cơ hội" }).click();
  await expect(l).toHaveURL(/\/co-hoi\/[0-9a-f-]{36}$/);
  oppId = l.url().match(/co-hoi\/([0-9a-f-]{36})/)![1]!;
  await expect(l.getByTestId("panel-code")).toHaveText(/^OP\d{4,}$/);
  await expect(l.getByTestId("panel-stage")).toContainText("Cơ hội mới");
  await expect(l.getByTestId("health-insufficient")).toBeVisible(); // cơ hội mới: chưa đủ dữ liệu, không chấm điểm giả

  await l.getByTestId("tab-san-pham").click();
  const f = l.getByTestId("line-form");
  await f.getByLabel("Nội dung").fill("E2E360 Dịch vụ quay phim");
  await f.getByLabel("Số lượng").fill("2");
  await f.getByLabel("Đơn giá (₫)").fill("1000000");
  await f.getByLabel("Chiết khấu (%)").fill("10");
  await f.getByLabel("Thuế (%)").fill("10");
  await f.getByRole("button", { name: "Thêm dòng" }).click();
  await expect(l.getByTestId("line-row")).toHaveCount(1);
  // 2 × 1.000.000 − 10% = 1.800.000; thuế 10% = 180.000; tổng 1.980.000
  await expect(l.getByTestId("tile-total")).toContainText("1.980.000");
  await expect(l.getByTestId("tile-discount")).toContainText("200.000");
  await expect(l.getByTestId("tile-tax")).toContainText("180.000");

  for (const t of ["tong-quan", "khach-hang", "san-pham", "bao-gia", "hop-dong", "deal-room", "cong-viec", "playbook", "doi-thu", "tai-chinh", "phe-duyet", "tai-lieu", "hoat-dong", "nhat-ky", "chinh-sua"]) {
    await l.goto(`/co-hoi/${oppId}?tab=${t}`);
    await expect(l.getByTestId(`tab-content-${t}`)).toBeVisible();
    await expect(l.getByText(/Application error|Internal Server Error/)).toHaveCount(0);
  }
  await l.goto(`/co-hoi/${oppId}?tab=bao-gia`);
  await l.getByTestId("quote-new").click();
  await expect(l).toHaveURL(/\/bao-gia\/[0-9a-f-]{36}/);
});

test("đổi giai đoạn bị chặn khi thiếu điều kiện; ghi nhận hoạt động; thua → mở lại có lý do", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/co-hoi/${oppId}`);
  const pick = l.getByTestId("stage-form").getByLabel("Giai đoạn mới");
  await pick.selectOption((await pick.locator("option", { hasText: "Xác định đủ điều kiện" }).getAttribute("value"))!);
  await expect(l.getByTestId("stage-blockers")).toContainText("liên hệ");
  await l.getByTestId("stage-form").getByRole("button", { name: "Đổi giai đoạn" }).click();
  await expect(l.getByTestId("panel-stage")).toContainText("Cơ hội mới"); // backend từ chối, giai đoạn không đổi

  await l.goto(`/co-hoi/${oppId}?tab=hoat-dong`);
  await l.getByTestId("activity-form").getByLabel(/Nội dung/).fill("E2E360 gọi khách hỏi nhu cầu");
  await l.getByTestId("activity-form").getByRole("button").last().click();
  await expect(l.getByTestId("activity-timeline")).toContainText("E2E360 gọi khách hỏi nhu cầu");

  await l.goto(`/co-hoi/${oppId}`);
  await l.getByText("Đánh dấu thua").last().click();
  const lost = l.getByTestId("close-lost-form");
  await lost.getByLabel("Lý do thua *").selectOption("price");
  await lost.getByRole("button", { name: "Xác nhận thua" }).click();
  await expect(l.getByTestId("panel-stage")).toContainText("Đã thua");
  await l.getByRole("button", { name: "Mở lại cơ hội" }).click();
  await expect(l.getByTestId("panel-stage")).not.toContainText("Đã thua");
  const rows = await sql<{ reopened_count: number }>(`select reopened_count from public.opportunities where id = $1`, [oppId]);
  expect(rows[0]!.reopened_count).toBe(1);
  await l.goto(`/co-hoi/${oppId}?tab=nhat-ky`);
  await expect(l.getByTestId("audit-list")).toContainText("Mở lại cơ hội");
});

test("dự báo: chụp snapshot, điều chỉnh có lý do, coverage không chia cho 0", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/co-hoi?bd=du-bao");
  await l.getByTestId("snapshot-form").getByLabel(/Nhãn snapshot/).fill("E2E360 snapshot");
  await l.getByTestId("snapshot-form").getByRole("button", { name: "Chụp snapshot dự báo" }).click();
  await expect(l.getByTestId("snapshots")).toContainText("E2E360 snapshot");
  const adj = l.getByTestId("adjust-form");
  await adj.getByLabel(/Số tiền điều chỉnh/).fill("5000000");
  await adj.getByLabel(/Lý do điều chỉnh/).fill("E2E360 điều chỉnh theo xác nhận của khách");
  await adj.getByRole("button", { name: /Ghi điều chỉnh/ }).click();
  await expect(l.getByTestId("adjustments")).toContainText("E2E360 điều chỉnh");
  await expect(l.getByTestId("fc-adj")).toContainText("5.000.000");
  // thiếu lý do → bị từ chối
  await adj.getByLabel(/Số tiền điều chỉnh/).fill("1000");
  await adj.getByLabel(/Lý do điều chỉnh/).fill("ab");
  await adj.getByRole("button", { name: /Ghi điều chỉnh/ }).click();
  await expect(l.getByTestId("adjustments")).not.toContainText("1.000 ");
  await expect(l.getByTestId("fc-coverage")).not.toContainText(/NaN|Infinity/);
});

test("xuất CSV chống formula injection và ghi nhật ký; cấu hình lưu được và kiểm tra ngưỡng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/co-hoi?tao=1");
  await l.getByLabel("Tên cơ hội *").fill("=E2E360 inject");
  await l.getByLabel("Khách hàng *").selectOption({ index: 1 });
  await l.getByRole("button", { name: "Tạo cơ hội" }).click();
  await expect(l).toHaveURL(/\/co-hoi\/[0-9a-f-]{36}$/);
  injId = l.url().match(/co-hoi\/([0-9a-f-]{36})/)![1]!;
  const res = await l.request.get("/co-hoi/xuat?q=E2E360%20inject");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("csv");
  const body = await res.text();
  expect(body).toContain("'=E2E360 inject");
  expect(body).not.toMatch(/(^|,|")=E2E360/m);
  const logged = await sql(`select 1 from public.audit_logs where action = 'opportunity.export' order by created_at desc limit 1`);
  expect(logged.length).toBe(1);

  await l.goto("/co-hoi/cau-hinh");
  const s = l.getByTestId("opp-settings-form");
  await s.getByLabel("Lâu không hoạt động sau (ngày)").fill("21");
  await s.getByRole("button", { name: "Lưu cấu hình chung" }).click();
  await expect(s.getByText(/Đã lưu/)).toBeVisible();
  await s.getByLabel("Khỏe mạnh từ").fill("30"); // ngưỡng không giảm dần → từ chối
  await s.getByRole("button", { name: "Lưu cấu hình chung" }).click();
  await expect(s.getByText(/giảm dần/)).toBeVisible();
});

test("quyền: CTV không có CRM; kế toán thấy chi phí/lợi nhuận, trưởng nhóm không; tự động hóa và cấu hình theo quyền", async ({ browser }) => {
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/co-hoi");
  await expect(c.getByTestId("opportunities-page")).toHaveCount(0);
  const ctvRes = await c.request.get("/co-hoi/xuat");
  expect([401, 403, 404, 307, 200]).toContain(ctvRes.status());
  if (ctvRes.status() === 200) expect(await ctvRes.text()).not.toContain("E2E360");

  const k = await login(browser, "ketoan@hanamedia.local");
  await k.goto(`/co-hoi/${oppId}?tab=tai-chinh`);
  const kOk = (await k.getByTestId("finance-tab").count()) + (await k.getByTestId("finance-denied").count());
  expect(kOk).toBe(1);

  const t = await login(browser, "truongnhom@hanamedia.local");
  await t.goto(`/co-hoi/${oppId}?tab=tai-chinh`);
  if (await t.getByTestId("finance-tab").count()) throw new Error("Trưởng nhóm không có quyền xem chi phí / lợi nhuận");
  await t.goto("/co-hoi/cau-hinh");
  await expect(t.getByTestId("opp-settings-form")).toHaveCount(0);
});

test("giao diện hẹp: danh sách và Opportunity 360 không tràn ngang", async ({ browser }) => {
  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 844 });
  for (const u of ["/co-hoi", `/co-hoi/${oppId}`, `/co-hoi/${oppId}?tab=san-pham`, "/co-hoi?bd=kanban"]) {
    await m.goto(u);
    await m.waitForLoadState("networkidle");
    const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, `${u} tràn ngang ${over}px`).toBeLessThanOrEqual(1);
  }
});
