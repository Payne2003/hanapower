// Báo cáo bán hàng → Sales Intelligence Center: KPI điều hành có so sánh kỳ + chú giải Metric Registry, tách doanh số ký / nghiệm thu / thực thu, phễu cohort + kịch bản dự báo,
// khách hàng / nhân viên / sản phẩm / sản xuất, công nợ + dòng tiền (tách có căn cứ / theo lịch / giả định), trình tạo báo cáo có kiểm soát + xuất, phân quyền, giao diện hẹp.
import { expect, test } from "@playwright/test";
import { activeContract, asUser, cleanup, digits, login, sql } from "./fixtures";
import { U } from "../db/helpers";

const PFX = "E2EBI360";
test.describe.configure({ mode: "serial" });
let ct = "";
let acct = "";

test.afterAll(async () => {
  if (process.env.E2E_KEEP) return;
  await sql(`delete from public.incomes where description = '${PFX}'`);
  await sql(`delete from public.projects where contract_id in (select id from public.contracts where opportunity_id in (select id from public.opportunities where name like '${PFX}%'))`);
  await cleanup(PFX);
});

test("dữ liệu nền: hợp đồng hiệu lực, nghiệm thu một phần, thu tiền, mốc đã nghiệm thu chưa thu", async () => {
  ct = await activeContract(PFX);
  const proj = await asUser(U.leader, async (q) => {
    await q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "full", subject: "Nghiệm thu đợt 1", value: 3000000, confirmed_by_name: "Bà Lan" })]);
    const proj = (await q("select create_project_from_contract($1, $2) id", [ct, U.leader]))[0]!.id as string;
    return proj;
  });
  await sql(`update public.project_milestones set acceptance = 'accepted', accepted_at = now() - interval '20 days', due_date = current_date - 10 where project_id = $1`, [proj]);
  acct = (await sql<{ name: string }>(`select a.name from public.opportunities o join public.accounts a on a.id = o.account_id where o.name like '${PFX}%' limit 1`))[0]!.name;
  await sql(`insert into public.incomes (org_id, occurred_on, amount, status, description) select id, current_date, 2500000, 'confirmed', '${PFX}' from public.organizations limit 1`);
});

test("tổng quan: KPI có chú giải, so sánh kỳ, ba dòng tiền tách bạch; đổi kỳ / so sánh cùng kỳ năm trước / kỳ tùy chọn", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-cao-ban-hang");
  await expect(l.getByTestId("bi-kpis")).toBeVisible();
  expect(await l.getByTestId("bi-tip-bookings").innerText()).toMatch(/Công thức/);
  expect(await l.getByTestId("bi-tip-cash").innerText()).toMatch(/sales\.view_finance/);
  const T = async (k: string) => (await l.getByTestId(`bi-kpi-${k}`).innerText()).trim(); // thẻ KPI hiển thị rút gọn (tr / tỷ) nên so sánh chuỗi, số chính xác kiểm ở DB test
  const [book, acc, cash] = [await T("bookings"), await T("accepted"), await T("cash")];
  for (const v of [book, acc, cash]) expect(v).not.toMatch(/^0( ₫)?$/);
  expect(new Set([book, acc, cash]).size).toBe(3); // ba chỉ số khác nhau
  await expect(l.getByTestId("bi-delta-bookings")).toContainText("kỳ so sánh");
  await expect(l.getByTestId("period-label")).toContainText("Tháng này");
  await expect(l.getByTestId("bi-ai-note")).toContainText("chưa được bật"); // không có dịch vụ AI → không bịa nhận định
  await l.getByTestId("period-last_month").click();
  await expect(l.getByTestId("period-label")).toContainText("Tháng trước");
  expect(await T("bookings")).not.toBe(book); // tháng trước không có hợp đồng nền
  await l.getByTestId("compare-yoy").click();
  await expect(l).toHaveURL(/sosanh=yoy/);
  await l.goto("/bao-cao-ban-hang?ky=custom&tu=2026-01-01&den=2026-06-30&sosanh=prev");
  await expect(l.getByTestId("period-label")).toContainText("Tùy chọn");
  await l.goto("/bao-cao-ban-hang?ky=custom&tu=2026-06-30&den=2026-01-01");
  await expect(l.getByText("Không tải được dữ liệu")).toBeVisible(); // khoảng ngày sai bị từ chối ở CSDL
});

test("doanh số · nghiệm thu · thực thu; phễu cohort và kịch bản dự báo", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-cao-ban-hang?tab=doanh-so");
  await expect(l.getByTestId("bi-def-note")).toContainText("không");
  await expect(l.getByTestId("bi-revenue-table").locator("tbody tr")).toHaveCount(12);
  await l.goto("/bao-cao-ban-hang?tab=pipeline&ky=year");
  await expect(l.getByTestId("bi-funnel")).toBeVisible();
  await expect(l.getByTestId("bi-winloss")).toBeVisible();
  await expect(l.getByTestId("bi-forecast")).toContainText("Thận trọng");
  for (const k of ["conservative", "base", "optimistic"]) await expect(l.getByTestId(`scn-${k}`)).toBeVisible();
  const cons = digits(await l.getByTestId("scn-conservative").innerText()), base = digits(await l.getByTestId("scn-base").innerText()), opt = digits(await l.getByTestId("scn-optimistic").innerText());
  expect(cons).toBeLessThanOrEqual(opt);
  expect(base).toBeLessThanOrEqual(opt);
});

test("khách hàng · nhân viên · sản phẩm · sản xuất", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-cao-ban-hang?tab=khach-hang");
  await expect(l.getByTestId("bi-top-customers")).toContainText(acct);
  await expect(l.getByTestId("bi-cust-tiles")).toContainText("Top 5 chiếm");
  await l.goto("/bao-cao-ban-hang?tab=nhan-vien");
  await expect(l.getByTestId("people-row").first()).toBeVisible();
  await l.goto("/bao-cao-ban-hang?tab=san-pham");
  await expect(l.getByTestId("bi-products")).toContainText("E2EBI360 Video 5 phút");
  await expect(l.getByTestId("bi-products")).toContainText("%"); // leader có quyền giá vốn → biên lợi nhuận
  await l.goto("/bao-cao-ban-hang?tab=san-xuat");
  await expect(l.getByTestId("bi-prod-tiles")).toContainText("Đang thực hiện");
});

test("công nợ và dòng tiền: tuổi nợ, ba loại dòng tiền tách riêng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-cao-ban-hang?tab=cong-no");
  expect(digits(await l.getByTestId("ar-total").innerText())).toBeGreaterThan(0);
  expect(digits(await l.getByTestId("ar-d1_30").innerText())).toBeGreaterThan(0); // mốc đã nghiệm thu, quá hạn 10 ngày
  await expect(l.getByTestId("bi-ar-customers")).toContainText(acct);
  await l.goto("/bao-cao-ban-hang?tab=dong-tien");
  await expect(l.getByTestId("cf-defs")).toContainText("Giả định");
  expect(digits(await l.getByTestId("cf-total-evidenced").innerText())).toBeGreaterThan(0);
  await expect(l.getByTestId("cf-total-scheduled")).toBeVisible();
  await expect(l.getByTestId("cf-total-assumed")).toBeVisible();
  await expect(l.getByTestId("cf-past")).toContainText("Tuần từ");
});

test("trình tạo báo cáo: chọn nguồn / chiều / chỉ số trong danh sách trắng, chạy, xuất CSV / Excel có ghi nhật ký; SQL tùy ý không có đường vào", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/bao-cao-ban-hang?tab=tao-bao-cao");
  await expect(l.getByTestId("builder-sources")).toContainText("Hợp đồng");
  await l.getByTestId("src-contracts").click();
  const f = l.getByTestId("builder-form");
  await f.getByRole("checkbox", { name: "Trạng thái", exact: true }).check();
  await f.getByRole("checkbox", { name: "Giá trị hiện hành" }).check();
  await f.getByRole("checkbox", { name: "Số lượng bản ghi" }).check();
  await f.getByTestId("builder-run").click();
  await expect(l.getByTestId("builder-table")).toBeVisible();
  const rows = await l.getByTestId("builder-row").count();
  expect(rows).toBeGreaterThan(0);
  await expect(l.getByTestId("builder-table")).toContainText("active"); // chiều trạng thái hiển thị giá trị gốc của CSDL
  const csvHref = await l.getByTestId("builder-csv").getAttribute("href");
  const csv = await l.request.get(csvHref!);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("csv");
  const text = await csv.text();
  expect(text).toContain("Số lượng bản ghi");
  const xlsx = await l.request.get(`${csvHref}&dinhdang=xlsx`);
  expect(xlsx.status()).toBe(200);
  expect((await sql(`select count(*)::int n from public.audit_logs where action = 'report.export'`))[0]!.n).toBeGreaterThanOrEqual(2);
  expect((await sql(`select count(*)::int n from public.audit_logs where action = 'report.run'`))[0]!.n).toBeGreaterThan(0);
  // thao túng URL: chiều / chỉ số / bộ lọc ngoài danh sách trắng bị từ chối hoặc bỏ qua, không gây lỗi hệ thống
  await l.goto("/bao-cao-ban-hang?tab=tao-bao-cao&nguon=contracts&chieu=status;drop table x&chiso=count:count");
  await expect(l.getByTestId("builder-table")).toBeVisible();
  const bad = await l.request.get("/bao-cao-ban-hang/xuat?nguon=contracts&chieu=status&chiso=current_value:sum);drop");
  expect(bad.status()).toBe(400);
  const inj = await l.request.get("/bao-cao-ban-hang/xuat?nguon=contracts&chieu=status&chiso=count:count&loc_status=x%27%20or%20%271%27%3D%271");
  expect(inj.status()).toBe(200);
  expect((await inj.text()).split(/\r?\n/).filter(Boolean).length).toBe(1); // chỉ có dòng tiêu đề: giá trị lọc chỉ là một chuỗi so khớp
});

test("phân quyền: trưởng nhóm không thấy tài chính / trình tạo; kế toán thấy tài chính; CTV bị chặn; giao diện hẹp", async ({ browser }) => {
  const t = await login(browser, "truongnhom@hanamedia.local");
  await t.goto("/bao-cao-ban-hang");
  await expect(t.getByTestId("bi-kpis")).toBeVisible();
  await expect(t.getByTestId("bi-card-cash")).toHaveCount(0);
  await expect(t.getByTestId("bi-card-receivable")).toHaveCount(0);
  await expect(t.getByTestId("bi-tab-cong-no")).toHaveCount(0);
  await expect(t.getByTestId("bi-tab-dong-tien")).toHaveCount(0);
  await expect(t.getByTestId("bi-tab-tao-bao-cao")).toHaveCount(0);
  await t.goto("/bao-cao-ban-hang?tab=cong-no");
  await expect(t.getByTestId("bi-kpis")).toBeVisible(); // tab bị ẩn → quay về tổng quan
  expect((await t.request.get("/bao-cao-ban-hang/xuat?nguon=contracts&chieu=status&chiso=count:count")).status()).toBe(403);
  const k = await login(browser, "ketoan@hanamedia.local");
  await k.goto("/bao-cao-ban-hang?tab=cong-no");
  await expect(k.getByTestId("bi-ar-buckets")).toBeVisible();
  await expect(k.getByTestId("bi-tab-tao-bao-cao")).toHaveCount(0);
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/bao-cao-ban-hang");
  await expect(c.getByText("Bạn chưa có quyền xem mục này")).toBeVisible();
  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 800 });
  await m.goto("/bao-cao-ban-hang");
  await expect(m.getByTestId("bi-kpis")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
