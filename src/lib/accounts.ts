import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  COL_KEYS, DEFAULT_COLS, DEFAULT_KPIS, KPIS, QUICK_KEYS, STAGES, TYPES, UUID_RE,
  type AccountDetail, type AccountList, type ColKey, type Kpis,
} from "@/lib/account-ui";

// Truy vấn Tài khoản: lọc / sắp xếp / phân trang / KPI / điểm chạy ở CSDL (account_list, account_kpis, account_detail).
// Quyền (xem tất cả hay chỉ khách của tôi, xem tiền, lưu trữ…) do CSDL quyết định — giao diện chỉ hiển thị kết quả.

export type AccountQuery = {
  q: string; view: string; types: string[]; stages: string[]; owner: string; dept: string; segment: string; priority: string; industry: string; province: string; tier: string;
  revMin: string; revMax: string; debtMin: string; debtMax: string; valMin: string; valMax: string; scoreMin: string; scoreMax: string;
  createdFrom: string; createdTo: string; interactFrom: string; interactTo: string; uncared: boolean; expiring: boolean; overdue: boolean;
  mode: "and" | "or"; archived: boolean; display: "bang" | "kanban" | "the"; sort: string; dir: "asc" | "desc"; page: number; size: number; cols: ColKey[]; colsExplicit: boolean;
};
type SP = Record<string, string | undefined>;
const SORTS = ["name", "code", "type", "stage", "priority", "owner", "score", "revenue", "debt", "contracts", "projects", "interaction", "care", "created", "updated", "industry", "province", "value"];
const num = (v: string | undefined) => (v && /^-?\d+(\.\d+)?$/.test(v.replace(/[,\s]/g, "")) ? v.replace(/[,\s]/g, "") : "");
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const SIZES = [10, 20, 50, 100];

export function parseAccountQuery(sp: SP, meId: string, defaultCols: ColKey[] = DEFAULT_COLS): AccountQuery {
  const cols = (sp.cot ?? "").split(",").filter((c): c is ColKey => (COL_KEYS as string[]).includes(c));
  const stageKeys = STAGES.map((s) => s.key as string);
  const owner = sp.nguoi === "toi" ? meId : sp.nguoi === "none" ? "none" : sp.nguoi && UUID_RE.test(sp.nguoi) ? sp.nguoi : "";
  const sizeN = Number(sp.cs);
  return {
    q: (sp.q ?? "").slice(0, 80), view: QUICK_KEYS.includes(sp.loc ?? "") ? sp.loc! : "",
    types: (sp.loai ?? "").split(",").filter((t) => t in TYPES), stages: (sp.gd ?? "").split(",").filter((t) => stageKeys.includes(t)),
    owner, dept: sp.pb && UUID_RE.test(sp.pb) ? sp.pb : "", segment: sp.pk ?? "", priority: sp.ut ?? "", industry: sp.nganh && UUID_RE.test(sp.nganh) ? sp.nganh : "",
    province: (sp.tinh ?? "").slice(0, 60), tier: sp.hang ?? "",
    revMin: num(sp.dt_tu), revMax: num(sp.dt_den), debtMin: num(sp.cn_tu), debtMax: num(sp.cn_den), valMin: num(sp.hd_tu), valMax: num(sp.hd_den),
    scoreMin: num(sp.d_tu), scoreMax: num(sp.d_den), createdFrom: day(sp.tao_tu), createdTo: day(sp.tao_den), interactFrom: day(sp.tt_tu), interactTo: day(sp.tt_den),
    uncared: sp.ccs === "1", expiring: sp.hh === "1", overdue: sp.qh === "1", mode: sp.kq === "or" ? "or" : "and", archived: sp.lt === "1",
    display: sp.bd === "kanban" ? "kanban" : sp.bd === "the" ? "the" : "bang", sort: SORTS.includes(sp.sx ?? "") ? sp.sx! : "name", dir: sp.chieu === "desc" ? "desc" : "asc",
    page: Math.max(1, Math.floor(Number(sp.trang) || 1)), size: SIZES.includes(sizeN) ? sizeN : 20,
    cols: cols.length ? cols : defaultCols, colsExplicit: cols.length > 0,
  };
}

/** Chuỗi truy vấn của bộ lọc (không gồm trang / video đang xem) — dùng cho liên kết, góc nhìn đã lưu và xuất dữ liệu. */
export function accountParams(q: Partial<AccountQuery>, extra: Record<string, string | undefined> = {}, defaultCols: ColKey[] = DEFAULT_COLS): string {
  const p: Record<string, string | undefined> = {
    q: q.q || undefined, loc: q.view || undefined, loai: q.types?.length ? q.types.join(",") : undefined, gd: q.stages?.length ? q.stages.join(",") : undefined,
    nguoi: q.owner || undefined, pb: q.dept || undefined, pk: q.segment || undefined, ut: q.priority || undefined, nganh: q.industry || undefined, tinh: q.province || undefined, hang: q.tier || undefined,
    dt_tu: q.revMin || undefined, dt_den: q.revMax || undefined, cn_tu: q.debtMin || undefined, cn_den: q.debtMax || undefined, hd_tu: q.valMin || undefined, hd_den: q.valMax || undefined,
    d_tu: q.scoreMin || undefined, d_den: q.scoreMax || undefined, tao_tu: q.createdFrom || undefined, tao_den: q.createdTo || undefined, tt_tu: q.interactFrom || undefined, tt_den: q.interactTo || undefined,
    ccs: q.uncared ? "1" : undefined, hh: q.expiring ? "1" : undefined, qh: q.overdue ? "1" : undefined, kq: q.mode === "or" ? "or" : undefined, lt: q.archived ? "1" : undefined,
    bd: q.display && q.display !== "bang" ? q.display : undefined, sx: q.sort && q.sort !== "name" ? q.sort : undefined, chieu: q.dir === "desc" ? "desc" : undefined,
    cs: q.size && q.size !== 20 ? String(q.size) : undefined, trang: q.page && q.page > 1 ? String(q.page) : undefined,
    cot: q.colsExplicit && q.cols && q.cols.join(",") !== defaultCols.join(",") ? q.cols.join(",") : undefined, ...extra,
  };
  const e = Object.entries(p).filter(([, v]) => v);
  return e.length ? `?${e.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&")}` : "";
}

export function filterJson(q: AccountQuery): Record<string, unknown> {
  const f: Record<string, unknown> = {};
  if (q.types.length) f.types = q.types;
  if (q.stages.length) f.stages = q.stages;
  if (q.owner) f.owner = q.owner;
  if (q.dept) f.dept = q.dept;
  if (q.segment) f.segment = q.segment;
  if (q.priority) f.priority = q.priority;
  if (q.industry) f.industry = q.industry;
  if (q.province) f.province = q.province;
  if (q.tier) f.tier = q.tier;
  if (q.revMin) f.rev_min = q.revMin;
  if (q.revMax) f.rev_max = q.revMax;
  if (q.debtMin) f.debt_min = q.debtMin;
  if (q.debtMax) f.debt_max = q.debtMax;
  if (q.valMin) f.value_min = q.valMin;
  if (q.valMax) f.value_max = q.valMax;
  if (q.scoreMin) f.score_min = q.scoreMin;
  if (q.scoreMax) f.score_max = q.scoreMax;
  if (q.createdFrom) f.created_from = q.createdFrom;
  if (q.createdTo) f.created_to = q.createdTo;
  if (q.interactFrom) f.interact_from = q.interactFrom;
  if (q.interactTo) f.interact_to = q.interactTo;
  if (q.uncared) f.uncared = true;
  if (q.expiring) f.expiring = true;
  if (q.overdue) f.overdue = true;
  return f;
}

export async function getAccountList(q: AccountQuery): Promise<AccountList> {
  const supabase = await createSupabaseServerClient();
  const all = q.display !== "bang";
  const { data, error } = await supabase.rpc("account_list", {
    p_q: q.q || null, p_view: q.view || null, p_f: filterJson(q), p_mode: q.mode, p_archived: q.archived, p_ids: null,
    p_sort: q.sort, p_dir: q.dir, p_limit: all ? 500 : q.size, p_offset: all ? 0 : (q.page - 1) * q.size,
  });
  if (error) throw new Error(`Không tải được danh sách tài khoản: ${error.message}`);
  return data as AccountList;
}

export async function getKpis(): Promise<Kpis> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("account_kpis");
  if (error) throw new Error(`Không tải được chỉ số khách hàng: ${error.message}`);
  return data as Kpis;
}

export async function getAccountDetail(id: string): Promise<AccountDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("account_detail", { p_id: id });
  if (error) throw new Error(`Không tải được khách hàng: ${error.message}`);
  return (data as AccountDetail | null) ?? null;
}

export type Prefs = { columns: ColKey[] | null; kpis: string[]; defaultView: string | null };
export async function getPrefs(): Promise<Prefs> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("user_prefs").select("key, value").in("key", ["account.columns", "account.kpis", "account.default_view"]);
  const m = new Map((data ?? []).map((r) => [r.key as string, r.value as unknown]));
  const cols = m.get("account.columns");
  const kp = m.get("account.kpis");
  const dv = m.get("account.default_view");
  const kpiKeys = KPIS.map((k) => k.key);
  return {
    columns: Array.isArray(cols) ? (cols as string[]).filter((c): c is ColKey => (COL_KEYS as string[]).includes(c)) : null,
    kpis: Array.isArray(kp) ? (kp as string[]).filter((k) => kpiKeys.includes(k)) : DEFAULT_KPIS,
    defaultView: typeof dv === "string" ? dv : null,
  };
}

export type AccountView = { id: string; name: string; params: string; shared: boolean; mine: boolean };
export async function getAccountViews(meId: string): Promise<AccountView[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("saved_views").select("id, name, params, shared, user_id").eq("scope", "account").order("name");
  return ((data ?? []) as { id: string; name: string; params: string; shared: boolean; user_id: string }[]).map((v) => ({ id: v.id, name: v.name, params: v.params, shared: v.shared, mine: v.user_id === meId }));
}
