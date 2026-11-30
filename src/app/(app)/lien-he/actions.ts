"use server";
// Thao tác ghi của phân hệ Liên hệ. Quyền và quy tắc nghiệp vụ nằm ở hàm CSDL (save_contact, merge_contacts, …);
// lớp này chỉ gom dữ liệu biểu mẫu, ép kiểu và gọi bằng phiên đăng nhập của chính người dùng.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/contact-ui";
import type { ActionResult } from "@/lib/types";

const refresh = () => { revalidatePath("/lien-he", "layout"); revalidatePath("/tai-khoan", "layout"); };
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const tags = (v: string) => v.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const uid = (v: string) => (UUID_RE.test(v) ? v : null);

const TEXT = ["salutation", "first_name", "last_name", "nickname", "account_id", "job_title", "department", "management_level", "preferred_channel", "work_address", "province", "source_id", "owner_id",
  "influence", "influence_source", "priority", "next_care_date", "consent_status", "consent_source", "date_of_birth", "note", "status"] as const;
const BOOLS = ["influence_verified", "do_not_contact", "do_not_call", "is_primary", "is_decision_maker"] as const;

/** Biểu mẫu tạo / sửa liên hệ. `__fields` liệt kê trường có trong biểu mẫu (trường vắng không bị ghi đè). */
export async function saveContactAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "__id");
  if (id && !UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const fields = new Set(s(fd, "__fields").split(",").filter(Boolean));
  const p: Record<string, unknown> = {};
  for (const k of TEXT) if (fields.has(k)) { const v = s(fd, k); p[k] = v === "" ? null : v; }
  for (const k of BOOLS) if (fields.has(k)) p[k] = fd.get(k) === "on";
  for (const k of ["phones", "emails"] as const) if (fields.has(k)) p[k] = tags(s(fd, k));
  if (fields.has("first_name") && p.first_name === null) p.first_name = "";
  if (fields.has("last_name") && !String(p.last_name ?? "").trim()) return { ok: false, error: "Nhập họ tên liên hệ." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_contact", { p_id: id || null, p });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  if (!id) redirect(`/lien-he/${data as string}`);
  return { ok: true, message: "Đã lưu." };
}

export type BulkResult = { ok: true; message: string; skipped: { id: string; code: string | null; reason: string }[] } | { ok: false; error: string };
/** Thao tác hàng loạt: giao người phụ trách / đổi trạng thái / thêm-bỏ nhãn / lưu trữ / khôi phục. */
export async function bulkContactsAction(op: "assign" | "status" | "archive" | "restore" | "label_add" | "label_remove", ids: string[], arg: { owner?: string; status?: string; note?: string; label?: string } = {}): Promise<BulkResult> {
  await requireContext();
  const clean = [...new Set(ids)].filter((x) => UUID_RE.test(x));
  if (!clean.length) return { ok: false, error: "Chọn ít nhất một liên hệ." };
  if (clean.length > 500) return { ok: false, error: "Mỗi lần tối đa 500 liên hệ." };
  const supabase = await createSupabaseServerClient();
  let res;
  if (op === "assign") { if (!arg.owner || !UUID_RE.test(arg.owner)) return { ok: false, error: "Chọn nhân viên phụ trách." }; res = await supabase.rpc("assign_contacts", { p_ids: clean, p_owner: arg.owner }); }
  else if (op === "status") { if (!arg.status) return { ok: false, error: "Chọn trạng thái." }; res = await supabase.rpc("set_contacts_status", { p_ids: clean, p_status: arg.status, p_note: arg.note?.trim() || null }); }
  else if (op === "archive") res = await supabase.rpc("archive_contacts", { p_ids: clean, p_reason: arg.note?.trim() || null });
  else if (op === "restore") res = await supabase.rpc("restore_contacts", { p_ids: clean });
  else { if (!arg.label || !UUID_RE.test(arg.label)) return { ok: false, error: "Chọn nhãn." }; res = await supabase.rpc("label_contacts", { p_ids: clean, p_label: arg.label, p_add: op === "label_add" }); }
  if (res.error) return { ok: false, error: toUserMessage(res.error) };
  refresh();
  const d = res.data as Record<string, unknown>;
  const skipped = (Array.isArray(d.skipped) ? d.skipped : []) as { id: string; code: string | null; reason: string }[];
  const done = Number(d.updated ?? d.archived ?? d.restored ?? 0);
  const label = { assign: "đã giao", status: "đã đổi trạng thái", archive: "đã lưu trữ", restore: "đã khôi phục", label_add: "đã gắn nhãn cho", label_remove: "đã bỏ nhãn của" }[op];
  const skipN = typeof d.skipped === "number" ? d.skipped : skipped.length;
  return { ok: true, message: `${label[0]!.toUpperCase()}${label.slice(1)} ${done} liên hệ${skipN ? `, bỏ qua ${skipN}` : ""}.`, skipped };
}

/** Sửa nhanh một ô trên bảng (trạng thái / mức ưu tiên). Quyền và quy tắc kiểm tra tại CSDL như khi sửa trong biểu mẫu. */
export async function quickEditContactAction(id: string, field: "status" | "priority", value: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const supabase = await createSupabaseServerClient();
  const { error } = field === "status" ? await supabase.rpc("set_contact_status", { p_id: id, p_status: value, p_note: null }) : await supabase.rpc("save_contact", { p_id: id, p: { priority: value } });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true };
}

const PREF_KEYS =new Set(["contact.columns", "contact.kpis", "contact.default_view"]);
export async function setPrefAction(key: string, value: unknown): Promise<ActionResult> {
  await requireContext();
  if (!PREF_KEYS.has(key)) return { ok: false, error: "Cấu hình không hợp lệ." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_pref", { p_key: key, p_value: value ?? null });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Đã lưu cấu hình." };
}
export async function saveViewAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const params = s(fd, "params").replace(/^\?/, "").replace(/(^|&)(trang|chon|tab)=[^&]*/g, "").replace(/^&/, "");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_contact_view", { p_name: s(fd, "name"), p_params: params, p_shared: fd.get("shared") === "on" });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Đã lưu góc nhìn." };
}
export async function deleteViewAction(id: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_view", { p_id: id });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true };
}
export async function checkDuplicatesAction(p: { id?: string; first_name?: string; last_name?: string; phones?: string; emails?: string }): Promise<{ id: string; code: string; name: string; account: string | null; why: string[] }[]> {
  await requireContext();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("contact_duplicates", { p_id: p.id && UUID_RE.test(p.id) ? p.id : null, p: { first_name: p.first_name ?? "", last_name: p.last_name ?? "", phones: tags(p.phones ?? ""), emails: tags(p.emails ?? "") } });
  return (Array.isArray(data) ? data : []) as { id: string; code: string; name: string; account: string | null; why: string[] }[];
}

async function rpcResult(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: ok };
}

export async function logActivityAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const c = uid(s(fd, "contact"));
  if (!c) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const at = s(fd, "occurred_at");
  return rpcResult("log_contact_activity", {
    p_contact: c, p_kind: s(fd, "kind"), p_summary: s(fd, "summary"), p_occurred_at: at ? `${at}${at.length > 16 ? "" : ":00"}+07:00` : null,
    p_direction: s(fd, "direction") || null, p_result: s(fd, "result") || null, p_follow_up: s(fd, "follow_up") || null, p_opp: uid(s(fd, "opportunity")),
  }, "Đã ghi nhận tương tác.");
}
export async function saveTicketAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = uid(s(fd, "id"));
  const p: Record<string, unknown> = {};
  for (const k of ["contact_id", "account_id", "kind", "subject", "description", "priority", "status", "assignee_id", "resolution", "next_care_date"]) if (fd.has(k)) p[k] = s(fd, k) || null;
  if (fd.has("satisfaction")) p.satisfaction = s(fd, "satisfaction") || null;
  return rpcResult("save_ticket", { p_id: id, p }, id ? "Đã cập nhật yêu cầu." : "Đã tạo yêu cầu hỗ trợ.");
}
export async function saveRelationshipAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const a = uid(s(fd, "from")), b = uid(s(fd, "to"));
  if (!a || !b) return { ok: false, error: "Chọn liên hệ liên quan." };
  return rpcResult("save_relationship", { p_from: a, p_to: b, p_kind: s(fd, "kind"), p_verified: fd.get("verified") === "on", p_source: s(fd, "source") || null, p_note: s(fd, "note") || null }, "Đã lưu quan hệ.");
}
export async function deleteRelationshipAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("delete_relationship", { p_id: id }, "Đã xóa quan hệ."); }
export async function setCommitteeAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const o = uid(s(fd, "opportunity")), c = uid(s(fd, "contact"));
  if (!o || !c) return { ok: false, error: "Chọn cơ hội." };
  return rpcResult("set_opportunity_contact", { p_opp: o, p_contact: c, p_role: s(fd, "role"), p_influence: s(fd, "influence") || "unknown", p_verified: fd.get("verified") === "on", p_source: s(fd, "source") || null, p_note: s(fd, "note") || null }, "Đã lưu vai trò trong cơ hội.");
}
export async function removeCommitteeAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("remove_opportunity_contact", { p_id: id }, "Đã bỏ vai trò."); }
export async function addDocRoleAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const [type, doc] = s(fd, "doc").split(":");
  const c = uid(s(fd, "contact"));
  if (!type || !doc || !uid(doc) || !c) return { ok: false, error: "Chọn chứng từ." };
  return rpcResult("add_document_contact", { p_type: type, p_doc: doc, p_contact: c, p_role: s(fd, "role") }, "Đã gán vai trò trên chứng từ.");
}
export async function removeDocRoleAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("remove_document_contact", { p_id: id }, "Đã bỏ vai trò."); }
export async function addProjectRoleAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const p = uid(s(fd, "project")), c = uid(s(fd, "contact"));
  if (!p || !c) return { ok: false, error: "Chọn dự án." };
  return rpcResult("add_project_contact", { p_project: p, p_contact: c, p_role: s(fd, "role"), p_note: s(fd, "note") || null }, "Đã thêm liên hệ vào dự án.");
}
export async function removeProjectRoleAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("remove_project_contact", { p_id: id }, "Đã bỏ liên hệ khỏi dự án."); }
export async function saveAffiliationAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const c = uid(s(fd, "contact")), a = uid(s(fd, "account"));
  if (!c || !a) return { ok: false, error: "Chọn công ty." };
  return rpcResult("save_affiliation", { p_contact: c, p_account: a, p_title: s(fd, "title"), p_dept: s(fd, "department"), p_started: s(fd, "started") || null, p_ended: s(fd, "ended") || null, p_manager: uid(s(fd, "manager")) }, "Đã thêm vai trò đã kết thúc.");
}
export async function deleteAffiliationAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("delete_affiliation", { p_id: id }, "Đã xóa."); }
export async function deleteFileAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("delete_crm_file", { p_id: id }, "Đã xóa tệp."); }
export async function setStatusAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const c = uid(s(fd, "contact"));
  if (!c) return { ok: false, error: "Yêu cầu không hợp lệ." };
  return rpcResult("set_contact_status", { p_id: c, p_status: s(fd, "status"), p_note: s(fd, "note") || null }, "Đã đổi trạng thái.");
}
export async function assignOneAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const c = uid(s(fd, "contact")), o = uid(s(fd, "owner"));
  if (!c || !o) return { ok: false, error: "Chọn nhân viên phụ trách." };
  return rpcResult("assign_contacts", { p_ids: [c], p_owner: o }, "Đã chuyển người phụ trách.");
}

/** Tạo công việc / lịch hẹn gắn với liên hệ — dùng RPC save_task có sẵn (kiểm tra người nhận việc, nhắc việc). */
export async function createContactTaskAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  const c = uid(s(fd, "contact"));
  if (!c) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const title = s(fd, "title");
  if (!title) return { ok: false, error: "Nhập tiêu đề công việc." };
  const at = s(fd, "scheduled_at"), who = s(fd, "assignee");
  const supabase = await createSupabaseServerClient();
  const { data: seen } = await supabase.from("contacts").select("id").eq("id", c).maybeSingle();
  if (!seen) return { ok: false, error: "Không tìm thấy liên hệ." };
  const { error } = await supabase.rpc("save_task", {
    p_id: null, p_title: title, p_type: s(fd, "task_type") || "to_do", p_priority: s(fd, "priority") || "normal", p_scheduled_at: at ? `${at}${at.length > 16 ? "" : ":00"}+07:00` : null,
    p_content: s(fd, "content") || null, p_related_type: "contact", p_related_id: c, p_assignees: [UUID_RE.test(who) ? who : ctx.user_id],
  });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh(); revalidatePath("/cong-viec", "layout");
  return { ok: true, message: "Đã tạo công việc." };
}
/** Tạo cơ hội cho liên hệ (cùng bảng opportunities nên đồng bộ Sales Pipeline và Customer 360). Yêu cầu liên hệ có công ty. */
export async function createContactOpportunityAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  const c = uid(s(fd, "contact"));
  if (!c) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const name = s(fd, "name");
  if (!name) return { ok: false, error: "Nhập tên cơ hội." };
  const rev = s(fd, "expected_revenue").replace(/[,\s.]/g, "");
  if (rev && !/^\d+$/.test(rev)) return { ok: false, error: "Giá trị dự kiến phải là số không âm." };
  const supabase = await createSupabaseServerClient();
  const { data: ct } = await supabase.from("contacts").select("account_id").eq("id", c).maybeSingle();
  if (!ct) return { ok: false, error: "Không tìm thấy liên hệ." };
  if (!ct.account_id) return { ok: false, error: "Liên hệ chưa gắn công ty — gắn công ty trước khi tạo cơ hội." };
  const { data, error } = await supabase.from("opportunities").insert({ org_id: ctx.org_id, name, account_id: ct.account_id, contact_id: c, expected_revenue: rev ? Number(rev) : 0, expected_close_date: s(fd, "expected_close_date") || null, owner_id: ctx.user_id }).select("id").single();
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh(); revalidatePath("/co-hoi", "layout");
  redirect(`/co-hoi/${data.id as string}`);
}

export async function saveLabelAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> { await requireContext(); return rpcResult("save_contact_label", { p_id: uid(s(fd, "id")), p_name: s(fd, "name"), p_color: s(fd, "color") || "#0f6b3f" }, "Đã lưu nhãn."); }
export async function deleteLabelAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("delete_contact_label", { p_id: id }, "Đã xóa nhãn."); }

export async function saveContactScoreSettingsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const n = (k: string) => Number(s(fd, k).replace(/[,\s]/g, ""));
  const w: Record<string, number> = {}; for (const k of ["frequency", "recency", "response", "satisfaction", "project", "opportunity", "completeness"]) w[k] = n(`w_${k}`);
  const iw: Record<string, number> = { role: n("iw_role"), influence: n("iw_influence") };
  const th: Record<string, number> = { inf_high: n("t_inf_high"), eng_high: n("t_eng_high"), eng_low: n("t_eng_low") };
  if (Object.values({ ...w, ...iw, ...th }).some((v) => !Number.isFinite(v))) return { ok: false, error: "Mọi trọng số và ngưỡng phải là số." };
  return rpcResult("save_contact_score_settings", { p_weights: w, p_influence_weights: iw, p_thresholds: th, p_stale_days: Math.round(n("stale_days")), p_lost_days: Math.round(n("lost_days")) }, "Đã lưu cấu hình chấm điểm. Điểm được tính lại theo cấu hình mới.");
}
export async function saveAutomationRuleAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const params: Record<string, number> = {};
  for (const k of ["days", "hours", "min_pct"]) if (s(fd, k) !== "") params[k] = Number(s(fd, k));
  return rpcResult("save_automation_rule", { p_kind: s(fd, "kind"), p_enabled: fd.get("enabled") === "on", p_params: params, p_recipients: s(fd, "recipients") || "owner" }, "Đã lưu quy tắc.");
}
export async function runAutomationsAction(): Promise<ActionResult> { await requireContext(); return rpcResult("run_contact_automations", { p_force: true }, "Đã chạy các quy tắc đang bật."); }

export async function dismissDupAction(a: string, b: string, decision: "not_duplicate" | "keep_both", note?: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(a) || !UUID_RE.test(b)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  return rpcResult("dismiss_contact_dup", { p_a: a, p_b: b, p_decision: decision, p_note: note ?? null }, decision === "keep_both" ? "Đã giữ cả hai hồ sơ." : "Đã xác nhận không trùng.");
}
export async function mergeContactsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const keep = uid(s(fd, "keep")), rem = uid(s(fd, "remove"));
  if (!keep || !rem) return { ok: false, error: "Yêu cầu không hợp lệ." };
  if (fd.get("confirm") !== "on") return { ok: false, error: "Tick xác nhận đã xem trước ảnh hưởng trước khi gộp." };
  const picks: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("pick_") && typeof v === "string") picks[k.slice(5)] = v;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("merge_contacts", { p_keep: keep, p_remove: rem, p_picks: picks });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  redirect(`/lien-he/${keep}`);
}
export async function restoreMergeAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." }; return rpcResult("restore_contact_merge", { p_merge: id }, "Đã khôi phục hai hồ sơ như trước khi gộp."); }
