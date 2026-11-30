import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { filterJson, type ListQuery } from "@/lib/sales-list";
import type { ListData } from "@/lib/sales-ui";

export type QuoteRow = Record<string, unknown> & {
  id: string; code: string; root_id: string; version: number; version_count: number; is_latest: boolean; status: string; opportunity_id: string; opp_code: string; opp_name: string; account_id: string; account_name: string;
  owner_id: string | null; owner_name: string | null; subtotal: number; discount_total: number; total: number; cost: number | null; profit: number | null; margin_pct: number | null; approval_state: string; expiry_date: string | null;
  contract_id: string | null; contract_code: string | null; created_at: string; sent_at: string | null; gross: number; tax_amount: number; discount_pct: number | null; expiring: boolean; expired: boolean; line_count: number;
  root_code: string; submitted_at: string | null; approved_at: string | null; approval_hours: number | null; days_to_expiry: number | null;
};
export type QuoteItem = { id: string; position: number; product_id: string | null; description: string; unit: string | null; quantity: number; unit_price: number; discount_percent: number; fee_percent: number; tax_percent: number; amount: number;
  gross: number; discount: number; net: number; tax_amount: number; unit_cost: number | null; scope_note: string | null; video_spec: Record<string, unknown> | null };
export type QuoteDetail = {
  row: QuoteRow; cost_ok: boolean; q: Record<string, unknown> & { stamp: string; expiry_date: string | null; terms_snapshot: Record<string, unknown> | null };
  items: QuoteItem[]; payment_lines: { id: string; position: number; label: string; percent: number; amount: number; due_rule: string; due_days: number | null; note: string | null }[];
  approvals: { id: string; level: number; label: string; perm: string; status: string; reasons: string[]; requested_at: string; decided_at: string | null; decided_by: string | null; comment: string | null; fingerprint_ok: boolean }[];
  required_levels: { level: number; perm: string; label: string; reasons: string[] }[];
  acceptances: { id: string; response: string; by: string | null; on: string; method: string; note: string | null; file_id: string | null; recorded_at: string; recorded_by: string | null }[];
  versions: { id: string; code: string; version: number; status: string; total: number; created_at: string; parent_id: string | null; is_current: boolean }[];
  opportunity: { id: string; code: string; name: string; stage_name: string | null; owner_id: string | null }; account: { id: string; name: string; code: string | null; tax_code: string | null; representative: string | null; billing_address: string | null };
  contracts: { id: string; code: string; status: string; value: number }[]; blockers: { submit: string[]; release: string[]; contract: string[] }; warnings: { contract: string[] };
  can: { write: boolean; edit: boolean; submit: boolean; decide: boolean; decide_level: number | null; decide_label: string | null; release: boolean; respond: boolean; revise: boolean; revoke: boolean; withdraw: boolean; contract: boolean; discount: boolean; files: boolean; audit: boolean };
  fingerprint_changed: boolean;
};

const label = (r: QuoteRow) => ({ ...r, version_label: `v${r.version}${r.version_count > 1 ? ` / ${r.version_count}` : ""}` });

export async function getQuoteList(q: ListQuery, cfg: Parameters<typeof filterJson>[1], opts: { ids?: string[]; all?: boolean } = {}): Promise<ListData> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("quote_list", {
    p_q: q.q || null, p_view: q.view || null, p_f: filterJson(q, cfg), p_mode: q.mode, p_sort: q.sort, p_dir: q.dir, p_limit: opts.all ? 5000 : q.size, p_offset: opts.all ? 0 : (q.page - 1) * q.size, p_ids: opts.ids ?? null,
  });
  if (error) throw new Error(`Không tải được danh sách báo giá: ${error.message}`);
  const d = data as ListData;
  return { ...d, rows: (d.rows as QuoteRow[]).map(label) };
}
export async function getQuoteKpis(from?: string, to?: string): Promise<Record<string, unknown>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("quote_kpis", { p_from: from ?? null, p_to: to ?? null });
  if (error) throw new Error(`Không tải được chỉ số báo giá: ${error.message}`);
  return data as Record<string, unknown>;
}
export async function getQuoteDetail(id: string): Promise<QuoteDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("quote_detail", { p_id: id });
  if (error) throw new Error(`Không tải được báo giá: ${error.message}`);
  return (data as QuoteDetail | null) ?? null;
}
