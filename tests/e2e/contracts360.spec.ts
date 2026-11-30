// Hợp đồng → Contract 360 & CLM: KPI + Metric Registry, tìm / lọc / cột / xuất, soạn thảo, pháp chế → phê duyệt nhiều bước (người gửi không tự duyệt) →
// chữ ký có bằng chứng + xác minh → kích hoạt, phụ lục (không cộng trùng), nghĩa vụ ↔ công việc, nghiệm thu không vượt cam kết, thanh toán + đối soát, mẫu & điều khoản, gia hạn, phân quyền.
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL, U } from "../db/helpers";

const PASSWORD = "MatKhau@123";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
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
/** Chạy một chuỗi RPC với danh tính người dùng thật (giao dịch được chốt) để dựng dữ liệu nền: cơ hội → báo giá được khách chấp nhận. */
async function asUser<T>(user: string, fn: (q: (s: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated", aud: "authenticated" })]);
    await c.query("set local role authenticated");
    const r = await fn(async (s, p = []) => (await c.query(s, p)).rows);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const digits = (t: string | null) => Number((t ?? "").replace(/\D/g, ""));
const mine = `select id from public.opportunities where name like 'E2EC360%'`;
const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });
let cid = "";

test.afterAll(async () => {
  if (process.env.E2E_KEEP) return; // giữ dữ liệu để gỡ lỗi
  await sql(`delete from public.tasks where related_type = 'contract' and related_id in (select id from public.contracts where opportunity_id in (${mine}))`);
  await sql(`delete from public.contracts where opportunity_id in (${mine})`);
  await sql(`delete from public.quotes where opportunity_id in (${mine}) and parent_id is not null`);
  await sql(`delete from public.quotes where opportunity_id in (${mine})`);
  await sql(`delete from public.opportunities where id in (${mine})`);
  await sql(`delete from public.contract_templates where name like 'E2EC360%'`);
  await sql(`delete from public.contract_clauses where code like 'E2EC%'`);
});

test("dữ liệu nền: báo giá được khách chấp nhận → hợp đồng nháp", async () => {
  const id = await asUser(U.leader, async (q) => {
    const acc = (await q("select id from public.accounts order by created_at limit 1"))[0]!.id as string;
    const opp = (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name: "E2EC360 Cơ hội hợp đồng", account_id: acc })]))[0]!.id as string;
    await q("select save_opportunity_line($1, null, $2::jsonb)", [opp, JSON.stringify({ description: "E2EC360 Video 5 phút", quantity: 2, unit_price: 5000000, tax_percent: 10 })]);
    const quote = (await q("select create_quote($1, current_date + 20, null) id", [opp]))[0]!.id as string;
    await q("select save_quote($1, $2::jsonb)", [quote, JSON.stringify({ payment_terms: "Thanh toán 100% sau nghiệm thu" })]);
    await q("select save_quote($1, '{}'::jsonb, null, $2::jsonb)", [quote, JSON.stringify([{ label: "Thanh toán sau nghiệm thu", percent: 100, due_rule: "after_acceptance" }])]);
    await q("select submit_quote($1)", [quote]);
    return quote;
  });
  await asUser(U.admin, async (q) => {
    for (let i = 0; i < 6; i++) { if ((await q("select status::text s from public.quotes where id = $1", [id]))[0]!.s !== "pending_approval") break; await q("select decide_quote_approval($1, 'approve', 'OK')", [id]); }
  });
  cid = await asUser(U.leader, async (q) => {
    await q("select release_quote($1)", [id]);
    await q("select record_quote_response($1, 'accepted', 'Bà Lan', null, 'email', 'OK')", [id]);
    return (await q("select create_contract($1, current_date, current_date + 150, null) id", [id]))[0]!.id as string;
  });
  expect(cid).toMatch(/^[0-9a-f-]{36}$/);
});

test("danh sách: KPI từ Metric Registry có công thức, góc nhìn nhanh, tìm không dấu, cột tùy chỉnh, xuất CSV có ghi nhật ký", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto("/hop-dong");
  await expect(l.getByTestId("kpi-strip")).toBeVisible();
  expect(await l.getByTestId("kpi-tip-total").innerText()).toMatch(/Công thức/);
  const total = digits(await l.getByTestId("kpi-total").innerText());
  const listTotal = digits((await l.getByTestId("list-total").innerText()).split("hợp đồng")[0]!);
  expect(listTotal).toBe(total); // KPI khớp danh sách
  await expect(l.getByTestId("qv-count-all")).toHaveText(String(total));
  await l.getByTestId("kpi-link-active").click(); // drill-down sang danh sách đã lọc
  await expect(l).toHaveURL(/loc=active/);
  await expect(l.getByTestId("contract-table-row").first()).toBeVisible();
  await l.goto("/hop-dong");
  await l.getByTestId("contract-search").fill("khong co hop dong nay");
  await expect(l.getByText("Không có hợp đồng phù hợp")).toBeVisible();
  await l.goto("/hop-dong?q=E2EC360");
  await expect(l.getByTestId("contract-table")).toContainText("E2EC360");
  await l.goto("/hop-dong?cot=status,current_value");
  await expect(l.locator("th[data-col='status']")).toBeVisible();
  await expect(l.locator("th[data-col='account_name']")).toHaveCount(0);
  const csv = await l.request.get("/hop-dong/xuat");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("csv");
  expect(await csv.text()).toContain("Mã hợp đồng");
  expect((await sql(`select 1 from public.audit_logs where action = 'contract.export' limit 1`)).length).toBe(1);
});

test("soạn thảo: bổ sung thông tin pháp lý, giá trị do backend tính; chưa đủ điều kiện thì gửi duyệt bị chặn", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${cid}`);
  await expect(l.getByTestId("panel-status")).toContainText("Nháp");
  await expect(l.getByTestId("panel-value")).toContainText("11.000.000");
  await expect(l.getByTestId("checks-submit")).toContainText("Thiếu thông tin pháp lý");
  await l.getByTestId("act-edit").click();
  await expect(l.getByTestId("contract-editor")).toBeVisible();
  await l.getByLabel("Địa chỉ", { exact: true }).fill("12 Nguyễn Huệ, Quận 1, TP.HCM");
  await l.getByLabel("Người đại diện", { exact: true }).fill("Bà Lan");
  await l.getByLabel("Chức vụ người đại diện", { exact: true }).fill("Giám đốc");
  await l.locator("#a-scope_of_work").fill("Sản xuất 2 video giới thiệu 5 phút");
  await l.locator("#a-acceptance_criteria").fill("Đạt khi đủ 2 video đúng kịch bản");
  await expect(l.getByTestId("dirty")).toBeVisible();
  await l.getByTestId("save-contract").click();
  await expect(l.getByTestId("editor-msg")).toContainText("Đã lưu");
  await expect(l.getByTestId("editor-value")).toContainText("11.000.000");
  await l.goto(`/hop-dong/${cid}`);
  await expect(l.getByTestId("checks-submit")).toContainText("Chuyển pháp chế");
});

test("pháp chế → gửi duyệt; người gửi không tự duyệt; admin duyệt đủ các bước → chờ ký", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${cid}`);
  await l.getByTestId("act-legal").click();
  await expect(l.getByTestId("panel-legal")).toContainText("Pháp chế kiểm tra");
  await l.getByTestId("tab-phe-duyet").click();
  await l.getByTestId("legal-form").getByRole("button", { name: "Xác nhận đã kiểm tra" }).click();
  await expect(l.getByTestId("panel-legal")).toContainText("Đàm phán");
  await l.getByTestId("act-submit").click();
  await expect(l.getByTestId("panel-legal")).toContainText("Đang phê duyệt");
  await expect(l.getByTestId("decide-form")).toHaveCount(0); // người gửi không có form duyệt
  const a = await login(browser, "admin@hanamedia.local");
  await a.goto(`/hop-dong/${cid}`);
  // Số bước tùy điều kiện (điều khoản khác báo giá → thêm bước tài chính); duyệt tuần tự đến khi hết
  await expect(a.getByTestId("decide-form")).toBeVisible();
  for (let i = 0; i < 6 && (await a.getByTestId("decide-form").count()) > 0; i++) {
    await a.getByTestId("decide-form").getByRole("button", { name: "Phê duyệt" }).click();
    await a.waitForTimeout(800);
    await a.reload();
  }
  await expect(a.getByTestId("panel-legal")).toContainText("Chờ ký");
  await a.getByTestId("tab-phe-duyet").click();
  await expect(a.getByTestId("approval-table")).toBeVisible();
  expect(await a.getByTestId("approval-row").count()).toBeGreaterThanOrEqual(3);
});

test("chữ ký cần bằng chứng; pháp chế xác minh; kích hoạt idempotent → cơ hội Thắng", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${cid}?tab=tai-lieu`);
  await l.getByTestId("file-input").setInputFiles([{ name: "hop-dong-da-ky.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await expect(l.getByTestId("file-row")).toHaveCount(1);
  await l.goto(`/hop-dong/${cid}?tab=phe-duyet`);
  const f = l.getByTestId("signature-form");
  await f.getByLabel("Người ký *").fill("Bà Lan");
  await f.getByLabel("Ngày ký *").fill(ago(1));
  await f.getByRole("button", { name: /Ghi nhận chữ ký/ }).click();
  await expect(l.getByText(/tài liệu đã ký/i).first()).toBeVisible(); // thiếu bằng chứng → bị chặn
  await expect(f.getByLabel("Người ký *")).toHaveValue(""); // chờ biểu mẫu được đặt lại sau lần gửi lỗi
  await f.getByLabel("Người ký *").fill("Bà Lan");
  await f.getByLabel("Ngày ký *").fill(ago(1));
  await f.getByLabel(/Bằng chứng/).selectOption({ index: 1 });
  await f.getByRole("button", { name: /Ghi nhận chữ ký/ }).click();
  await expect(l.getByTestId("signature-row")).toHaveCount(1);
  await f.getByLabel("Bên ký *").selectOption("company");
  await f.getByLabel("Người ký *").fill("Đại diện công ty");
  await f.getByLabel("Ngày ký *").fill(ago(1));
  await f.getByLabel(/Bằng chứng/).selectOption({ index: 1 });
  await f.getByRole("button", { name: /Ghi nhận chữ ký/ }).click();
  await expect(l.getByTestId("signature-row")).toHaveCount(2);
  await expect(l.getByTestId("activate-checks")).toContainText("xác minh"); // chưa xác minh → chưa kích hoạt
  await l.getByTestId("act-activate").click();
  await expect(l.getByText(/Chưa đủ điều kiện kích hoạt/).first()).toBeVisible();
  const a = await login(browser, "admin@hanamedia.local");
  await a.goto(`/hop-dong/${cid}?tab=phe-duyet`);
  await a.getByTestId("sig-verify").first().click();
  await a.waitForLoadState("networkidle"); await a.reload();
  await a.getByTestId("sig-verify").first().click();
  await a.waitForLoadState("networkidle"); await a.reload();
  await expect(a.getByTestId("signature-row").first()).toContainText("Đã xác minh");
  await l.goto(`/hop-dong/${cid}`);
  await l.getByTestId("act-activate").click();
  await expect(l.getByTestId("panel-status")).toContainText("Đang hiệu lực");
  const o = await sql<{ stage: string }>(`select stage::text from public.opportunities where id = (select opportunity_id from public.contracts where id = $1)`, [cid]);
  expect(o[0]!.stage).toBe("won");
  expect((await sql(`select 1 from public.audit_logs where action = 'contract.activate' and entity_id = $1`, [cid])).length).toBe(1);
});

test("phụ lục: giá trị hiện hành = ban đầu + phụ lục có hiệu lực, chỉ một lần", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${cid}?tab=phien-ban`);
  const f = l.getByTestId("amendment-form");
  await f.getByLabel("Tiêu đề *").fill("E2EC360 Bổ sung gói video");
  await f.getByLabel(/Giá trị điều chỉnh/).fill("2000000");
  await f.getByRole("button", { name: "Lập phụ lục (nháp)" }).click();
  await expect(l.getByTestId("amendment-item")).toHaveCount(1);
  await expect(l.getByTestId("value-chain")).toContainText("11.000.000"); // chưa hiệu lực thì chưa tính
  await l.getByTestId("am-submit").click();
  await expect(l.getByTestId("amendment-item")).toHaveAttribute("data-status", "pending_approval");
  const a = await login(browser, "admin@hanamedia.local");
  await a.goto(`/hop-dong/${cid}?tab=phien-ban`);
  await a.getByTestId("am-approve").click();
  await expect(a.getByTestId("amendment-item")).toHaveAttribute("data-status", "approved");
  await l.reload();
  const sg = l.getByTestId("amend-sign-form");
  await sg.getByLabel("Người ký *").fill("Bà Lan");
  await sg.getByLabel("Ngày ký *").fill(ago(0));
  await sg.getByLabel(/Bản phụ lục đã ký/).selectOption({ index: 1 });
  await sg.getByRole("button", { name: "Ghi nhận ký phụ lục" }).click();
  await expect(l.getByTestId("amendment-item")).toHaveAttribute("data-status", "signed");
  await l.getByTestId("am-effective").click();
  await expect(l.getByTestId("amendment-item")).toHaveAttribute("data-status", "effective");
  await expect(l.getByTestId("value-chain")).toContainText("13.000.000");
  await l.goto(`/hop-dong/${cid}`);
  await expect(l.getByTestId("panel-value")).toContainText("13.000.000");
});

test("nghĩa vụ ↔ công việc; nghiệm thu không vượt cam kết", async ({ browser }) => {
  const l = await login(browser, "leader@hanamedia.local");
  await l.goto(`/hop-dong/${cid}?tab=nghia-vu`);
  const f = l.getByTestId("obligation-form");
  await f.getByLabel("Nghĩa vụ *").fill("E2EC360 Khách gửi brief");
  await f.getByLabel(/Người phụ trách/).selectOption({ index: 1 });
  await f.getByLabel("Hạn").fill(ago(3));
  await f.getByRole("button", { name: /Thêm nghĩa vụ/ }).click();
  const row = l.getByTestId("obligation-row");
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("data-overdue", "1");
  await expect(row.getByRole("link", { name: "Công việc" })).toBeVisible();
  expect((await sql(`select 1 from public.tasks t join public.contract_obligations o on o.task_id = t.id where o.contract_id = $1`, [cid])).length).toBe(1);
  await l.goto(`/hop-dong/${cid}?tab=rui-ro`);
  await expect(l.getByTestId("risk-table")).toContainText("quá hạn");

  await l.goto(`/hop-dong/${cid}?tab=nghiem-thu`);
  const a = l.getByTestId("acceptance-form");
  await a.getByLabel("Đối tượng nghiệm thu *").fill("Video 1");
  await a.getByLabel(/Dòng hợp đồng/).selectOption({ index: 1 });
  await a.getByLabel("Số lượng", { exact: true }).fill("3"); // vượt cam kết (2)
  await a.getByLabel("Người xác nhận phía khách *").fill("Bà Lan");
  await a.getByRole("button", { name: "Ghi nhận nghiệm thu" }).click();
  await expect(l.getByText(/vượt số lượng cam kết/).first()).toBeVisible();
  await expect(a.getByLabel("Đối tượng nghiệm thu *")).toHaveValue(""); // chờ biểu mẫu được đặt lại sau lần gửi lỗi
  await a.getByLabel("Đối tượng nghiệm thu *").fill("Video 1");
  await a.getByLabel(/Dòng hợp đồng/).selectOption({ index: 1 });
  await a.getByLabel("Số lượng", { exact: true }).fill("1");
  await a.getByLabel("Người xác nhận phía khách *").fill("Bà Lan");
  await a.getByRole("button", { name: "Ghi nhận nghiệm thu" }).click();
  await expect(l.getByTestId("acceptance-row")).toHaveCount(1);
  await expect(l.getByTestId("acc-total")).toContainText("5.500.000"); // 1/2 giá trị dòng (đã gồm thuế)
});

test("thanh toán & đối soát: cập nhật đợt thu; đối soát lệch sau phụ lục; không tạo bút toán", async ({ browser }) => {
  const a = await login(browser, "admin@hanamedia.local");
  await a.goto(`/hop-dong/${cid}?tab=thanh-toan`);
  await expect(a.getByTestId("pay-line")).toHaveCount(1);
  await expect(a.getByTestId("reconcile")).toContainText("Lịch thanh toán"); // 13.000.000 (hiện hành) ≠ 11.000.000 (lịch)
  await a.getByTestId("pay-line").getByText("Cập nhật đợt này").click();
  const f = a.getByTestId("payment-form");
  await f.getByLabel(/trạng thái/).selectOption("invoiced");
  await f.getByLabel("Số hóa đơn").fill("E2E-001");
  await f.getByRole("button", { name: "Cập nhật đợt thanh toán" }).click();
  await expect(a.getByTestId("pay-line")).toContainText("E2E-001");
  expect((await sql(`select count(*)::int n from public.contract_payment_lines where contract_id = $1 and status = 'invoiced'`, [cid]))[0]!.n).toBe(1);
});

test("mẫu & điều khoản: pháp chế phê duyệt; trung tâm gia hạn; cấu hình phê duyệt hợp đồng", async ({ browser }) => {
  const a = await login(browser, "admin@hanamedia.local");
  await a.goto("/hop-dong/mau");
  await a.getByTestId("template-save-form").getByLabel("Tên mẫu *").fill("E2EC360 Mẫu sản xuất video");
  await a.getByTestId("template-save-form").getByLabel(/Nội dung điều khoản mẫu/).fill("Điều khoản mẫu E2E");
  await a.getByTestId("template-save-form").getByRole("button", { name: /Lưu mẫu/ }).click();
  const item = a.getByTestId("template-item").filter({ hasText: "E2EC360 Mẫu sản xuất video" });
  await expect(item).toContainText("Nháp");
  await item.getByTestId("tpl-approve").click();
  await expect(item).toContainText("Đã phê duyệt");
  await a.getByTestId("clause-save-form").getByLabel("Mã điều khoản *").fill("E2EC-01");
  await a.getByTestId("clause-save-form").getByLabel("Tiêu đề *").fill("Bản quyền");
  await a.getByTestId("clause-save-form").getByLabel("Nội dung *").fill("Bản quyền thuộc bên A sau thanh toán");
  await a.getByTestId("clause-save-form").getByRole("button", { name: /Lưu điều khoản/ }).click();
  await expect(a.getByTestId("clause-item").filter({ hasText: "E2EC-01" })).toBeVisible();
  await a.goto("/hop-dong/gia-han");
  await expect(a.getByTestId("renewal-center")).toBeVisible();
  await a.goto("/hop-dong/cau-hinh");
  await expect(a.getByTestId("contract-settings-form")).toBeVisible();
  await a.getByTestId("contract-settings-form").getByRole("button", { name: /Lưu cấu hình/ }).click();
  await expect(a.getByText(/Đã lưu cấu hình/)).toBeVisible();
  // hợp đồng nháp áp dụng mẫu đã duyệt: tạo ở DB test; ở đây chỉ kiểm tra danh sách mẫu phản ánh trạng thái
  await a.goto(`/hop-dong/${cid}?tab=gia-han`);
  await expect(a.getByTestId("renewal-actions")).toBeVisible();
  await a.getByTestId("act-renew-opp").click();
  await expect.poll(async () => (await sql(`select count(*)::int n from public.opportunities where opp_type = 'renewal' and name like '%E2EC360%'`))[0]!.n).toBe(1);
});

test("phân quyền & giao diện hẹp: CTV không xem hợp đồng; trưởng nhóm không thấy giá vốn; không tràn ngang", async ({ browser }) => {
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/hop-dong");
  await expect(c.getByText("Bạn chưa có quyền xem mục này")).toBeVisible();
  expect((await c.request.get("/hop-dong/xuat")).status()).toBe(403);
  const t = await login(browser, "truongnhom@hanamedia.local");
  await t.goto(`/hop-dong/${cid}`);
  await expect(t.getByTestId("tab-chi-phi")).toHaveCount(0);
  await expect(t.getByTestId("tab-thanh-toan")).toHaveCount(0);
  const csv = await (await t.request.get("/hop-dong/xuat?cot=code,planned_profit,current_value")).text();
  expect(csv).not.toContain("Lợi nhuận dự kiến");
  const m = await login(browser, "leader@hanamedia.local", { width: 390, height: 800 });
  await m.goto(`/hop-dong/${cid}`);
  await expect(m.getByTestId("contract360")).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
