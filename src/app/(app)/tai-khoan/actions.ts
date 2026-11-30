"use server";
// Thao tác ghi của phân hệ Tài khoản. Mọi quyền và quy tắc nghiệp vụ nằm ở hàm CSDL (save_account, assign_accounts, …);
// lớp này chỉ gom dữ liệu biểu mẫu, ép kiểu và gọi bằng phiên đăng nhập của chính người dùng.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/account-ui";
import type { ActionResult } from "@/lib/types";

const TEXT = ["name", "short_name", "type", "segment", "industry_id", "tax_code", "billing_address", "shipping_address", "representative", "source_id", "province", "priority",
  "next_care_date", "owner_id", "note", "parent_account_id", "stage"] as const;
const NUMS = ["employee_count", "annual_revenue", "credit_limit"] as const;
const TAGS = ["phones", "emails", "websites"] as const;
const refresh = () => revalidatePath("/tai-khoan", "layout");

function splitTags(v: string): string[] {
  return v.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
}

/** Biểu mẫu tạo / sửa tài khoản. `__fields` liệt kê trường có trong biểu mẫu (trường vắng mặt không bị ghi đè). */
export async function saveAccountAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = String(fd.get("__id") ?? "");
  if (id && !UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const fields = new Set(String(fd.get("__fields") ?? "").split(",").filter(Boolean));
  const p: Record<string, unknown> = {};
  for (const k of TEXT) if (fields.has(k)) { const v = String(fd.get(k) ?? "").trim(); p[k] = v === "" ? null : v; }
  for (const k of NUMS) if (fields.has(k)) {
    const v = String(fd.get(k) ?? "").replace(/[,\s.]/g, "").trim();
    if (v !== "" && !/^\d+$/.test(v)) return { ok: false, error: `Giá trị "${k === "employee_count" ? "số nhân viên" : k === "credit_limit" ? "hạn mức tín dụng" : "doanh thu năm"}" phải là số nguyên không âm.` };
    p[k] = v === "" ? null : Number(v);
  }
  for (const k of TAGS) if (fields.has(k)) p[k] = splitTags(String(fd.get(k) ?? ""));
  if (fields.has("name") && !String(p.name ?? "").trim()) return { ok: false, error: "Nhập tên khách hàng." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_account", { p_id: id || null, p });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  if (!id) redirect(`/tai-khoan/${data as string}`);
  return { ok: true, message: "Đã lưu." };
}

export type BulkResult = { ok: true; message: string; skipped: { id: string; code: string | null; reason: string }[] } | { ok: false; error: string };

/** Thao tác hàng loạt trên các dòng đã chọn: giao người phụ trách / đổi giai đoạn / lưu trữ / khôi phục. */
export async function bulkAccountsAction(op: "assign" | "stage" | "archive" | "restore", ids: string[], arg: { owner?: string; stage?: string; note?: string } = {}): Promise<BulkResult> {
  await requireContext();
  const clean = [...new Set(ids)].filter((x) => UUID_RE.test(x));
  if (!clean.length) return { ok: false, error: "Chọn ít nhất một khách hàng." };
  if (clean.length > 500) return { ok: false, error: "Mỗi lần tối đa 500 khách hàng." };
  const supabase = await createSupabaseServerClient();
  let res;
  if (op === "assign") {
    if (!arg.owner || !UUID_RE.test(arg.owner)) return { ok: false, error: "Chọn nhân viên phụ trách." };
    res = await supabase.rpc("assign_accounts", { p_ids: clean, p_owner: arg.owner });
  } else if (op === "stage") {
    if (!arg.stage) return { ok: false, error: "Chọn giai đoạn." };
    res = await supabase.rpc("set_accounts_stage", { p_ids: clean, p_stage: arg.stage, p_note: arg.note?.trim() || null });
  } else if (op === "archive") {
    res = await supabase.rpc("archive_accounts", { p_ids: clean, p_reason: arg.note?.trim() || null });
  } else {
    res = await supabase.rpc("restore_accounts", { p_ids: clean });
  }
  if (res.error) return { ok: false, error: toUserMessage(res.error) };
  refresh();
  const d = res.data as Record<string, unknown>;
  const skipped = (Array.isArray(d.skipped) ? d.skipped : []) as { id: string; code: string | null; reason: string }[];
  const done = Number(d.updated ?? d.archived ?? d.restored ?? 0);
  const label = op === "assign" ? "đã giao" : op === "stage" ? "đã đổi giai đoạn" : op === "archive" ? "đã lưu trữ" : "đã khôi phục";
  const skipN = typeof d.skipped === "number" ? d.skipped : skipped.length;
  return { ok: true, message: `${label[0]!.toUpperCase()}${label.slice(1)} ${done} khách hàng${skipN ? `, bỏ qua ${skipN}` : ""}.`, skipped };
}

const PREF_KEYS = new Set(["account.columns", "account.kpis", "account.default_view"]);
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
  const params = String(fd.get("params") ?? "").replace(/^\?/, "").replace(/(^|&)(trang|chon|tab)=[^&]*/g, "").replace(/^&/, "");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_account_view", { p_name: String(fd.get("name") ?? ""), p_params: params, p_shared: fd.get("shared") === "on" });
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

export async function checkDuplicatesAction(p: { id?: string; name?: string; tax_code?: string; phones?: string; emails?: string }): Promise<{ id: string; code: string; name: string; why: string[] }[]> {
  await requireContext();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("account_duplicates", {
    p_id: p.id && UUID_RE.test(p.id) ? p.id : null,
    p: { name: p.name ?? "", tax_code: p.tax_code ?? "", phones: splitTags(p.phones ?? ""), emails: splitTags(p.emails ?? "") },
  });
  return (Array.isArray(data) ? data : []) as { id: string; code: string; name: string; why: string[] }[];
}

export async function logActivityAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const acc = String(fd.get("account") ?? "");
  if (!UUID_RE.test(acc)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const at = String(fd.get("occurred_at") ?? "").trim();
  const contact = String(fd.get("contact") ?? "");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("log_account_activity", {
    p_account: acc, p_kind: String(fd.get("kind") ?? ""), p_summary: String(fd.get("summary") ?? ""),
    p_occurred_at: at ? `${at}${at.length > 16 ? "" : ":00"}+07:00` : null, p_contact: UUID_RE.test(contact) ? contact : null,
  });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Đã ghi nhận tương tác." };
}

export async function saveContactAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const acc = String(fd.get("account") ?? "");
  const id = String(fd.get("id") ?? "");
  if (!UUID_RE.test(acc) || (id && !UUID_RE.test(id))) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_account_contact", {
    p_account: acc, p_id: id || null,
    p: { last_name: s("last_name"), first_name: s("first_name"), job_title: s("job_title"), department: s("department"), emails: splitTags(s("emails")), phones: splitTags(s("phones")),
         is_primary: fd.get("is_primary") === "on", is_decision_maker: fd.get("is_decision_maker") === "on", note: s("note") || null },
  });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Đã lưu người liên hệ." };
}

/** Tạo công việc / lịch hẹn gắn với khách hàng — dùng RPC save_task có sẵn (kiểm tra người nhận việc, nhắc việc). */
export async function createAccountTaskAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  const acc = String(fd.get("account") ?? "");
  if (!UUID_RE.test(acc)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const title = String(fd.get("title") ?? "").trim();
  if (!title) return { ok: false, error: "Nhập tiêu đề công việc." };
  const at = String(fd.get("scheduled_at") ?? "").trim();
  const assignee = String(fd.get("assignee") ?? "");
  const supabase = await createSupabaseServerClient();
  const { data: seen } = await supabase.from("accounts").select("id").eq("id", acc).maybeSingle();
  if (!seen) return { ok: false, error: "Không tìm thấy khách hàng." };
  const { error } = await supabase.rpc("save_task", {
    p_id: null, p_title: title, p_type: String(fd.get("task_type") ?? "to_do"), p_priority: String(fd.get("priority") ?? "normal"),
    p_scheduled_at: at ? `${at}${at.length > 16 ? "" : ":00"}+07:00` : null, p_content: String(fd.get("content") ?? "").trim() || null,
    p_related_type: "account", p_related_id: acc, p_assignees: [UUID_RE.test(assignee) ? assignee : ctx.user_id],
  });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  revalidatePath("/cong-viec", "layout");
  return { ok: true, message: "Đã tạo công việc." };
}

/** Tạo cơ hội kinh doanh cho khách hàng (đồng bộ với Sales Pipeline: cùng bảng opportunities). */
export async function createAccountOpportunityAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  const acc = String(fd.get("account") ?? "");
  if (!UUID_RE.test(acc)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const name = String(fd.get("name") ?? "").trim();
  if (!name) return { ok: false, error: "Nhập tên cơ hội." };
  const rev = String(fd.get("expected_revenue") ?? "").replace(/[,\s.]/g, "");
  if (rev && !/^\d+$/.test(rev)) return { ok: false, error: "Giá trị dự kiến phải là số không âm." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("opportunities").insert({
    org_id: ctx.org_id, name, account_id: acc, expected_revenue: rev ? Number(rev) : 0,
    expected_close_date: String(fd.get("expected_close_date") ?? "") || null, owner_id: ctx.user_id,
  }).select("id").single();
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  revalidatePath("/co-hoi", "layout");
  redirect(`/co-hoi/${data.id as string}`);
}

export async function saveScoreSettingsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const n = (k: string) => Number(String(fd.get(k) ?? "").replace(/[,\s]/g, ""));
  const weights: Record<string, number> = {};
  for (const k of ["revenue", "frequency", "payment", "debt", "interaction", "contract", "renewal"]) weights[k] = n(`w_${k}`);
  const thresholds: Record<string, number> = {};
  for (const k of ["vip", "strategic", "high_potential", "normal", "needs_care"]) thresholds[k] = n(`t_${k}`);
  if (Object.values({ ...weights, ...thresholds }).some((v) => !Number.isFinite(v))) return { ok: false, error: "Mọi trọng số và ngưỡng phải là số." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_score_settings", {
    p_weights: weights, p_thresholds: thresholds, p_revenue_target: n("revenue_target"), p_contract_target: n("contract_target"), p_stale_days: Math.round(n("stale_days")),
  });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Đã lưu cấu hình chấm điểm. Điểm được tính lại theo cấu hình mới." };
}
