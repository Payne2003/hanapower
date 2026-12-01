import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { filterJson, type ListQuery } from "@/lib/sales-list";
import type { ListData } from "@/lib/sales-ui";

export type ContractRow = Record<string, unknown> & {
  id: string; code: string; status: string; legal_stage: string; approval_state: string; delivery_state: string; acceptance_state: string; payment_state: string; version: number; quote_id: string | null; quote_code: string | null;
  opportunity_id: string; opp_code: string; opp_name: string; account_id: string; account_name: string; owner_id: string | null; owner_name: string | null; initial_value: number; amendment_value: number; current_value: number;
  accepted_value: number; invoiced_value: number; paid_value: number; receivable: number; cost: number | null; budget_cost: number | null; planned_profit: number | null; actual_profit: number | null; effective_date: string | null;
  expiry_date: string | null; days_to_expiry: number | null; expiring: boolean; expired: boolean; risk_score: number; risk_level: string; obligations_open: number; obligations_overdue: number; amendments_count: number;
  signatures_ok: number; has_project: boolean; project_id: string | null; order_count: number; created_at: string; line_count: number; renewal_of: string | null; activated_at: string | null;
};
export type ContractDetail = {
  row: ContractRow; cost_ok: boolean; fin_ok: boolean; c: Record<string, unknown> & { stamp: string };
  items: { id: string; position: number; product_id: string | null; description: string; unit: string | null; quantity: number; unit_price: number; discount_percent: number; fee_percent: number; tax_percent: number; amount: number; unit_cost: number | null; scope_note: string | null; accepted_quantity: number; allocated_quantity: number }[];
  payment_lines: { id: string; position: number; label: string; percent: number | null; amount: number; trigger: string; due_date: string | null; due_days: number | null; status: string; invoice_no: string | null; invoiced_on: string | null; paid_on: string | null; paid_amount: number; milestone_id: string | null; note: string | null; overdue: boolean }[];
  amendments: { id: string; no: number; kind: string; title: string; description: string | null; delta_value: number; new_expiry: string | null; status: string; effective_date: string | null; signed_on: string | null; signed_by_name: string | null; evidence_file_id: string | null; item_changes: { item_id: string; delta_quantity: number }[] | null; created_at: string }[];
  signatures: { id: string; party: string; signer_name: string; signer_title: string | null; signed_on: string; method: string; provider_ref: string | null; status: string; evidence_file_id: string | null; verified_at: string | null; verified_by: string | null; amendment_id: string | null; file_hash: string | null }[];
  approvals: { id: string; level: number; step: string; label: string; perm: string; status: string; reasons: string[]; requested_at: string; decided_at: string | null; decided_by: string | null; comment: string | null; fingerprint_ok: boolean }[];
  required_steps: { level: number; step: string; perm: string; label: string; reasons?: string[] }[];
  obligations: { id: string; source_clause: string | null; party: string; owner_id: string | null; owner_name: string | null; kind: string; title: string; description: string | null; due_date: string | null; priority: string; status: string; evidence_file_id: string | null; confirmed_at: string | null; task_id: string | null; overdue: boolean }[];
  acceptances: { id: string; contract_item_id: string | null; order_item_id: string | null; scope: string; subject: string; quantity: number; value: number; status: string; accepted_on: string; confirmed_by_name: string | null; minutes_file_id: string | null; note: string | null; recorded_at: string }[];
  orders: { id: string; code: string; status: string; total: number }[];
  projects: { id: string; code: string; name: string; stage: string; progress: number | null; start_date: string | null; end_date: string | null }[];
  milestones: { id: string; project_id: string; name: string; amount: number; due_date: string | null; acceptance: string; payment: string; invoice_no: string | null; paid_at: string | null }[];
  finance: { milestone_total: number; milestone_accepted: number; invoiced: number; paid: number; receivable: number; revenue_confirmed: number; cost: number | null; budget_cost: number | null } | null;
  risk: { score: number; level: string; signals: { key: string; label: string; points: number; source: string }[] };
  opportunity: { id: string; code: string; name: string }; account: { id: string; name: string; code: string | null; tax_code: string | null; representative: string | null; billing_address: string | null };
  quote: { id: string; code: string; version: number; total: number } | null; renewals: { id: string; code: string; status: string }[];
  checks: { submit: string[]; activate: string[]; complete: string[]; liquidate: string[] };
  can: { write: boolean; edit: boolean; legal: boolean; sign: boolean; sign_amend: boolean; amend_effective: boolean; activate: boolean; amend: boolean; decide: boolean; decide_step: string | null; accept: boolean; obligations: boolean; terminate: boolean; files: boolean; manage: boolean; view_cost: boolean; audit: boolean };
};

export async function getContractList(q: ListQuery, cfg: Parameters<typeof filterJson>[1], opts: { ids?: string[]; all?: boolean } = {}): Promise<ListData> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("contract_list", { p_q: q.q || null, p_view: q.view || null, p_f: filterJson(q, cfg), p_mode: q.mode, p_sort: q.sort, p_dir: q.dir, p_limit: opts.all ? 5000 : q.size, p_offset: opts.all ? 0 : (q.page - 1) * q.size, p_ids: opts.ids ?? null });
  if (error) throw new Error(`Không tải được danh sách hợp đồng: ${error.message}`);
  return data as ListData;
}
export async function getContractKpis(from?: string, to?: string): Promise<Record<string, unknown>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("contract_kpis", { p_from: from ?? null, p_to: to ?? null });
  if (error) throw new Error(`Không tải được chỉ số hợp đồng: ${error.message}`);
  return data as Record<string, unknown>;
}
export async function getContractDetail(id: string): Promise<ContractDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("contract_detail", { p_id: id });
  if (error) throw new Error(`Không tải được hợp đồng: ${error.message}`);
  return (data as ContractDetail | null) ?? null;
}
