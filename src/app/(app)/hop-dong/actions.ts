"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/sales-ui";
import type { ActionResult } from "@/lib/types";

const refresh = () => { for (const p of ["/hop-dong", "/bao-gia", "/co-hoi", "/don-hang", "/du-an", "/tai-khoan"]) revalidatePath(p, "layout"); };
const bad = (): ActionResult => ({ ok: false, error: "Yêu cầu không hợp lệ." });
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (fd: FormData, k: string) => { const v = s(fd, k).replace(/[,\s]/g, ""); return v === "" ? null : Number(v); };
const uid = (fd: FormData, k: string) => { const v = s(fd, k); return UUID_RE.test(v) ? v : null; };
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult<T>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: ok, data: data as T };
}
const plain = (r: ActionResult<unknown>): ActionResult => (r.ok ? { ok: true, message: r.message } : r);

// ----- Soạn thảo / pháp chế / phê duyệt -----
export async function saveContractAction(id: string, payload: { terms: Record<string, unknown>; items?: Record<string, unknown>[]; payments?: Record<string, unknown>[]; stamp: string }): Promise<ActionResult<{ stamp: string; value: number }>> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const r = await rpc<{ stamp: string; value: number }>("save_contract", { p_id: id, p: payload.terms, p_items: payload.items ?? null, p_payments: payload.payments ?? null, p_stamp: payload.stamp }, "Đã lưu hợp đồng.");
  return r;
}
export async function sendToLegalAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("contract_send_to_legal", { p_id: id }, "Đã chuyển pháp chế kiểm tra.")); }
export async function legalReviewAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), ok = s(fd, "ok");
  if (!UUID_RE.test(id) || !["yes", "no"].includes(ok)) return bad();
  return plain(await rpc("contract_legal_review", { p_id: id, p_ok: ok === "yes", p_note: s(fd, "note") || null }, ok === "yes" ? "Pháp chế đã xác nhận." : "Đã trả về soạn thảo."));
}
export async function submitContractAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("submit_contract", { p_id: id }, "Đã gửi duyệt.")); }
export async function withdrawContractAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("withdraw_contract_approval", { p_id: id }, "Đã rút lại phê duyệt.")); }
export async function decideContractAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), decision = s(fd, "decision");
  if (!UUID_RE.test(id) || !["approve", "reject"].includes(decision)) return bad();
  const r = await rpc<string>("decide_contract_approval", { p_id: id, p_decision: decision, p_comment: s(fd, "comment") || null }, decision === "approve" ? "Đã duyệt." : "Đã từ chối và trả về soạn thảo.");
  return r.ok ? { ok: true, message: r.data === "approved" ? "Đã duyệt đủ các bước — hợp đồng chờ ký." : r.data === "next_step" ? "Đã duyệt bước này — chuyển bước tiếp theo." : r.message } : r;
}

// ----- Chữ ký (chỉ ghi nhận bằng chứng; không ký thay) -----
export async function recordSignatureAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), party = s(fd, "party");
  if (!UUID_RE.test(id) || !["customer", "company"].includes(party)) return bad();
  return plain(await rpc("record_contract_signature", { p_id: id, p_party: party, p_name: s(fd, "name"), p_title: s(fd, "title") || null, p_on: s(fd, "on") || null, p_method: s(fd, "method") || "scan", p_file: uid(fd, "file"), p_provider_ref: s(fd, "provider_ref") || null, p_note: s(fd, "note") || null }, "Đã ghi nhận chữ ký kèm bằng chứng."));
}
export async function verifySignatureAction(sig: string, ok: boolean): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(sig)) return bad();
  const r = await rpc<string>("verify_contract_signature", { p_sig: sig, p_ok: ok }, ok ? "Đã xác minh chữ ký." : "Đã đánh dấu không hợp lệ.");
  return r.ok ? { ok: true, message: r.data === "integrity_failed" ? "Tài liệu đã bị thay đổi sau khi ghi nhận — chữ ký bị từ chối." : r.message } : r;
}
export async function activateContractAction(id: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const r = await rpc<{ already: boolean }>("activate_contract", { p_id: id }, "Hợp đồng đã có hiệu lực — cơ hội chuyển sang Thắng.");
  return r.ok ? { ok: true, message: r.data?.already ? "Hợp đồng đã có hiệu lực từ trước." : r.message } : r;
}

// ----- Phụ lục -----
export async function saveAmendmentAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const kind = s(fd, "kind");
  const p: Record<string, unknown> = { kind, title: s(fd, "title"), description: s(fd, "description") || null };
  if (kind === "price") p.delta_value = num(fd, "delta_value") ?? 0;
  if (kind === "duration" || kind === "renewal") p.new_expiry = s(fd, "new_expiry") || null;
  if (kind === "quantity") { const item = uid(fd, "item_id"), dq = num(fd, "delta_quantity"); if (!item || dq === null || !Number.isFinite(dq)) return { ok: false, error: "Chọn dòng và số lượng điều chỉnh." }; p.item_changes = [{ item_id: item, delta_quantity: dq }]; }
  if (kind !== "quantity" && kind !== "price" && fd.has("delta_value")) p.delta_value = num(fd, "delta_value") ?? 0;
  return plain(await rpc("save_contract_amendment", { p_contract: id, p }, "Đã lưu phụ lục (nháp)."));
}
export async function decideAmendmentAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), action = s(fd, "action");
  if (!UUID_RE.test(id) || !["submit", "approve", "reject", "sign", "effective", "cancel"].includes(action)) return bad();
  return plain(await rpc("decide_contract_amendment", { p_id: id, p_action: action, p_comment: s(fd, "comment") || null, p_signed_on: s(fd, "signed_on") || null, p_signed_by: s(fd, "signed_by") || null, p_file: uid(fd, "file") }, "Đã cập nhật phụ lục."));
}
export async function amendmentStepAction(id: string, action: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id) || !["submit", "approve", "effective", "cancel"].includes(action)) return bad();
  return plain(await rpc("decide_contract_amendment", { p_id: id, p_action: action }, "Đã cập nhật phụ lục."));
}

// ----- Nghĩa vụ / nghiệm thu / thanh toán -----
export async function saveObligationAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  return plain(await rpc("save_contract_obligation", { p_contract: id, p: { kind: s(fd, "kind"), title: s(fd, "title"), party: s(fd, "party") || "company", owner_id: uid(fd, "owner_id"), due_date: s(fd, "due_date") || null, priority: s(fd, "priority") || "normal", source_clause: s(fd, "source_clause") || null, description: s(fd, "description") || null } }, "Đã tạo nghĩa vụ và công việc liên kết."));
}
export async function obligationStatusAction(id: string, status: string, file?: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id) || !["open", "in_progress", "done", "waived"].includes(status)) return bad();
  return plain(await rpc("set_contract_obligation_status", { p_id: id, p_status: status, p_file: file && UUID_RE.test(file) ? file : null, p_note: null }, "Đã cập nhật nghĩa vụ."));
}
export async function recordAcceptanceAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const p: Record<string, unknown> = { scope: s(fd, "scope"), subject: s(fd, "subject"), status: s(fd, "status") || "accepted", accepted_on: s(fd, "accepted_on") || null, confirmed_by_name: s(fd, "confirmed_by_name"), note: s(fd, "note") || null, minutes_file_id: uid(fd, "minutes") };
  const item = uid(fd, "item_id"); if (item) p.contract_item_id = item;
  const qty = num(fd, "quantity"); if (qty !== null) p.quantity = qty;
  const val = num(fd, "value"); if (val !== null) p.value = val;
  return plain(await rpc("record_contract_acceptance", { p_contract: id, p }, "Đã ghi nhận nghiệm thu."));
}
export async function updatePaymentAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const line = s(fd, "line");
  if (!UUID_RE.test(line)) return bad();
  const p: Record<string, unknown> = { status: s(fd, "status") };
  for (const k of ["invoice_no", "invoiced_on", "paid_on", "due_date"]) if (s(fd, k)) p[k] = s(fd, k);
  const amt = num(fd, "paid_amount"); if (amt !== null) p.paid_amount = amt;
  return plain(await rpc("update_contract_payment", { p_line: line, p }, "Đã cập nhật đợt thanh toán."));
}

// ----- Vòng đời / gia hạn -----
export async function lifecycleAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), action = s(fd, "action");
  if (!UUID_RE.test(id)) return bad();
  return plain(await rpc("contract_lifecycle", { p_id: id, p_action: action, p_reason: s(fd, "reason") || null }, "Đã cập nhật trạng thái hợp đồng."));
}
export async function lifecycleQuickAction(id: string, action: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id) || !["resume", "complete", "liquidate", "cancel"].includes(action)) return bad();
  return plain(await rpc("contract_lifecycle", { p_id: id, p_action: action, p_reason: null }, "Đã cập nhật trạng thái hợp đồng."));
}
export async function renewalAction(id: string, kind: "opportunity" | "amendment" | "contract", months = 12): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id) || !["opportunity", "amendment", "contract"].includes(kind)) return bad();
  const r = await rpc<string>("contract_renewal", { p_id: id, p_kind: kind, p_months: months }, kind === "opportunity" ? "Đã tạo (hoặc mở lại) cơ hội gia hạn." : kind === "amendment" ? "Đã tạo phụ lục gia hạn (nháp)." : "Đã tạo hợp đồng gia hạn.");
  if (r.ok && kind === "contract" && r.data) redirect(`/hop-dong/${r.data}`);
  return plain(r);
}
export async function createOrderFromContractAction(id: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("create_order", { p_contract: id, p_total: null, p_note: null });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Đã tạo đơn hàng." };
}

// ----- Mẫu hợp đồng & điều khoản -----
export async function saveTemplateAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  return plain(await rpc("save_contract_template", { p_kind: s(fd, "kind"), p_name: s(fd, "name"), p_body: s(fd, "body"), p_id: uid(fd, "id") }, "Đã lưu mẫu (nháp — cần pháp chế phê duyệt trước khi dùng)."));
}
export async function approveTemplateAction(id: string, retire: boolean): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("approve_contract_template", { p_id: id, p_retire: retire }, retire ? "Đã ngừng dùng mẫu." : "Pháp chế đã phê duyệt mẫu.")); }
export async function saveClauseAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  return plain(await rpc("save_contract_clause", { p_code: s(fd, "code"), p_title: s(fd, "title"), p_body: s(fd, "body") }, "Đã lưu điều khoản (phiên bản mới, chờ pháp chế phê duyệt)."));
}
export async function approveClauseAction(id: string, retire: boolean): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("approve_contract_clause", { p_id: id, p_retire: retire }, retire ? "Đã ngừng dùng điều khoản." : "Pháp chế đã phê duyệt điều khoản.")); }
export async function applyTemplateAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), t = s(fd, "template");
  if (!UUID_RE.test(id) || !UUID_RE.test(t)) return bad();
  return plain(await rpc("apply_contract_template", { p_id: id, p_template: t }, "Đã áp dụng mẫu đã được pháp chế phê duyệt."));
}
export async function setStrictAction(on: boolean): Promise<ActionResult> { await requireContext(); return plain(await rpc("set_contract_strict", { p_on: on }, on ? "Đã bật kích hoạt nghiêm ngặt." : "Đã tắt kích hoạt nghiêm ngặt.")); }

const STEPS: [string, string][] = [["business", "contracts.approve"], ["production", "orders.manage"], ["legal", "contracts.legal"], ["finance", "contracts.approve_finance"], ["executive", "contracts.approve_exec"]];
export async function saveContractSettingsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const steps: Record<string, unknown>[] = [];
  for (let i = 1; i <= 5; i++) {
    if (fd.get(`on_${i}`) !== "on") continue;
    const [step, perm] = STEPS[i - 1]!;
    const o: Record<string, unknown> = { level: i, step, perm, label: s(fd, `label_${i}`) || step };
    if (fd.get(`always_${i}`) === "on") o.always = true;
    const t = num(fd, `total_above_${i}`); if (t !== null) { if (!Number.isFinite(t)) return { ok: false, error: "Ngưỡng giá trị phải là số." }; o.total_above = t; }
    if (fd.get(`changed_terms_${i}`) === "on") o.changed_terms = true;
    steps.push(o);
  }
  const r = await rpc("save_contract_settings", { p: { contract_approval: steps } }, "Đã lưu cấu hình. Áp dụng cho các lần gửi duyệt tiếp theo.");
  return plain(r);
}
