// Dữ liệu nền dùng chung cho kiểm thử bán hàng: cơ hội → báo giá được chấp nhận → hợp đồng nháp → hợp đồng đang hiệu lực (theo đúng quy trình).
import { U, type Q } from "./helpers";

export const A1 = "00000000-0000-4000-d000-000000000001";
export const PDF = "JVBERi0xLjQKJSVFT0YK";
export type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type As = (u: string | null) => Promise<void>;

export const detail = async (q: Q, id: string): Promise<J> => (await q("select contract_detail($1) j", [id]))[0]!.j as J;
export const orderDetail = async (q: Q, id: string): Promise<J> => (await q("select order_detail($1) j", [id]))[0]!.j as J;

/** Hợp đồng nháp từ báo giá được khách chấp nhận. Mặc định 2 dòng (Video 5 phút ×3, Thiết kế thumbnail ×2). */
export async function mkContract(q: Q, as: As, o: { lines?: { description: string; quantity: number; unit_price: number; unit_cost?: number }[]; revision_limit?: number } = {}) {
  await as(U.leader);
  const opp = (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name: "Cơ hội đơn hàng", account_id: A1 })]))[0]!.id as string;
  for (const l of o.lines ?? [{ description: "Video 5 phút", quantity: 3, unit_price: 10000000, unit_cost: 4000000 }, { description: "Thiết kế thumbnail", quantity: 2, unit_price: 1000000, unit_cost: 300000 }])
    await q("select save_opportunity_line($1, null, $2::jsonb)", [opp, JSON.stringify({ ...l, tax_percent: 10 })]);
  const quote = (await q("select create_quote($1, current_date + 20, null) id", [opp]))[0]!.id as string;
  await q("select save_quote($1, $2::jsonb)", [quote, JSON.stringify({ payment_terms: "Thanh toán sau nghiệm thu" })]);
  await q("select save_quote($1, '{}'::jsonb, null, $2::jsonb)", [quote, JSON.stringify([{ label: "Thanh toán sau nghiệm thu", percent: 100, due_rule: "after_acceptance" }])]);
  await q("select submit_quote($1)", [quote]);
  await as(U.admin);
  for (let i = 0; i < 6; i++) { if ((await q("select status::text s from public.quotes where id = $1", [quote]))[0]!.s !== "pending_approval") break; await q("select decide_quote_approval($1, 'approve', 'OK')", [quote]); }
  await as(U.leader);
  await q("select release_quote($1)", [quote]);
  await q("select record_quote_response($1, 'accepted', 'Bà Lan', null, 'email', 'OK')", [quote]);
  const ct = (await q("select create_contract($1, current_date, current_date + 120, null) id", [quote]))[0]!.id as string;
  await q("select save_contract($1, $2::jsonb)", [ct, JSON.stringify({ customer_address: "12 Nguyễn Huệ, Q.1", customer_rep_name: "Bà Lan", customer_rep_title: "Giám đốc", deposit_required: false, revision_limit: o.revision_limit ?? 2 })]);
  return { opp, quote, ct };
}
const sign = async (q: Q, ct: string, party: string, name: string) => {
  const f = (await q("select add_crm_file('contract', $1, 'signed_copy', $2, 'application/pdf', $3) id", [ct, `ky-${party}.pdf`, PDF]))[0]!.id as string;
  return (await q("select record_contract_signature($1, $2, $3, 'Giám đốc', current_date, 'scan', $4) id", [ct, party, name, f]))[0]!.id as string;
};
/** Đưa hợp đồng nháp → đang hiệu lực theo đúng quy trình (pháp chế → duyệt → ký → xác minh → kích hoạt). */
export async function toActive(q: Q, as: As, ct: string) {
  await as(U.leader);
  await q("select contract_send_to_legal($1)", [ct]);
  await as(U.admin);
  await q("select contract_legal_review($1, true, 'Đã rà soát')", [ct]);
  await as(U.leader);
  await q("select submit_contract($1)", [ct]);
  await as(U.admin);
  for (let i = 0; i < 6; i++) { if ((await detail(q, ct)).row.legal_stage !== "approval") break; await q("select decide_contract_approval($1, 'approve', 'OK')", [ct]); }
  await as(U.leader);
  const s1 = await sign(q, ct, "customer", "Bà Lan");
  const s2 = await sign(q, ct, "company", "Leader");
  await as(U.admin);
  await q("select verify_contract_signature($1)", [s1]);
  await q("select verify_contract_signature($1)", [s2]);
  await as(U.leader);
  await q("select activate_contract($1)", [ct]);
}
export async function activeContract(q: Q, as: As, o: Parameters<typeof mkContract>[2] = {}) {
  const r = await mkContract(q, as, o);
  await toActive(q, as, r.ct);
  return r;
}
