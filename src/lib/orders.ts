import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { filterJson, type ListQuery } from "@/lib/sales-list";
import type { ListData } from "@/lib/sales-ui";

export type OrderRow = Record<string, unknown> & {
  id: string; code: string; status: string; contract_id: string; contract_code: string; contract_value: number; opportunity_id: string; opp_name: string; account_id: string; account_name: string; owner_id: string | null; owner_name: string | null;
  lead_id: string | null; lead_name: string | null; priority: string; start_date: string | null; due_date: string | null; days_to_due: number | null; overdue: boolean; due_soon: boolean; total: number; accepted_value: number; remaining_value: number;
  delivered_pct: number | null; accepted_pct: number | null; progress: number | null; item_count: number; accepted_items: number; delivered_items: number; open_revisions: number; qc_pending: number; wbs_total: number; wbs_done: number;
  video_count: number; project_id: string | null; project_code: string | null; planned_cost: number | null; cost: number | null; planned_profit: number | null; actual_profit: number | null; created_at: string; hold_reason: string | null; legacy: boolean;
};
export type OrderItem = { id: string; position: number; contract_item_id: string | null; description: string; unit: string | null; quantity: number; unit_price: number; discount_percent: number; fee_percent: number; tax_percent: number; amount: number; unit_cost: number | null;
  status: string; owner_id: string | null; owner_name: string | null; due_date: string | null; legacy: boolean; note: string | null; video: { id: string; code: string; title: string; stage: string; progress: number; due_date: string | null } | null;
  contract_quantity: number | null; allocated_total: number | null; delivered_quantity: number; accepted_quantity: number; accepted_value: number; qc_total: number; qc_passed: number; qc_blocking: number; revisions: number; revisions_open: number; wbs_total: number; wbs_done: number };
export type OrderDetail = {
  row: OrderRow; cost_ok: boolean; o: Record<string, unknown> & { stamp: string };
  contract: { id: string; code: string; status: string; current_value: number; revision_limit: number | null; expiry_date: string | null };
  items: OrderItem[]; remaining: { contract_item_id: string; description: string; unit: string | null; quantity: number; allocated: number; remaining: number; in_this_order: number }[];
  wbs: { id: string; order_item_id: string | null; parent_id: string | null; position: number; name: string; kind: string; weight: number; owner_id: string | null; owner_name: string | null; planned_start: string | null; planned_end: string | null; status: string; done_at: string | null; task_id: string | null; overdue: boolean }[];
  resources: { id: string; user_id: string; user_name: string; role: string; planned_hours: number; start_date: string; end_date: string; note: string | null }[];
  qc: { id: string; order_item_id: string; label: string; required: boolean; result: string; checked_by: string | null; checked_at: string | null; note: string | null }[];
  revisions: { id: string; order_item_id: string; seq: number; requested_on: string; requested_by_name: string; content: string; status: string; chargeable: boolean; resolution: string | null; resolved_at: string | null }[];
  deliveries: { id: string; order_item_id: string; quantity: number; delivered_on: string; method: string; url: string | null; note: string | null; file_id: string | null; status: string; delivered_by: string | null }[];
  acceptances: { id: string; order_item_id: string; subject: string; quantity: number; value: number; status: string; accepted_on: string; confirmed_by_name: string | null; minutes_file_id: string | null; note: string | null }[];
  cost: { planned_cost: number | null; cost: number | null; planned_profit: number | null; actual_profit: number | null; expenses: { id: string; occurred_on: string; amount: number; payee_name: string | null; video_id: string | null; payment: string }[]; project_cost_unallocated: number } | null;
  project: { id: string; code: string } | null; checks: { confirm: string[]; complete: string[]; cancel: string[] };
  can: { manage: boolean; confirm: boolean; assign: boolean; qc: boolean; accept: boolean; produce: boolean; hold: boolean; resume: boolean; cancel: boolean; complete: boolean; files: boolean; view_cost: boolean; write: boolean; audit: boolean };
};

export async function getOrderList(q: ListQuery, cfg: Parameters<typeof filterJson>[1], opts: { ids?: string[]; all?: boolean } = {}): Promise<ListData> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("order_list", { p_q: q.q || null, p_view: q.view || null, p_f: filterJson(q, cfg), p_mode: q.mode, p_sort: q.sort, p_dir: q.dir, p_limit: opts.all ? 5000 : q.size, p_offset: opts.all ? 0 : (q.page - 1) * q.size, p_ids: opts.ids ?? null });
  if (error) throw new Error(`Không tải được danh sách đơn hàng: ${error.message}`);
  return data as ListData;
}
export async function getOrderKpis(from?: string, to?: string): Promise<Record<string, unknown>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("order_kpis", { p_from: from ?? null, p_to: to ?? null });
  if (error) throw new Error(`Không tải được chỉ số đơn hàng: ${error.message}`);
  return data as Record<string, unknown>;
}
export async function getOrderDetail(id: string): Promise<OrderDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("order_detail", { p_id: id });
  if (error) throw new Error(`Không tải được đơn hàng: ${error.message}`);
  return (data as OrderDetail | null) ?? null;
}
