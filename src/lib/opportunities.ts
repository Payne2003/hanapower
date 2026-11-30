import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { COL_KEYS, DEFAULT_COLS, DEFAULT_KPIS, DISPLAYS, KPIS, QUICK_KEYS, UUID_RE, type BoardStage, type ColKey, type Display, type OppDetail, type OppKpis, type OppList } from "@/lib/opp-ui";

// Truy vấn Cơ hội: lọc / tìm không dấu / sắp xếp / phân trang / KPI / điểm sức khỏe chạy ở CSDL (opportunity_list, opportunity_kpis, opportunity_detail).
export type OppQuery = {
  q: string; view: string; stages: string[]; kind: string; pipeline: string; type: string; source: string; account: string; contact: string; industry: string; owner: string; dept: string; product: string; category: string;
  priority: string; forecast: string; health: string; label: string; valueMin: string; valueMax: string; profitMin: string; profitMax: string; probMin: string; probMax: string;
  closeFrom: string; closeTo: string; closedFrom: string; closedTo: string; createdFrom: string; createdTo: string; activityFrom: string; activityTo: string;
  overdue: boolean; stale: boolean; noQuote: boolean; noDm: boolean; needsApproval: boolean; near: boolean;
  mode: "and" | "or"; archived: boolean; display: Display; sort: string; dir: "asc" | "desc"; page: number; size: number; cols: ColKey[]; colsExplicit: boolean; kFrom: string; kTo: string;
};
type SP = Record<string, string | undefined>;
const SORTS = ["name", "code", "account", "stage", "owner", "value", "probability", "weighted", "close", "closed", "days_in_stage", "cycle", "priority", "health", "activity", "created", "updated", "margin", "profit", "quotes"];
const num = (v: string | undefined) => (v && /^\d{1,15}$/.test(v) ? v : "");
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const uuid = (v: string | undefined) => (v && UUID_RE.test(v) ? v : "");
const SIZES = [10, 20, 50, 100];

export function parseOppQuery(sp: SP, meId: string, defaultCols: ColKey[] = DEFAULT_COLS): OppQuery {
  const cols = (sp.cot ?? "").split(",").filter((c): c is ColKey => (COL_KEYS as string[]).includes(c));
  const sizeN = Number(sp.cs);
  return {
    q: (sp.q ?? "").slice(0, 80), view: QUICK_KEYS.includes(sp.loc ?? "") ? sp.loc! : "", stages: (sp.gd ?? "").split(",").filter((x) => UUID_RE.test(x)), kind: ["open", "won", "lost", "hold"].includes(sp.tt ?? "") ? sp.tt! : "",
    pipeline: uuid(sp.pl), type: sp.loai ?? "", source: uuid(sp.nguon), account: uuid(sp.kh), contact: uuid(sp.lh), industry: uuid(sp.nganh), owner: sp.nguoi === "toi" ? meId : sp.nguoi === "none" ? "none" : uuid(sp.nguoi), dept: uuid(sp.pb),
    product: uuid(sp.sp), category: uuid(sp.nsp), priority: sp.ut ?? "", forecast: sp.fc ?? "", health: sp.sk ?? "", label: uuid(sp.nhan), valueMin: num(sp.gt_tu), valueMax: num(sp.gt_den), profitMin: num(sp.ln_tu), profitMax: num(sp.ln_den),
    probMin: num(sp.xs_tu), probMax: num(sp.xs_den), closeFrom: day(sp.chot_tu), closeTo: day(sp.chot_den), closedFrom: day(sp.dong_tu), closedTo: day(sp.dong_den), createdFrom: day(sp.tao_tu), createdTo: day(sp.tao_den),
    activityFrom: day(sp.tt_tu), activityTo: day(sp.tt_den), overdue: sp.qh === "1", stale: sp.kh0 === "1", noQuote: sp.cbg === "1", noDm: sp.cqd === "1", needsApproval: sp.pd === "1", near: sp.sc === "1",
    mode: sp.kq === "or" ? "or" : "and", archived: sp.lt === "1", display: (DISPLAYS as readonly string[]).includes(sp.bd ?? "") ? (sp.bd as Display) : "bang", sort: SORTS.includes(sp.sx ?? "") ? sp.sx! : "created", dir: sp.chieu === "asc" ? "asc" : "desc",
    page: Math.max(1, Math.floor(Number(sp.trang) || 1)), size: SIZES.includes(sizeN) ? sizeN : 20, cols: cols.length ? cols : defaultCols, colsExplicit: cols.length > 0, kFrom: day(sp.kt_tu), kTo: day(sp.kt_den),
  };
}

/** Chuỗi truy vấn của bộ lọc (không gồm chọn / tab) — dùng cho liên kết, góc nhìn đã lưu và xuất dữ liệu. */
export function oppParams(q: Partial<OppQuery>, extra: Record<string, string | undefined> = {}, defaultCols: ColKey[] = DEFAULT_COLS): string {
  const p: Record<string, string | undefined> = {
    q: q.q || undefined, loc: q.view || undefined, gd: q.stages?.length ? q.stages.join(",") : undefined, tt: q.kind || undefined, pl: q.pipeline || undefined, loai: q.type || undefined, nguon: q.source || undefined, kh: q.account || undefined,
    lh: q.contact || undefined, nganh: q.industry || undefined, nguoi: q.owner || undefined, pb: q.dept || undefined, sp: q.product || undefined, nsp: q.category || undefined, ut: q.priority || undefined, fc: q.forecast || undefined,
    sk: q.health || undefined, nhan: q.label || undefined, gt_tu: q.valueMin || undefined, gt_den: q.valueMax || undefined, ln_tu: q.profitMin || undefined, ln_den: q.profitMax || undefined, xs_tu: q.probMin || undefined, xs_den: q.probMax || undefined,
    chot_tu: q.closeFrom || undefined, chot_den: q.closeTo || undefined, dong_tu: q.closedFrom || undefined, dong_den: q.closedTo || undefined, tao_tu: q.createdFrom || undefined, tao_den: q.createdTo || undefined,
    tt_tu: q.activityFrom || undefined, tt_den: q.activityTo || undefined, qh: q.overdue ? "1" : undefined, kh0: q.stale ? "1" : undefined, cbg: q.noQuote ? "1" : undefined, cqd: q.noDm ? "1" : undefined, pd: q.needsApproval ? "1" : undefined,
    sc: q.near ? "1" : undefined, kq: q.mode === "or" ? "or" : undefined, lt: q.archived ? "1" : undefined, bd: q.display && q.display !== "bang" ? q.display : undefined, sx: q.sort && q.sort !== "created" ? q.sort : undefined,
    chieu: q.dir === "asc" ? "asc" : undefined, cs: q.size && q.size !== 20 ? String(q.size) : undefined, trang: q.page && q.page > 1 ? String(q.page) : undefined, kt_tu: q.kFrom || undefined, kt_den: q.kTo || undefined,
    cot: q.colsExplicit && q.cols && q.cols.join(",") !== defaultCols.join(",") ? q.cols.join(",") : undefined, ...extra,
  };
  const e = Object.entries(p).filter(([, v]) => v);
  return e.length ? `?${e.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&")}` : "";
}

export function oppFilterJson(q: OppQuery): Record<string, unknown> {
  const f: Record<string, unknown> = {};
  if (q.stages.length) f.stages = q.stages;
  const m: [string, string][] = [["kind", q.kind], ["pipeline", q.pipeline], ["type", q.type], ["source", q.source], ["account", q.account], ["contact", q.contact], ["industry", q.industry], ["owner", q.owner], ["dept", q.dept], ["product", q.product],
    ["category", q.category], ["priority", q.priority], ["forecast", q.forecast], ["health", q.health], ["label", q.label], ["value_min", q.valueMin], ["value_max", q.valueMax], ["profit_min", q.profitMin], ["profit_max", q.profitMax],
    ["prob_min", q.probMin], ["prob_max", q.probMax], ["close_from", q.closeFrom], ["close_to", q.closeTo], ["closed_from", q.closedFrom], ["closed_to", q.closedTo], ["created_from", q.createdFrom], ["created_to", q.createdTo],
    ["activity_from", q.activityFrom], ["activity_to", q.activityTo]];
  for (const [k, v] of m) if (v) f[k] = v;
  if (q.overdue) f.overdue = true;
  if (q.stale) f.stale = true;
  if (q.noQuote) f.no_quote = true;
  if (q.noDm) f.no_dm = true;
  if (q.needsApproval) f.needs_approval = true;
  if (q.near) f.near = true;
  return f;
}

export async function getOppList(q: OppQuery): Promise<OppList> {
  const supabase = await createSupabaseServerClient();
  const board = q.display === "kanban";
  const all = q.display !== "bang" && !board;
  const { data, error } = await supabase.rpc("opportunity_list", {
    p_q: q.q || null, p_view: q.view || null, p_f: oppFilterJson(q), p_mode: q.mode, p_archived: q.archived, p_ids: null, p_sort: q.sort, p_dir: q.dir,
    p_limit: all || board ? 500 : q.size, p_offset: all || board ? 0 : (q.page - 1) * q.size, p_board: board, p_pipeline: q.pipeline || null,
  });
  if (error) throw new Error(`Không tải được danh sách cơ hội: ${error.message}`);
  const d = data as OppList & { board: BoardStage[] | null };
  return d;
}
export async function getOppKpis(from?: string, to?: string): Promise<OppKpis> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("opportunity_kpis", { p_from: from || null, p_to: to || null });
  if (error) throw new Error(`Không tải được chỉ số cơ hội: ${error.message}`);
  return data as OppKpis;
}
export async function getOppDetail(id: string): Promise<OppDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("opportunity_detail", { p_id: id });
  if (error) throw new Error(`Không tải được cơ hội: ${error.message || error.code || "lỗi không rõ"}`);
  return (data as OppDetail | null) ?? null;
}

export type Prefs = { columns: ColKey[] | null; kpis: string[]; defaultView: string | null };
export async function getOppPrefs(): Promise<Prefs> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("user_prefs").select("key, value").in("key", ["opp.columns", "opp.kpis", "opp.default_view"]);
  const m = new Map((data ?? []).map((r) => [r.key as string, r.value as unknown]));
  const cols = m.get("opp.columns"), kp = m.get("opp.kpis"), dv = m.get("opp.default_view");
  const kpiKeys = KPIS.map((k) => k.key);
  return {
    columns: Array.isArray(cols) ? (cols as string[]).filter((c): c is ColKey => (COL_KEYS as string[]).includes(c)) : null,
    kpis: Array.isArray(kp) ? (kp as string[]).filter((k) => kpiKeys.includes(k)) : DEFAULT_KPIS, defaultView: typeof dv === "string" ? dv : null,
  };
}
export type OppView = { id: string; name: string; params: string; shared: boolean; mine: boolean };
export async function getOppViews(meId: string): Promise<OppView[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("saved_views").select("id, name, params, shared, user_id").eq("scope", "opportunity").order("name");
  return ((data ?? []) as { id: string; name: string; params: string; shared: boolean; user_id: string }[]).map((v) => ({ id: v.id, name: v.name, params: v.params, shared: v.shared, mine: v.user_id === meId }));
}
