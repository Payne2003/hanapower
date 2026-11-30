// Đơn hàng → Order Management 360: phân bổ từ hợp đồng (không vượt cam kết), xác nhận, phân công, kế hoạch WBS, sản xuất & video, QC, bàn giao, nghiệm thu (sổ chung với hợp đồng),
// nguồn lực + tải công việc, các kiểu xem, KPI / xuất, phân quyền, giao diện hẹp.
import { expect, test } from "@playwright/test";
import { activeContract, ahead, cleanup, digits, login, sql } from "./fixtures";

const PFX = "E2EO360";
test.describe.configure({ mode: "serial" });
let ct = "";
let ord = "";

test.afterAll(async () => { if (!process.env.E2E_KEEP) await cleanup(PFX); });

test("dữ liệu nền: hợp đồng đang hiệu lực", async () => {
  ct = await activeContract(PFX);
  expect(ct).toMatch(/^[0-9a-f-]{36}$/);
});

test("tạo đơn từ hợp đồng: phân bổ theo dòng, không vượt cam kết", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${ct}?tab=don-hang`);
  const box = l.getByTestId("order-create-box");
  await expect(box).toBeVisible();
  const f = l.getByTestId("create-order-form");
  await f.getByLabel(/Số lượng — 1\./).fill("5"); // Video chỉ có 3
  await f.getByLabel("Hạn giao *").fill(ahead(30));
  await f.getByRole("button", { name: "Tạo đơn hàng" }).click();
  await expect(l.getByText(/vượt số lượng cam kết/).first()).toBeVisible();
  await expect(f.getByLabel(/Số lượng — 1\./)).toHaveValue("3"); // biểu mẫu đặt lại
  await f.getByLabel(/Số lượng — 1\./).fill("2");
  await f.getByLabel(/Số lượng — 2\./).fill("");
  await f.getByLabel("Hạn giao *").fill(ahead(30));
  await f.getByRole("button", { name: "Tạo đơn hàng" }).click();
  await expect(l).toHaveURL(/\/don-hang\/[0-9a-f-]{36}$/);
  ord = l.url().match(/don-hang\/([0-9a-f-]{36})/)![1]!;
  await expect(l.getByTestId("panel-status")).toContainText("Chờ xác nhận");
  await expect(l.getByTestId("panel-total")).toContainText("11.000.000"); // 2 × 5.000.000 + thuế 10%
  expect((await sql(`select count(*)::int n from public.orders where contract_id = $1`, [ct]))[0]!.n).toBe(1);
  await l.goto(`/hop-dong/${ct}?tab=don-hang`);
  await expect(l.getByTestId("create-order-form").getByLabel(/Số lượng — 1\./)).toHaveValue("1"); // còn 1 video
});

test("xác nhận → phân công → kế hoạch WBS", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/don-hang/${ord}`);
  await expect(l.getByTestId("checks-confirm")).toContainText("Đủ điều kiện");
  await l.getByTestId("act-confirm").click();
  await expect(l.getByTestId("panel-status")).toContainText("Đã xác nhận");
  await l.getByTestId("tab-dong").click();
  await l.getByTestId("assign-form").getByLabel("Người phụ trách").selectOption({ index: 1 });
  await l.getByTestId("assign-form").getByRole("button", { name: "Phân công" }).click();
  await expect(l.getByTestId("item-row")).not.toContainText("Chưa phân công");
  await l.getByTestId("act-wbs").click();
  await expect(l.getByText(/Đã lập kế hoạch mặc định/).first()).toBeVisible();
  await l.goto(`/don-hang/${ord}?tab=ke-hoach`);
  await expect(l.getByTestId("wbs-row")).toHaveCount(5);
  await expect(l.getByTestId("panel-status")).toContainText("Chờ sản xuất"); // có kế hoạch + người phụ trách → sẵn sàng
  await l.goto(`/don-hang/${ord}?tab=qc`);
  await expect(l.getByTestId("qc-row")).toHaveCount(4);
});

test("sản xuất: chặn khi chưa xong việc; video từ dòng; QC; gửi khách duyệt", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/don-hang/${ord}?tab=san-xuat`);
  await l.getByTestId("item-in_production").click();
  await expect(l.getByTestId("panel-status")).toContainText("Đang sản xuất");
  await l.getByTestId("item-qc").click();
  await expect(l.getByText(/chưa hoàn thành/).first()).toBeVisible(); // còn đầu việc
  await l.getByTestId("act-create-video").click();
  await expect(l.getByTestId("video-box")).toContainText("Gỡ liên kết");
  expect((await sql(`select count(*)::int n from public.order_items where order_id = $1 and video_id is not null`, [ord]))[0]!.n).toBe(1);
  await l.goto(`/don-hang/${ord}?tab=ke-hoach`);
  for (let i = 4; i >= 0; i--) {
    await l.getByTestId("wbs-done").first().click();
    await expect(l.getByTestId("wbs-done")).toHaveCount(i);
  }
  await expect(l.getByTestId("panel-progress")).toContainText("100%");
  await l.goto(`/don-hang/${ord}?tab=san-xuat`);
  await l.getByTestId("item-qc").click();
  await expect(l.getByTestId("panel-status")).toContainText("Kiểm tra chất lượng");
  await l.getByTestId("item-review").click();
  await expect(l.getByText(/chưa đạt/).first()).toBeVisible(); // QC chưa đạt → không gửi khách duyệt
  await l.goto(`/don-hang/${ord}?tab=qc`);
  for (let i = 3; i >= 0; i--) {
    await l.getByTestId("qc-pass").first().click();
    await expect(l.getByTestId("qc-pass")).toHaveCount(i);
  }
  await l.goto(`/don-hang/${ord}?tab=san-xuat`);
  await l.getByTestId("item-review").click();
  await expect(l.getByTestId("panel-status")).toContainText("Chờ khách duyệt");
});

test("chỉnh sửa theo yêu cầu khách: ghi nhận → xử lý → QC lại; vượt cam kết thì đánh dấu phát sinh", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/don-hang/${ord}?tab=chinh-sua`);
  await expect(l.getByTestId("revision-limit")).toContainText("1 lần");
  const f = l.getByTestId("revision-form");
  await f.getByLabel("Người yêu cầu (phía khách) *").fill("Bà Lan");
  await f.getByLabel("Nội dung chỉnh sửa *").fill("Đổi nhạc nền đoạn mở đầu");
  await f.getByRole("button", { name: "Ghi nhận yêu cầu chỉnh sửa" }).click();
  await expect(l.getByTestId("revision-item")).toHaveCount(1);
  await expect(l.getByTestId("panel-status")).toContainText("Chỉnh sửa");
  const rs = l.getByTestId("resolve-form");
  await rs.getByRole("button", { name: "Cập nhật" }).click();
  await expect(l.getByText(/kết quả xử lý/i).first()).toBeVisible(); // cần ghi kết quả
  await l.waitForTimeout(800); // chờ biểu mẫu được đặt lại sau lần gửi lỗi
  await rs.getByLabel(/Kết quả xử lý/).fill("Đã thay nhạc");
  await rs.getByRole("button", { name: "Cập nhật" }).click();
  await expect(l.getByTestId("revision-item").first()).toHaveAttribute("data-status", "done");
  await l.goto(`/don-hang/${ord}?tab=qc`); // xử lý xong phải QC lại
  await expect(l.getByTestId("qc-row").first()).toHaveAttribute("data-result", "pending");
  for (let i = 3; i >= 0; i--) { await l.getByTestId("qc-pass").first().click(); await expect(l.getByTestId("qc-pass")).toHaveCount(i); }
  await l.goto(`/don-hang/${ord}?tab=san-xuat`);
  await l.getByTestId("item-review").click();
  await expect(l.getByTestId("panel-status")).toContainText("Chờ khách duyệt");
  await l.goto(`/don-hang/${ord}?tab=chinh-sua`);
  await l.getByTestId("revision-form").getByLabel("Người yêu cầu (phía khách) *").fill("Bà Lan");
  await l.getByTestId("revision-form").getByLabel("Nội dung chỉnh sửa *").fill("Đổi phụ đề");
  await l.getByTestId("revision-form").getByRole("button", { name: "Ghi nhận yêu cầu chỉnh sửa" }).click();
  await expect(l.getByTestId("badge-chargeable")).toBeVisible(); // lần 2 > cam kết 1
  await l.getByTestId("resolve-form").getByLabel("Kết quả", { exact: true }).selectOption("rejected");
  await l.getByTestId("resolve-form").getByLabel(/Kết quả xử lý/).fill("Ngoài phạm vi — cần phụ lục");
  await l.getByTestId("resolve-form").getByRole("button", { name: "Cập nhật" }).click();
  await expect(l.getByTestId("panel-status")).toContainText("Chờ khách duyệt"); // bị từ chối → quay lại chờ khách duyệt
});

test("bàn giao → nghiệm thu: ghi vào sổ chung của hợp đồng, không vượt, không cộng trùng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/don-hang/${ord}?tab=ban-giao`);
  const d = l.getByTestId("delivery-form");
  await d.getByLabel(/Số lượng \(tối đa 2\)/).fill("3");
  await d.getByLabel("Liên kết bàn giao").fill("https://example.com/giao");
  await d.getByRole("button", { name: "Ghi nhận bàn giao" }).click();
  await expect(l.getByText(/vượt số lượng/).first()).toBeVisible();
  await l.waitForTimeout(800); // chờ biểu mẫu được đặt lại sau lần gửi lỗi
  await d.getByLabel(/Số lượng \(tối đa 2\)/).fill("2");
  await d.getByLabel("Liên kết bàn giao").fill("https://example.com/giao");
  await d.getByRole("button", { name: "Ghi nhận bàn giao" }).click();
  await expect(l.getByTestId("delivery-row")).toHaveCount(1);
  await expect(l.getByTestId("panel-status")).toContainText("Bàn giao hoàn tất");
  await l.goto(`/don-hang/${ord}?tab=nghiem-thu`);
  const a = l.getByTestId("accept-form");
  await a.getByLabel(/Số lượng \(tối đa 2\)/).fill("2");
  await a.getByRole("button", { name: "Ghi nhận nghiệm thu" }).click(); // thiếu người xác nhận → trình duyệt chặn (required), không gửi
  await expect(a.getByLabel("Người xác nhận phía khách *")).toHaveValue("");
  await a.getByLabel(/Số lượng \(tối đa 2\)/).fill("2");
  await a.getByLabel("Người xác nhận phía khách *").fill("Bà Lan");
  await a.getByRole("button", { name: "Ghi nhận nghiệm thu" }).click();
  await expect(l.getByTestId("acceptance-row")).toHaveCount(1);
  await expect(l.getByTestId("panel-status")).toContainText("Đã nghiệm thu");
  const orderAcc = digits(await l.getByTestId("acc-total").innerText());
  expect(orderAcc).toBe(11000000);
  expect((await sql(`select count(*)::int n from public.contract_acceptances where contract_id = $1`, [ct]))[0]!.n).toBe(1); // một sổ, ghi một lần
  await l.goto(`/hop-dong/${ct}?tab=nghiem-thu`);
  expect(digits(await l.getByTestId("acc-total").innerText())).toBe(orderAcc); // hợp đồng thấy cùng số
  await l.goto(`/don-hang/${ord}`);
  await expect(l.getByTestId("checks-complete")).toContainText("Đủ điều kiện");
  await l.getByTestId("act-complete").click();
  await expect(l.getByTestId("panel-status")).toContainText("Hoàn thành");
});

test("nguồn lực + tải công việc, bảng sản xuất, trung tâm bàn giao", async ({ browser }) => {
  // đơn thứ hai (còn lại của hợp đồng) để có việc đang chạy
  const id2 = await sql<{ id: string }>(`select id from public.orders where contract_id = $1`, [ct]);
  expect(id2.length).toBe(1);
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${ct}?tab=don-hang`);
  await l.getByTestId("create-order-form").getByLabel("Hạn giao *").fill(ahead(40));
  await l.getByTestId("create-order-form").getByRole("button", { name: "Tạo đơn hàng" }).click();
  await expect(l).toHaveURL(/\/don-hang\/[0-9a-f-]{36}$/);
  const o2 = l.url().match(/don-hang\/([0-9a-f-]{36})/)![1]!;
  await l.getByTestId("act-confirm").click();
  await expect(l.getByTestId("panel-status")).toContainText("Đã xác nhận");
  await l.goto(`/don-hang/${o2}?tab=nguon-luc`);
  const r = l.getByTestId("resource-form");
  await r.getByLabel("Nhân sự *").selectOption({ index: 1 });
  await r.getByLabel("Giờ kế hoạch *").fill("300"); // vượt năng lực → quá tải
  await r.getByLabel("Từ ngày *").fill(ahead(1));
  await r.getByLabel("Đến ngày *").fill(ahead(10));
  await r.getByRole("button", { name: "Phân bổ nguồn lực" }).click();
  await expect(l.getByTestId("resource-row")).toHaveCount(1);
  await l.goto("/don-hang/tai-cong-viec");
  await expect(l.getByTestId("workload-row").first()).toHaveAttribute("data-over", "1");
  await expect(l.getByTestId("load-pct").first()).toContainText("quá tải");
  await l.goto("/don-hang/san-xuat");
  await expect(l.getByTestId("production-board")).toBeVisible();
  await l.goto("/don-hang/ban-giao");
  await expect(l.getByTestId("delivery-center")).toBeVisible();
});

test("danh sách: KPI Metric Registry, các kiểu xem, lọc / tìm, xuất CSV có ghi nhật ký", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/don-hang");
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  expect(await l.getByTestId("kpi-tip-total").innerText()).toMatch(/Công thức/);
  const total = digits(await l.getByTestId("kpi-total").innerText());
  const listTotal = digits((await l.getByTestId("list-total").innerText()).split("đơn hàng")[0]!);
  expect(listTotal).toBe(total);
  await expect(l.getByTestId("qv-count-all")).toHaveText(String(total));
  await l.goto("/don-hang?q=E2EO360");
  await expect(l.getByTestId("order-table")).toContainText("DH");
  await l.goto("/don-hang?xem=bang");
  await expect(l.getByTestId("order-board")).toBeVisible();
  expect(await l.getByTestId("board-card").count()).toBeGreaterThan(0);
  await l.goto("/don-hang?xem=lich");
  await expect(l.getByTestId("order-calendar")).toBeVisible();
  await l.goto("/don-hang?xem=dong-thoi-gian");
  await expect(l.getByTestId("order-timeline")).toBeVisible();
  await l.goto("/don-hang?q=khong+co+don+nay");
  await expect(l.getByText("Không có đơn hàng phù hợp")).toBeVisible();
  const csv = await l.request.get("/don-hang/xuat");
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("Mã đơn hàng");
  expect((await sql(`select 1 from public.audit_logs where action = 'order.export' limit 1`)).length).toBe(1);
  await l.goto(`/don-hang/${ord}?tab=lich-su`);
  await expect(l.getByTestId("history-list")).toContainText("Nghiệm thu");
});

test("phân quyền & giao diện hẹp", async ({ browser }) => {
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/don-hang");
  await expect(c.getByText("Bạn chưa có quyền xem mục này")).toBeVisible();
  expect((await c.request.get("/don-hang/xuat")).status()).toBe(403);
  const t = await login(browser, "truongnhom@hanamedia.local");
  await t.goto(`/don-hang/${ord}`);
  await expect(t.getByTestId("tab-chi-phi")).toHaveCount(0);
  const csv = await (await t.request.get("/don-hang/xuat?cot=code,planned_profit,total")).text();
  expect(csv).not.toContain("Lợi nhuận dự kiến");
  const k = await login(browser, "leader@hanamedia.local");
  await k.goto(`/don-hang/${ord}?tab=chi-phi`);
  await expect(k.getByTestId("cost-tiles")).toBeVisible();
  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 800 });
  await m.goto(`/don-hang/${ord}`);
  await expect(m.getByTestId("order360")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
