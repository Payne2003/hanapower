"use server";
// Thao tác ghi của phân hệ Cơ hội. Quyền, điều kiện chuyển giai đoạn, phê duyệt và quy tắc nghiệp vụ nằm ở hàm CSDL; lớp này chỉ gom dữ liệu biểu mẫu,
// ép kiểu và gọi bằng phiên đăng nhập của chính người dùng.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/opp-ui";
import type { ActionResult } from "@/lib/types";

const refresh = () => { revalidatePath("/co-hoi", "layout"); revalidatePath("/tai-khoan", "layout"); revalidatePath("/lien-he", "layout"); revalidatePath("/bao-gia", "layout"); revalidatePath("/hop-dong", "layout"); };
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const uid = (v: string) => (UUID_RE.test(v) ? v : null);
const num = (v: string) => { const t = v.replace(/[,\s]/g, ""); return t === "" ? null : Number(t); };
const bad = (): ActionResult => ({ ok: false, error: "Yêu cầu không hợp lệ." });

async function rpc(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  return { ok: true, message: ok };
}

const TEXT = ["name", "account_id", "contact_id", "price_book_id", "owner_id", "opp_type", "source_id", "priority", "expected_close_date", "next_step", "next_step_date", "forecast", "current_situation", "needs", "solution", "goal", "problem", "scope",
  "duration_note", "commercial_terms", "payment_terms", "manager_note", "pipeline_id"] as const;
/** Biểu mẫu tạo / sửa cơ hội (trường vắng trong `__fields` không bị ghi đè; `__version` bật khóa chỉnh sửa đồng thời). */
export async function saveOppAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "__id");
  if (id && !UUID_RE.test(id)) return bad();
  const fields = new Set(s(fd, "__fields").split(",").filter(Boolean));
  const p: Record<string, unknown> = {};
  for (const k of TEXT) if (fields.has(k)) { const v = s(fd, k); p[k] = v === "" ? null : v; }
  for (const k of ["probability", "budget_amount"]) if (fields.has(k)) { const v = num(s(fd, k)); if (v !== null && !Number.isFinite(v)) return { ok: false, error: "Giá trị số không hợp lệ." }; p[k] = v; }
  for (const k of ["budget_verified", "need_verified"]) if (fields.has(k)) p[k] = fd.get(k) === "on";
  if (!id && !String(p.name ?? "").trim()) return { ok: false, error: "Nhập tên cơ hội." };
  const ver = s(fd, "__version");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_opportunity", { p_id: id || null, p, p_expected_version: id && ver ? Number(ver) : null });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  if (!id) redirect(`/co-hoi/${data as string}`);
  return { ok: true, message: "Đã lưu." };
}

/** Đổi giai đoạn (Kanban, danh sách, chi tiết): backend kiểm tra quyền, điều kiện vào / ra, trường bắt buộc, checklist và phê duyệt. */
export async function moveStageAction(id: string, stage: string, opts: { note?: string; version?: number; win?: Record<string, unknown>; loss?: Record<string, unknown> } = {}): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id) || !UUID_RE.test(stage)) return bad();
  return rpc("move_opportunity_stage", { p_id: id, p_stage: stage, p_note: opts.note?.trim() || null, p_expected_version: opts.version ?? null, p_win: opts.win ?? null, p_loss: opts.loss ?? null }, "Đã chuyển giai đoạn.");
}
export async function closeOppAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), stage = s(fd, "stage"), kind = s(fd, "kind");
  if (!UUID_RE.test(id) || !UUID_RE.test(stage)) return bad();
  if (kind === "won") {
    const agreed = num(s(fd, "agreed_value"));
    if (agreed !== null && !Number.isFinite(agreed)) return { ok: false, error: "Giá trị đã thống nhất không hợp lệ." };
    return moveStageAction(id, stage, { version: Number(s(fd, "version")) || undefined, win: { reason: s(fd, "reason"), handover: s(fd, "handover"), agreed_value: agreed, note: s(fd, "note"), competitor: s(fd, "competitor"), quote_id: s(fd, "quote_id") || null } });
  }
  return moveStageAction(id, stage, { version: Number(s(fd, "version")) || undefined, loss: { code: s(fd, "code"), note: s(fd, "note"), competitor: s(fd, "competitor") } });
}
export async function changeStageFormAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = s(fd, "id"), stage = s(fd, "stage");
  if (!UUID_RE.test(id) || !UUID_RE.test(stage)) return { ok: false, error: "Chọn giai đoạn." };
  return moveStageAction(id, stage, { note: s(fd, "note"), version: Number(s(fd, "version")) || undefined });
}

export type BulkResult = { ok: true; message: string; skipped: { id: string; code: string | null; reason: string }[] } | { ok: false; error: string };
export async function bulkOppAction(op: "move" | "assign" | "archive" | "restore" | "label_add" | "label_remove", ids: string[], arg: { stage?: string; owner?: string; label?: string; note?: string } = {}): Promise<BulkResult> {
  await requireContext();
  const clean = [...new Set(ids)].filter((x) => UUID_RE.test(x));
  if (!clean.length) return { ok: false, error: "Chọn ít nhất một cơ hội." };
  if (clean.length > 500) return { ok: false, error: "Mỗi lần tối đa 500 cơ hội." };
  const supabase = await createSupabaseServerClient();
  let res;
  if (op === "move") { if (!arg.stage || !UUID_RE.test(arg.stage)) return { ok: false, error: "Chọn giai đoạn." }; res = await supabase.rpc("move_opportunities", { p_ids: clean, p_stage: arg.stage, p_note: arg.note?.trim() || null }); }
  else if (op === "assign") { if (!arg.owner || !UUID_RE.test(arg.owner)) return { ok: false, error: "Chọn nhân viên phụ trách." }; res = await supabase.rpc("assign_opportunities", { p_ids: clean, p_owner: arg.owner }); }
  else if (op === "archive") res = await supabase.rpc("archive_opportunities", { p_ids: clean, p_reason: arg.note?.trim() || null });
  else if (op === "restore") res = await supabase.rpc("restore_opportunities", { p_ids: clean });
  else { if (!arg.label || !UUID_RE.test(arg.label)) return { ok: false, error: "Chọn nhãn." }; res = await supabase.rpc("label_opportunities", { p_ids: clean, p_label: arg.label, p_add: op === "label_add" }); }
  if (res.error) return { ok: false, error: toUserMessage(res.error) };
  refresh();
  const d = res.data as { updated?: number; skipped?: { id: string; code: string | null; reason: string }[] };
  const skipped = Array.isArray(d.skipped) ? d.skipped : [];
  const word = { move: "Đã chuyển giai đoạn", assign: "Đã giao", archive: "Đã lưu trữ", restore: "Đã khôi phục", label_add: "Đã gắn nhãn cho", label_remove: "Đã bỏ nhãn của" }[op];
  return { ok: true, message: `${word} ${d.updated ?? 0} cơ hội${skipped.length ? `, bỏ qua ${skipped.length}` : ""}.`, skipped };
}

/** Sửa nhanh một ô trên bảng. Quy tắc kiểm tra như khi sửa trong biểu mẫu. */
export async function quickEditOppAction(id: string, field: "priority" | "expected_close_date" | "next_step" | "probability" | "forecast", value: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return bad();
  const v = field === "probability" ? num(value) : value.trim() || null;
  if (field === "probability" && (v === null || !Number.isFinite(v as number))) return { ok: false, error: "Xác suất phải là số từ 0 đến 100." };
  return rpc("save_opportunity", { p_id: id, p: { [field]: v } }, "Đã cập nhật.");
}

const PREF_KEYS = new Set(["opp.columns", "opp.kpis", "opp.default_view"]);
export async function setPrefAction(key: string, value: unknown): Promise<ActionResult> {
  await requireContext();
  if (!PREF_KEYS.has(key)) return { ok: false, error: "Cấu hình không hợp lệ." };
  return rpc("set_pref", { p_key: key, p_value: value ?? null }, "Đã lưu cấu hình.");
}
export async function saveViewAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const params = s(fd, "params").replace(/^\?/, "").replace(/(^|&)(trang|chon|tab)=[^&]*/g, "").replace(/^&/, "");
  return rpc("save_opportunity_view", { p_name: s(fd, "name"), p_params: params, p_shared: fd.get("shared") === "on" }, "Đã lưu góc nhìn.");
}
export async function deleteViewAction(id: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(id)) return bad(); return rpc("delete_view", { p_id: id }, "Đã xóa."); }

export async function saveLineAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  const p: Record<string, unknown> = {};
  const product = s(fd, "product_id");
  if (fd.has("product_id")) p.product_id = product || null;
  for (const k of ["description", "unit", "note"]) if (fd.has(k)) p[k] = s(fd, k) || null;
  for (const k of ["quantity", "unit_price", "discount_percent", "fee_percent", "tax_percent", "unit_cost"]) if (fd.has(k) && s(fd, k) !== "") { const v = num(s(fd, k)); if (v === null || !Number.isFinite(v)) return { ok: false, error: "Giá trị số không hợp lệ." }; p[k] = v; }
  p.is_optional = fd.get("is_optional") === "on"; p.recurring = fd.get("recurring") === "on";
  return rpc("save_opportunity_line", { p_opp: opp, p_id: uid(s(fd, "id")), p }, "Đã lưu dòng sản phẩm / dịch vụ.");
}
export async function saveCostAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp")); const amt = num(s(fd, "amount"));
  if (!opp || amt === null || !Number.isFinite(amt)) return { ok: false, error: "Nhập số tiền hợp lệ." };
  return rpc("save_opportunity_cost", { p_opp: opp, p_id: null, p: { category: s(fd, "category"), basis: s(fd, "basis") || "estimate", amount: amt, note: s(fd, "note") } }, "Đã lưu chi phí.");
}
export async function saveMemberAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp")), user = uid(s(fd, "user"));
  if (!opp || !user) return { ok: false, error: "Chọn thành viên." };
  return rpc("save_opportunity_member", { p_opp: opp, p_user: user, p_role: s(fd, "role"), p_resp: s(fd, "responsibility") || null }, "Đã thêm vào Deal Room.");
}
export async function saveCompetitorAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  const price = num(s(fd, "verified_price"));
  const p: Record<string, unknown> = { name: s(fd, "name"), account_id: s(fd, "account_id") || null, product: s(fd, "product"), verified_price: price, strengths: s(fd, "strengths"), weaknesses: s(fd, "weaknesses"),
    our_advantage: s(fd, "our_advantage"), risk_level: s(fd, "risk_level") || "medium", customer_feedback: s(fd, "customer_feedback"), source: s(fd, "source"), strategy: s(fd, "strategy") };
  return rpc("save_opportunity_competitor", { p_opp: opp, p_id: uid(s(fd, "id")), p }, "Đã lưu thông tin đối thủ.");
}
export async function addChecklistAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  return rpc("add_checklist_item", { p_opp: opp, p_label: s(fd, "label"), p_required: fd.get("required") === "on" }, "Đã thêm mục checklist.");
}
export async function requestApprovalAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  return rpc("request_opportunity_approval", { p_opp: opp, p_kind: s(fd, "kind"), p_reason: s(fd, "reason") || null }, "Đã gửi yêu cầu phê duyệt.");
}
export async function logOppActivityAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  const at = s(fd, "occurred_at");
  return rpc("log_opportunity_activity", { p_opp: opp, p_kind: s(fd, "kind"), p_summary: s(fd, "summary"), p_occurred_at: at ? `${at}${at.length > 16 ? "" : ":00"}+07:00` : null, p_direction: s(fd, "direction") || null,
    p_result: s(fd, "result") || null, p_follow_up: s(fd, "follow_up") || null }, "Đã ghi nhận tương tác.");
}
export async function createOppTaskAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  const title = s(fd, "title");
  if (!title) return { ok: false, error: "Nhập tiêu đề công việc." };
  const at = s(fd, "scheduled_at"), who = s(fd, "assignee");
  const supabase = await createSupabaseServerClient();
  const { data: seen } = await supabase.from("opportunities").select("id").eq("id", opp).maybeSingle();
  if (!seen) return { ok: false, error: "Không tìm thấy cơ hội." };
  const { error } = await supabase.rpc("save_task", { p_id: null, p_title: title, p_type: s(fd, "task_type") || "to_do", p_priority: s(fd, "priority") || "normal", p_scheduled_at: at ? `${at}${at.length > 16 ? "" : ":00"}+07:00` : null,
    p_content: s(fd, "content") || null, p_related_type: "opportunity", p_related_id: opp, p_assignees: [UUID_RE.test(who) ? who : ctx.user_id] });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh(); revalidatePath("/cong-viec", "layout");
  return { ok: true, message: "Đã tạo công việc." };
}
export async function assignOneOppAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp")), owner = uid(s(fd, "owner"));
  if (!opp || !owner) return { ok: false, error: "Chọn nhân viên phụ trách." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("assign_opportunities", { p_ids: [opp], p_owner: owner });
  if (error) return { ok: false, error: toUserMessage(error) };
  const sk = ((data as { skipped?: { reason: string }[] }).skipped ?? [])[0];
  if (sk) return { ok: false, error: sk.reason };
  refresh();
  return { ok: true, message: "Đã chuyển người phụ trách." };
}
export async function createQuoteAction(oppId: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(oppId)) return bad();
  const supabase = await createSupabaseServerClient();
  // Đã có báo giá cho cơ hội: mở bản nháp đang có, hoặc tạo PHIÊN BẢN MỚI từ bản mới nhất (không tạo báo giá gốc thứ hai chồng chéo)
  const { data: latest } = await supabase.from("quotes").select("id, status, root_id, version").eq("opportunity_id", oppId).is("deleted_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (latest) {
    if (latest.status === "draft") redirect(`/bao-gia/${latest.id as string}`);
    if (["approved", "sent", "negotiating", "rejected", "expired"].includes(latest.status as string)) {
      const { data: v, error: ve } = await supabase.rpc("revise_quote", { p_id: latest.id as string, p_reason: "Tạo từ cơ hội" });
      if (ve) return { ok: false, error: toUserMessage(ve) };
      refresh();
      redirect(`/bao-gia/${v as string}`);
    }
  }
  const { data, error } = await supabase.rpc("create_quote", { p_opportunity: oppId });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  redirect(`/bao-gia/${data as string}`);
}
export async function createContractAction(quoteId: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(quoteId)) return bad();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_contract", { p_quote: quoteId });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh();
  redirect(`/hop-dong/${data as string}`);
}
export async function convertProjectAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const opp = uid(s(fd, "opp"));
  if (!opp) return bad();
  const milestones: { name: string; amount: number; due_date: string | null }[] = [];
  for (let i = 0; i < 6; i++) { const n = s(fd, `ms_name_${i}`); if (!n) continue; const a = num(s(fd, `ms_amount_${i}`)); if (a === null || !Number.isFinite(a)) return { ok: false, error: "Số tiền mốc thanh toán không hợp lệ." }; milestones.push({ name: n, amount: a, due_date: s(fd, `ms_due_${i}`) || null }); }
  const tasks = s(fd, "tasks").split("\n").map((x) => x.trim()).filter(Boolean);
  const p: Record<string, unknown> = { name: s(fd, "name"), manager_id: s(fd, "manager") || null, start: s(fd, "start") || null, end: s(fd, "end") || null, description: s(fd, "description") };
  if (milestones.length) p.milestones = milestones;
  if (tasks.length) p.tasks = tasks;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("convert_opportunity_to_project", { p_opp: opp, p });
  if (error) return { ok: false, error: toUserMessage(error) };
  refresh(); revalidatePath("/du-an", "layout");
  redirect(`/du-an/${(data as { project_id: string }).project_id}`);
}

export async function saveSettingsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const W = ["activity", "stage_age", "close_date", "next_step", "decision_maker", "budget", "need", "checklist", "quote", "response", "slip", "competitor", "approval", "finance"];
  const w: Record<string, number> = {}; for (const k of W) w[k] = Number(s(fd, `w_${k}`));
  const t = { healthy: Number(s(fd, "t_healthy")), progressing: Number(s(fd, "t_progressing")), watch: Number(s(fd, "t_watch")), risk: Number(s(fd, "t_risk")) };
  const levels: { above: number; level: number }[] = [];
  for (let i = 0; i < 3; i++) { const a = s(fd, `d_above_${i}`); if (a !== "") levels.push({ above: Number(a), level: i + 1 }); }
  const n = (k: string) => Number(s(fd, k).replace(/[,\s]/g, ""));
  const all = [...Object.values(w), ...Object.values(t), ...levels.map((l) => l.above), n("stale_days"), n("near_close_days"), n("min_margin_pct"), n("big_deal_value")];
  if (all.some((v) => !Number.isFinite(v))) return { ok: false, error: "Mọi trọng số, ngưỡng và giá trị phải là số." };
  return rpc("save_opportunity_settings", { p: { health_weights: w, health_thresholds: t, discount_levels: levels, stale_days: Math.round(n("stale_days")), near_close_days: Math.round(n("near_close_days")), min_margin_pct: n("min_margin_pct"), big_deal_value: n("big_deal_value") } }, "Đã lưu cấu hình. Điểm sức khỏe được tính lại theo cấu hình mới.");
}
export async function saveStageAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const id = uid(s(fd, "id"));
  if (!id) return bad();
  const checklist = s(fd, "checklist").split("\n").map((x) => x.trim()).filter(Boolean).map((line, i) => ({ key: `c${i + 1}`, label: line.replace(/^\*\s*/, ""), required: line.startsWith("*") }));
  const playbook = { goal: s(fd, "pb_goal"), questions: s(fd, "pb_questions").split("\n").map((x) => x.trim()).filter(Boolean), documents: s(fd, "pb_documents").split("\n").map((x) => x.trim()).filter(Boolean), owner_role: s(fd, "pb_owner"),
    completion: s(fd, "pb_completion"), exit_criteria: s(fd, "pb_exit"), note_template: s(fd, "pb_note"), email_template: s(fd, "pb_email"), objections: s(fd, "pb_objections").split("\n").map((x) => x.trim()).filter(Boolean), next_action: s(fd, "pb_next") };
  const p: Record<string, unknown> = { name: s(fd, "name"), color: s(fd, "color") || undefined, default_probability: num(s(fd, "default_probability")), expected_days: s(fd, "expected_days") === "" ? null : num(s(fd, "expected_days")),
    forecast_category: s(fd, "forecast_category") || undefined, required_fields: fd.getAll("required_fields").map(String), checklist, entry_perm: s(fd, "entry_perm") || null, requires_approval: fd.get("requires_approval") === "on", expects_quote: fd.get("expects_quote") === "on",
    playbook, automation: s(fd, "automation") || null, is_active: fd.get("is_active") === "on", position: num(s(fd, "position")) ?? undefined };
  return rpc("save_pipeline_stage", { p_id: id, p }, "Đã lưu giai đoạn.");
}
export async function addStageAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const pipe = uid(s(fd, "pipeline"));
  if (!pipe) return bad();
  return rpc("save_pipeline_stage", { p_id: null, p: { pipeline_id: pipe, name: s(fd, "name"), kind: "open", base_stage: s(fd, "base_stage") || "needs_analysis", color: s(fd, "color") || "#8a8f98", default_probability: num(s(fd, "default_probability")) ?? 20 } }, "Đã thêm giai đoạn.");
}
export async function savePipelineAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  return rpc("save_pipeline", { p_id: uid(s(fd, "id")), p_name: s(fd, "name"), p_kind: s(fd, "kind") || "general", p_description: s(fd, "description") || null, p_active: fd.get("active") !== null ? fd.get("active") === "on" : true, p_clone_from: uid(s(fd, "clone_from")) }, "Đã lưu quy trình.");
}

export async function snapshotAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> { await requireContext(); return rpc("take_forecast_snapshot", { p_label: s(fd, "label") || null }, "Đã chụp snapshot dự báo."); }
export async function adjustForecastAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const amt = num(s(fd, "amount"));
  if (amt === null || !Number.isFinite(amt)) return { ok: false, error: "Nhập số tiền điều chỉnh." };
  return rpc("save_forecast_adjustment", { p_scope_type: "org", p_scope_id: null, p_period: s(fd, "period") || "month", p_start: s(fd, "start") || null, p_amount: amt, p_category: s(fd, "category") || "commit", p_reason: s(fd, "reason") }, "Đã ghi điều chỉnh dự báo.");
}
export async function saveTargetAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const amt = num(s(fd, "amount"));
  if (amt === null || !Number.isFinite(amt)) return { ok: false, error: "Nhập chỉ tiêu hợp lệ." };
  const scope = s(fd, "scope") || "org";
  return rpc("save_sales_target", { p_scope_type: scope, p_scope_id: scope === "org" ? null : uid(s(fd, "scope_id")), p_period: s(fd, "period") || "month", p_start: s(fd, "start") || null, p_amount: amt, p_note: s(fd, "note") || null }, "Đã lưu chỉ tiêu.");
}
export async function saveCommissionRuleAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const kind = s(fd, "kind");
  const params: Record<string, unknown> = {};
  if (kind === "tiered") params.tiers = s(fd, "tiers").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [f, p] = l.split(/[:;,\s]+/); return { from: Number(f), pct: Number(p) }; });
  else { params.pct = Number(s(fd, "pct")); if (kind === "product") params.category_id = s(fd, "category_id"); }
  return rpc("save_commission_rule", { p_id: null, p_name: s(fd, "name"), p_kind: kind, p_params: params, p_pay_condition: s(fd, "pay_condition") || "contract_active", p_active: true }, "Đã lưu quy tắc hoa hồng.");
}
export async function generateCommissionsAction(oppId: string): Promise<ActionResult> { await requireContext(); if (!UUID_RE.test(oppId)) return bad(); return rpc("generate_commissions", { p_opp: oppId, p_splits: null }, "Đã tính hoa hồng."); }
export async function runOppAutomationsAction(): Promise<ActionResult> { await requireContext(); return rpc("run_opportunity_automations", { p_force: true }, "Đã chạy các quy tắc đang bật."); }
export async function saveOppRuleAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const params: Record<string, number> = {};
  for (const k of ["days", "hours", "min_pct"]) if (s(fd, k) !== "") params[k] = Number(s(fd, k));
  return rpc("save_opp_automation_rule", { p_kind: s(fd, "kind"), p_enabled: fd.get("enabled") === "on", p_params: params, p_recipients: s(fd, "recipients") || "owner" }, "Đã lưu quy tắc.");
}
