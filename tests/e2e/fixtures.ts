// Dữ liệu nền và tiện ích dùng chung cho E2E bán hàng: đăng nhập, SQL, chạy RPC với danh tính người dùng thật, dựng hợp đồng đang hiệu lực theo đúng quy trình.
import { expect, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL, U } from "../db/helpers";

export const PASSWORD = "MatKhau@123";
export const PDF_B64 = "JVBERi0xLjQKJSVFT0YK";
export async function login(browser: Browser, email: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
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
export async function sql<T = Record<string, unknown>>(q: string, p: unknown[] = []) {
  const c = new pg.Client({ connectionString: DB_URL });
  await c.connect();
  try { return (await c.query(q, p)).rows as T[]; } finally { await c.end(); }
}
type Q = (s: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
export async function asUser<T>(user: string, fn: (q: Q) => Promise<T>): Promise<T> {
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
export const digits = (t: string | null) => Number((t ?? "").replace(/\D/g, ""));
export const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
export const ahead = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

/** Hợp đồng ĐANG HIỆU LỰC (Video 5 phút × 3 @ 5.000.000, Thumbnail × 2 @ 1.000.000, thuế 10%) với tên cơ hội mang tiền tố để dọn dẹp. */
export async function activeContract(prefix: string): Promise<string> {
  const quote = await asUser(U.leader, async (q) => {
    const acc = (await q("select id from public.accounts order by created_at limit 1"))[0]!.id as string;
    const opp = (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name: `${prefix} Cơ hội`, account_id: acc })]))[0]!.id as string;
    await q("select save_opportunity_line($1, null, $2::jsonb)", [opp, JSON.stringify({ description: `${prefix} Video 5 phút`, quantity: 3, unit_price: 5000000, unit_cost: 2000000, tax_percent: 10 })]);
    await q("select save_opportunity_line($1, null, $2::jsonb)", [opp, JSON.stringify({ description: `${prefix} Thumbnail`, quantity: 2, unit_price: 1000000, unit_cost: 300000, tax_percent: 10 })]);
    const id = (await q("select create_quote($1, current_date + 20, null) id", [opp]))[0]!.id as string;
    await q("select save_quote($1, $2::jsonb)", [id, JSON.stringify({ payment_terms: "Thanh toán sau nghiệm thu" })]);
    await q("select save_quote($1, '{}'::jsonb, null, $2::jsonb)", [id, JSON.stringify([{ label: "Thanh toán sau nghiệm thu", percent: 100, due_rule: "after_acceptance" }])]);
    await q("select submit_quote($1)", [id]);
    return id;
  });
  await asUser(U.admin, async (q) => { for (let i = 0; i < 6; i++) { if ((await q("select status::text s from public.quotes where id = $1", [quote]))[0]!.s !== "pending_approval") break; await q("select decide_quote_approval($1, 'approve', 'OK')", [quote]); } });
  const ct = await asUser(U.leader, async (q) => {
    await q("select release_quote($1)", [quote]);
    await q("select record_quote_response($1, 'accepted', 'Bà Lan', null, 'email', 'OK')", [quote]);
    const c = (await q("select create_contract($1, current_date, current_date + 150, null) id", [quote]))[0]!.id as string;
    await q("select save_contract($1, $2::jsonb)", [c, JSON.stringify({ customer_address: "12 Nguyễn Huệ, Q.1", customer_rep_name: "Bà Lan", customer_rep_title: "Giám đốc", deposit_required: false, revision_limit: 1 })]);
    await q("select contract_send_to_legal($1)", [c]);
    return c;
  });
  await asUser(U.admin, async (q) => { await q("select contract_legal_review($1, true, 'OK')", [ct]); });
  await asUser(U.leader, async (q) => { await q("select submit_contract($1)", [ct]); });
  await asUser(U.admin, async (q) => { for (let i = 0; i < 6; i++) { if ((await q("select legal_stage s from public.contracts where id = $1", [ct]))[0]!.s !== "approval") break; await q("select decide_contract_approval($1, 'approve', 'OK')", [ct]); } });
  const sigs = await asUser(U.leader, async (q) => {
    const out: string[] = [];
    for (const party of ["customer", "company"]) {
      const f = (await q("select add_crm_file('contract', $1, 'signed_copy', $2, 'application/pdf', $3) id", [ct, `ky-${party}.pdf`, PDF_B64]))[0]!.id as string;
      out.push((await q("select record_contract_signature($1, $2, 'Người ký', 'Giám đốc', current_date, 'scan', $3) id", [ct, party, f]))[0]!.id as string);
    }
    return out;
  });
  await asUser(U.admin, async (q) => { for (const s of sigs) await q("select verify_contract_signature($1)", [s]); });
  await asUser(U.leader, async (q) => { await q("select activate_contract($1)", [ct]); });
  return ct;
}
/** Xóa dữ liệu của một tiền tố E2E (đơn hàng, hợp đồng, báo giá, cơ hội, video, công việc). */
export async function cleanup(prefix: string) {
  const mine = `select id from public.opportunities where name like '${prefix}%'`;
  await sql(`delete from public.contract_acceptances where contract_id in (select id from public.contracts where opportunity_id in (${mine}))`);
  await sql(`delete from public.orders where contract_id in (select id from public.contracts where opportunity_id in (${mine}))`);
  await sql(`delete from public.tasks where related_type in ('order', 'contract') and (related_id in (select id from public.contracts where opportunity_id in (${mine})) or title like '%${prefix}%')`);
  await sql(`delete from public.videos where title like '${prefix}%'`);
  await sql(`update public.org_counters set last_video_no = coalesce((select max(substring(code from 2)::int) from public.videos where code ~ '^D[0-9]+$'), 0)`); // trả bộ đếm mã video về đúng như trước khi chạy
  await sql(`delete from public.contracts where opportunity_id in (${mine})`);
  await sql(`delete from public.quotes where opportunity_id in (${mine}) and parent_id is not null`);
  await sql(`delete from public.quotes where opportunity_id in (${mine})`);
  await sql(`delete from public.opportunities where id in (${mine})`);
}
