import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { COL_KEYS, DEFAULT_COLS, DEFAULT_KPIS, KPIS, QUICK_KEYS, STATUSES, UUID_RE, type ColKey, type ContactDetail, type ContactList, type Kpis } from "@/lib/contact-ui";

// Truy vấn Liên hệ: lọc / tìm không dấu / sắp xếp / phân trang / KPI / điểm chạy ở CSDL (contact_list, contact_kpis, contact_detail).

export type ContactQuery = {
  q: string; view: string; statuses: string[]; account: string; industry: string; department: string; title: string; level: string; owner: string; team: string; source: string; role: string;
  influence: string; priority: string; cls: string; label: string; province: string; engMin: string; engMax: string; infMin: string; infMax: string;
  createdFrom: string; createdTo: string; interactFrom: string; interactTo: string; uncared: boolean; appointment: boolean; duplicate: boolean; hasOpp: boolean;
  mode: "and" | "or"; archived: boolean; display: "bang" | "the" | "kanban" | "to-chuc" | "so-do"; sort: string; dir: "asc" | "desc"; page: number; size: number; cols: ColKey[]; colsExplicit: boolean;
};
type SP = Record<string, string | undefined>;
const SORTS = ["name", "code", "company", "title", "department", "owner", "status", "priority", "influence", "engagement", "interaction", "care", "opps", "created", "updated", "completeness"];
const num = (v: string | undefined) => (v && /^\d{1,3}$/.test(v) ? v : "");
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const uuid = (v: string | undefined) => (v && UUID_RE.test(v) ? v : "");
const SIZES = [10, 20, 50, 100];

export function parseContactQuery(sp: SP, meId: string, defaultCols: ColKey[] = DEFAULT_COLS): ContactQuery {
  const cols = (sp.cot ?? "").split(",").filter((c): c is ColKey => (COL_KEYS as string[]).includes(c));
  const st = STATUSES.map((s) => s.key as string);
  const sizeN = Number(sp.cs);
  const disp = ["the", "kanban", "to-chuc", "so-do"].includes(sp.bd ?? "") ? (sp.bd as ContactQuery["display"]) : "bang";
  return {
    q: (sp.q ?? "").slice(0, 80), view: QUICK_KEYS.includes(sp.loc ?? "") ? sp.loc! : "", statuses: (sp.tt ?? "").split(",").filter((t) => st.includes(t)),
    account: uuid(sp.cty), industry: uuid(sp.nganh), department: (sp.pb ?? "").slice(0, 60), title: (sp.cd ?? "").slice(0, 60), level: sp.cap ?? "",
    owner: sp.nguoi === "toi" ? meId : sp.nguoi === "none" ? "none" : uuid(sp.nguoi), team: uuid(sp.nhom), source: uuid(sp.nguon), role: sp.vt ?? "", influence: sp.ah ?? "", priority: sp.ut ?? "",
    cls: sp.hang ?? "", label: uuid(sp.nhan), province: (sp.tinh ?? "").slice(0, 60), engMin: num(sp.dt_tu), engMax: num(sp.dt_den), infMin: num(sp.ah_tu), infMax: num(sp.ah_den),
    createdFrom: day(sp.tao_tu), createdTo: day(sp.tao_den), interactFrom: day(sp.tt_tu), interactTo: day(sp.tt_den),
    uncared: sp.ccs === "1", appointment: sp.lh === "1", duplicate: sp.td === "1", hasOpp: sp.co === "1", mode: sp.kq === "or" ? "or" : "and", archived: sp.lt === "1",
    display: disp, sort: SORTS.includes(sp.sx ?? "") ? sp.sx! : "name", dir: sp.chieu === "desc" ? "desc" : "asc",
    page: Math.max(1, Math.floor(Number(sp.trang) || 1)), size: SIZES.includes(sizeN) ? sizeN : 20, cols: cols.length ? cols : defaultCols, colsExplicit: cols.length > 0,
  };
}

/** Chuỗi truy vấn của bộ lọc (không gồm chọn / tab) — dùng cho liên kết, góc nhìn đã lưu và xuất dữ liệu. */
export function contactParams(q: Partial<ContactQuery>, extra: Record<string, string | undefined> = {}, defaultCols: ColKey[] = DEFAULT_COLS): string {
  const p: Record<string, string | undefined> = {
    q: q.q || undefined, loc: q.view || undefined, tt: q.statuses?.length ? q.statuses.join(",") : undefined, cty: q.account || undefined, nganh: q.industry || undefined, pb: q.department || undefined,
    cd: q.title || undefined, cap: q.level || undefined, nguoi: q.owner || undefined, nhom: q.team || undefined, nguon: q.source || undefined, vt: q.role || undefined, ah: q.influence || undefined,
    ut: q.priority || undefined, hang: q.cls || undefined, nhan: q.label || undefined, tinh: q.province || undefined, dt_tu: q.engMin || undefined, dt_den: q.engMax || undefined, ah_tu: q.infMin || undefined,
    ah_den: q.infMax || undefined, tao_tu: q.createdFrom || undefined, tao_den: q.createdTo || undefined, tt_tu: q.interactFrom || undefined, tt_den: q.interactTo || undefined,
    ccs: q.uncared ? "1" : undefined, lh: q.appointment ? "1" : undefined, td: q.duplicate ? "1" : undefined, co: q.hasOpp ? "1" : undefined, kq: q.mode === "or" ? "or" : undefined, lt: q.archived ? "1" : undefined,
    bd: q.display && q.display !== "bang" ? q.display : undefined, sx: q.sort && q.sort !== "name" ? q.sort : undefined, chieu: q.dir === "desc" ? "desc" : undefined,
    cs: q.size && q.size !== 20 ? String(q.size) : undefined, trang: q.page && q.page > 1 ? String(q.page) : undefined,
    cot: q.colsExplicit && q.cols && q.cols.join(",") !== defaultCols.join(",") ? q.cols.join(",") : undefined, ...extra,
  };
  const e = Object.entries(p).filter(([, v]) => v);
  return e.length ? `?${e.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&")}` : "";
}

export function contactFilterJson(q: ContactQuery): Record<string, unknown> {
  const f: Record<string, unknown> = {};
  if (q.statuses.length) f.statuses = q.statuses;
  const m: [string, string][] = [["account", q.account], ["industry", q.industry], ["department", q.department], ["title", q.title], ["level", q.level], ["owner", q.owner], ["team", q.team], ["source", q.source],
    ["role", q.role], ["influence", q.influence], ["priority", q.priority], ["class", q.cls], ["label", q.label], ["province", q.province], ["eng_min", q.engMin], ["eng_max", q.engMax],
    ["inf_min", q.infMin], ["inf_max", q.infMax], ["created_from", q.createdFrom], ["created_to", q.createdTo], ["interact_from", q.interactFrom], ["interact_to", q.interactTo]];
  for (const [k, v] of m) if (v) f[k] = v;
  if (q.uncared) f.uncared = true;
  if (q.appointment) f.appointment = true;
  if (q.duplicate) f.duplicate = true;
  if (q.hasOpp) f.has_opp = true;
  return f;
}

export async function getContactList(q: ContactQuery): Promise<ContactList> {
  const supabase = await createSupabaseServerClient();
  const all = q.display !== "bang" && q.display !== "the";
  const { data, error } = await supabase.rpc("contact_list", {
    p_q: q.q || null, p_view: q.view || null, p_f: contactFilterJson(q), p_mode: q.mode, p_archived: q.archived, p_ids: null,
    p_sort: q.sort, p_dir: q.dir, p_limit: all ? 500 : q.size, p_offset: all ? 0 : (q.page - 1) * q.size,
  });
  if (error) throw new Error(`Không tải được danh sách liên hệ: ${error.message}`);
  return data as ContactList;
}
export async function getContactKpis(): Promise<Kpis> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("contact_kpis");
  if (error) throw new Error(`Không tải được chỉ số liên hệ: ${error.message}`);
  return data as Kpis;
}
export async function getContactDetail(id: string): Promise<ContactDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("contact_detail", { p_id: id });
  if (error) throw new Error(`Không tải được liên hệ: ${error.message || error.code || error.details || "lỗi không rõ"}`);
  return (data as ContactDetail | null) ?? null;
}

export type Prefs = { columns: ColKey[] | null; kpis: string[]; defaultView: string | null };
export async function getContactPrefs(): Promise<Prefs> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("user_prefs").select("key, value").in("key", ["contact.columns", "contact.kpis", "contact.default_view"]);
  const m = new Map((data ?? []).map((r) => [r.key as string, r.value as unknown]));
  const cols = m.get("contact.columns"), kp = m.get("contact.kpis"), dv = m.get("contact.default_view");
  const kpiKeys = KPIS.map((k) => k.key);
  return {
    columns: Array.isArray(cols) ? (cols as string[]).filter((c): c is ColKey => (COL_KEYS as string[]).includes(c)) : null,
    kpis: Array.isArray(kp) ? (kp as string[]).filter((k) => kpiKeys.includes(k)) : DEFAULT_KPIS, defaultView: typeof dv === "string" ? dv : null,
  };
}
export type ContactView = { id: string; name: string; params: string; shared: boolean; mine: boolean };
export async function getContactViews(meId: string): Promise<ContactView[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("saved_views").select("id, name, params, shared, user_id").eq("scope", "contact").order("name");
  return ((data ?? []) as { id: string; name: string; params: string; shared: boolean; user_id: string }[]).map((v) => ({ id: v.id, name: v.name, params: v.params, shared: v.shared, mine: v.user_id === meId }));
}
