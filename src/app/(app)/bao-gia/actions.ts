"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/sales-ui";
import type { ActionResult } from "@/lib/types";

const refresh = () => { for (const p of ["/bao-gia", "/co-hoi", "/hop-dong", "/tai-khoan", "/lien-he"]) revalidatePath(p, "layout"); };
const bad = (): ActionResult => ({ ok: false, error: "Yêu cầu không hợp lệ." });
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult<T>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: ok, data: data as T };
}

export async function submitQuoteAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); const r = await rpc("submit_quote", { p_id: id }, "Đã gửi duyệt."); return r.ok ? { ok: true, message: r.message } : r; }
export async function decideQuoteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), decision = s(fd, "decision");
  if (!UUID_RE.test(id) || !["approve", "reject"].includes(decision)) return bad();
  const r = await rpc<string>("decide_quote_approval", { p_quote: id, p_decision: decision, p_comment: s(fd, "comment") || null }, decision === "approve" ? "Đã duyệt." : "Đã từ chối và trả về nháp.");
  return r.ok ? { ok: true, message: r.data === "approved" ? "Đã duyệt đủ các cấp — báo giá sẵn sàng gửi khách." : r.data === "next_level" ? "Đã duyệt cấp này — chuyển cấp tiếp theo." : r.message } : r;
}
export async function withdrawQuoteAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); const r = await rpc("cancel_quote_approval", { p_quote: id }, "Đã rút lại, báo giá về nháp."); return r.ok ? { ok: true, message: r.message } : r; }
export async function releaseQuoteAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); const r = await rpc("release_quote", { p_id: id }, "Đã phát hành (gửi khách) — nội dung được khóa."); return r.ok ? { ok: true, message: r.message } : r; }
export async function respondQuoteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const file = s(fd, "file");
  const r = await rpc("record_quote_response", { p_id: id, p_response: s(fd, "response"), p_by: s(fd, "by") || null, p_on: s(fd, "on") || null, p_method: s(fd, "method") || "other", p_note: s(fd, "note") || null, p_file: UUID_RE.test(file) ? file : null }, "Đã ghi nhận phản hồi của khách hàng.");
  return r.ok ? { ok: true, message: r.message } : r;
}
export async function reviseQuoteAction(id: string, reason: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const r = await rpc<string>("revise_quote", { p_id: id, p_reason: reason || null }, "Đã tạo phiên bản mới.");
  if (!r.ok) return r;
  redirect(`/bao-gia?chon=${r.data}`);
}
export async function revokeQuoteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const r = await rpc("revoke_quote", { p_id: id, p_reason: s(fd, "reason") }, "Đã thu hồi báo giá.");
  return r.ok ? { ok: true, message: r.message } : r;
}
export async function createContractFromQuoteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const r = await rpc<string>("create_contract", { p_quote: id, p_effective: s(fd, "effective") || null, p_expiry: s(fd, "expiry") || null, p_note: s(fd, "note") || null }, "Đã tạo hợp đồng.");
  if (!r.ok) return r;
  redirect(`/hop-dong/${r.data}`);
}

// Quote Builder: lưu bản nháp (dòng + điều khoản + lịch thanh toán) và xem trước giá do backend tính
export async function saveQuoteDraftAction(id: string, payload: { terms: Record<string, unknown>; lines: Record<string, unknown>[]; payments: Record<string, unknown>[]; stamp: string }): Promise<ActionResult<{ total: number; stamp: string }>> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_quote", { p_id: id, p: payload.terms, p_lines: payload.lines, p_payments: payload.payments, p_stamp: payload.stamp });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, data: data as { total: number; stamp: string }, message: "Đã lưu." };
}
export type Preview = { lines: { ord: number; gross: number; discount: number; net: number; tax: number; total: number; below_min: boolean; min_unit_price: number | null }[]; subtotal: number; discount: number; tax: number; total: number; gross: number; cost: number | null; profit: number | null; margin_pct: number | null; any_below_min: boolean };
export async function previewQuoteAction(lines: Record<string, unknown>[], opportunity: string): Promise<ActionResult<Preview>> {
  await requireContext();
  if (!UUID_RE.test(opportunity) || lines.length > 500) return bad();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("quote_price_preview", { p_lines: lines, p_opportunity: opportunity });
  if (error) return { ok: false, error: toUserMessage(error) };
  return { ok: true, data: data as Preview };
}
