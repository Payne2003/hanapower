"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/sales-ui";
import type { ActionResult } from "@/lib/types";

const refresh = () => { for (const p of ["/don-hang", "/hop-dong", "/du-an", "/video", "/cong-viec"]) revalidatePath(p, "layout"); };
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

// ----- Tạo / phân bổ -----
export async function createOrderAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const contract = s(fd, "contract");
  if (!UUID_RE.test(contract)) return bad();
  const items: { contract_item_id: string; quantity: number }[] = [];
  for (const [k, v] of fd.entries()) {
    const m = /^qty_([0-9a-f-]{36})$/.exec(k);
    if (!m) continue;
    const q = Number(String(v).replace(/,/g, ""));
    if (String(v).trim() === "" || q === 0) continue;
    if (!Number.isFinite(q) || q < 0) return { ok: false, error: "Số lượng phân bổ phải là số lớn hơn 0." };
    items.push({ contract_item_id: m[1]!, quantity: q });
  }
  if (!items.length) return { ok: false, error: "Chọn ít nhất một dòng và nhập số lượng cần phân bổ." };
  const r = await rpc<string>("create_order_from_contract", { p_contract: contract, p_items: items, p_due: s(fd, "due") || null, p_note: s(fd, "note") || null, p_key: s(fd, "key") || null }, "Đã tạo đơn hàng.");
  if (!r.ok) return r;
  redirect(`/don-hang/${r.data}`);
}
export async function saveOrderAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const p: Record<string, unknown> = { priority: s(fd, "priority") || "normal", start_date: s(fd, "start_date") || null, due_date: s(fd, "due_date") || null, production_lead_id: uid(fd, "lead"), note: s(fd, "note") || null, customer_note: s(fd, "customer_note") || null, shipping_address: s(fd, "shipping_address") || null };
  if (fd.has("internal_note")) p.internal_note = s(fd, "internal_note") || null;
  return plain(await rpc("save_order", { p_id: id, p, p_stamp: s(fd, "stamp") || null }, "Đã lưu đơn hàng."));
}
export async function setItemsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  const items: { contract_item_id: string; quantity: number }[] = [];
  for (const [k, v] of fd.entries()) {
    const m = /^qty_([0-9a-f-]{36})$/.exec(k);
    if (!m) continue;
    const q = String(v).trim() === "" ? 0 : Number(String(v).replace(/,/g, ""));
    if (!Number.isFinite(q) || q < 0) return { ok: false, error: "Số lượng phân bổ không hợp lệ." };
    items.push({ contract_item_id: m[1]!, quantity: q });
  }
  return plain(await rpc("order_set_items", { p_order: id, p_items: items }, "Đã cập nhật phân bổ."));
}

// ----- Vòng đời đơn -----
export async function confirmOrderAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("order_confirm", { p_id: id }, "Đã xác nhận đơn hàng.")); }
export async function holdOrderAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), act = s(fd, "action");
  if (!UUID_RE.test(id)) return bad();
  if (act === "resume") return plain(await rpc("order_hold", { p_id: id, p_reason: null, p_resume: true }, "Đã tiếp tục đơn hàng."));
  if (act === "cancel") return plain(await rpc("order_cancel", { p_id: id, p_reason: s(fd, "reason") }, "Đã hủy đơn hàng."));
  return plain(await rpc("order_hold", { p_id: id, p_reason: s(fd, "reason"), p_resume: false }, "Đã tạm dừng đơn hàng."));
}
export async function resumeOrderAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("order_hold", { p_id: id, p_reason: null, p_resume: true }, "Đã tiếp tục đơn hàng.")); }
export async function completeOrderAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("order_complete", { p_id: id }, "Đã hoàn thành đơn hàng.")); }

// ----- Phân công, kế hoạch, nguồn lực -----
export async function assignItemAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  return plain(await rpc("order_assign_item", { p_item: id, p_owner: uid(fd, "owner"), p_due: s(fd, "due") || null }, "Đã phân công."));
}
export async function generateWbsAction(id: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const r = await rpc<number>("order_generate_wbs", { p_order: id }, "Đã lập kế hoạch.");
  return r.ok ? { ok: true, message: r.data ? `Đã lập kế hoạch mặc định cho ${r.data} dòng (kèm bảng kiểm QC).` : "Mọi dòng đã có kế hoạch — không tạo thêm." } : r;
}
export async function saveWbsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  return plain(await rpc("save_order_wbs", { p_order: id, p: { name: s(fd, "name"), kind: s(fd, "kind") || "other", weight: num(fd, "weight") ?? 1, owner_id: uid(fd, "owner"), order_item_id: uid(fd, "item"), planned_start: s(fd, "planned_start") || null, planned_end: s(fd, "planned_end") || null, note: s(fd, "note") || null } }, "Đã thêm đầu việc."));
}
export async function wbsStatusAction(id: string, status: string, note?: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id) || !["todo", "doing", "done", "blocked"].includes(status)) return bad();
  return plain(await rpc("set_order_wbs_status", { p_id: id, p_status: status, p_note: note ?? null }, "Đã cập nhật đầu việc."));
}
export async function deleteWbsAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("delete_order_wbs", { p_id: id }, "Đã xóa đầu việc.")); }
export async function saveResourceAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  return plain(await rpc("save_order_resource", { p_order: id, p: { user_id: uid(fd, "user"), role: s(fd, "role") || "member", planned_hours: num(fd, "hours"), start_date: s(fd, "start") || null, end_date: s(fd, "end") || null, note: s(fd, "note") || null } }, "Đã phân bổ nguồn lực."));
}
export async function deleteResourceAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return plain(await rpc("delete_order_resource", { p_id: id }, "Đã xóa phân bổ.")); }

// ----- Sản xuất / QC / chỉnh sửa / bàn giao / nghiệm thu -----
export async function itemStatusAction(item: string, to: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(item)) return bad(); return plain(await rpc("order_item_status", { p_item: item, p_to: to, p_note: null }, "Đã cập nhật dòng.")); }
export async function itemVideoAction(item: string, action: "create" | "unlink"): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(item)) return bad(); return plain(await rpc("order_item_video", { p_item: item, p_action: action, p_video: null }, action === "create" ? "Đã tạo video từ dòng đơn hàng." : "Đã gỡ liên kết video.")); }
export async function linkVideoAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const item = s(fd, "item"), video = s(fd, "video");
  if (!UUID_RE.test(item) || !UUID_RE.test(video)) return bad();
  return plain(await rpc("order_item_video", { p_item: item, p_action: "link", p_video: video }, "Đã liên kết video."));
}
export async function qcSetAction(check: string, result: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(check)) return bad(); return plain(await rpc("order_qc_set", { p_check: check, p_result: result, p_note: null }, "Đã ghi kết quả kiểm tra.")); }
export async function qcFailAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const check = s(fd, "check");
  if (!UUID_RE.test(check)) return bad();
  return plain(await rpc("order_qc_set", { p_check: check, p_result: "failed", p_note: s(fd, "note") }, "Đã ghi: không đạt — dòng quay lại sản xuất."));
}
export async function qcAddAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const item = s(fd, "item");
  if (!UUID_RE.test(item)) return bad();
  return plain(await rpc("order_qc_add", { p_item: item, p_label: s(fd, "label"), p_required: fd.get("required") === "on" }, "Đã thêm mục kiểm tra."));
}
export async function addRevisionAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const item = s(fd, "item");
  if (!UUID_RE.test(item)) return bad();
  return plain(await rpc("add_order_revision", { p_item: item, p_by: s(fd, "by"), p_content: s(fd, "content"), p_on: s(fd, "on") || null }, "Đã ghi nhận yêu cầu chỉnh sửa."));
}
export async function resolveRevisionAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), st = s(fd, "status");
  if (!UUID_RE.test(id) || !["in_progress", "done", "rejected"].includes(st)) return bad();
  return plain(await rpc("resolve_order_revision", { p_id: id, p_status: st, p_resolution: s(fd, "resolution") || null }, "Đã cập nhật yêu cầu chỉnh sửa."));
}
export async function deliveryAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const item = s(fd, "item");
  if (!UUID_RE.test(item)) return bad();
  return plain(await rpc("record_order_delivery", { p_item: item, p: { quantity: num(fd, "quantity"), method: s(fd, "method") || "link", url: s(fd, "url") || null, note: s(fd, "note") || null, file_id: uid(fd, "file"), delivered_on: s(fd, "on") || null } }, "Đã ghi nhận bàn giao."));
}
export async function rejectDeliveryAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id");
  if (!UUID_RE.test(id)) return bad();
  return plain(await rpc("reject_order_delivery", { p_id: id, p_reason: s(fd, "reason") }, "Đã hủy bàn giao."));
}
export async function acceptItemAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const item = s(fd, "item");
  if (!UUID_RE.test(item)) return bad();
  return plain(await rpc("accept_order_item", { p_item: item, p: { quantity: num(fd, "quantity"), confirmed_by_name: s(fd, "by"), accepted_on: s(fd, "on") || null, minutes_file_id: uid(fd, "minutes"), note: s(fd, "note") || null, subject: s(fd, "subject") || null } }, "Đã ghi nhận nghiệm thu (vào sổ nghiệm thu chung của hợp đồng)."));
}
