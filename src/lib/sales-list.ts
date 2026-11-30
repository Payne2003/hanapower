// Phân tích / tạo tham số URL của danh sách doanh nghiệp (thuần, dùng được ở máy chủ và trình duyệt).
import { UUID_RE, type ListCfg } from "@/lib/sales-ui";

export type ListQuery = {
  q: string; view: string; f: Record<string, string>; mode: "and" | "or"; sort: string; dir: "asc" | "desc"; page: number; size: number; cols: string[]; colsExplicit: boolean;
  kFrom: string; kTo: string; ver: "latest" | "all";
};
type SP = Record<string, string | undefined>;
const SIZES = [10, 20, 50, 100];
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

export function parseListQuery(sp: SP, cfg: ListCfg, meId: string, defaultCols: string[] = cfg.defaultCols): ListQuery {
  const allCols = cfg.cols.map((c) => c.key);
  const cols = (sp.cot ?? "").split(",").filter((c) => allCols.includes(c));
  const f: Record<string, string> = {};
  for (const d of cfg.filters) {
    const raw = (sp[`f_${d.name}`] ?? "").trim();
    if (!raw) continue;
    if (d.type === "date") { const x = day(raw); if (x) f[d.name] = x; }
    else if (d.type === "number") { if (/^\d{1,15}$/.test(raw)) f[d.name] = raw; }
    else if (d.type === "select") { if (d.options?.some(([k]) => k === raw) || UUID_RE.test(raw) || raw === "none" || raw === "yes" || raw === "no" || raw === "toi") f[d.name] = raw === "toi" ? meId : raw; }
    else if (d.type === "multi") { const arr = raw.split(",").filter((x) => /^[a-z_]{2,24}$/.test(x)); if (arr.length) f[d.name] = arr.join(","); }
    else f[d.name] = raw.slice(0, 80);
  }
  const sizeN = Number(sp.cs);
  return {
    q: (sp.q ?? "").slice(0, 80), view: cfg.quick.some((v) => v.key && v.key === sp.loc) ? sp.loc! : "", f, mode: sp.kq === "or" ? "or" : "and",
    sort: cfg.sorts.includes(sp.sx ?? "") ? sp.sx! : cfg.defaultSort, dir: sp.chieu === "asc" ? "asc" : "desc", page: Math.max(1, Math.floor(Number(sp.trang) || 1)), size: SIZES.includes(sizeN) ? sizeN : 20,
    cols: cols.length ? cols : defaultCols, colsExplicit: cols.length > 0, kFrom: day(sp.kt_tu), kTo: day(sp.kt_den), ver: sp.ver === "all" ? "all" : "latest",
  };
}

/** Chuỗi truy vấn của bộ lọc (không gồm chọn / tab) — dùng cho liên kết, góc nhìn đã lưu và xuất dữ liệu. */
export function listParams(q: Partial<ListQuery>, extra: Record<string, string | undefined> = {}, cfg: ListCfg, defaultCols: string[] = cfg.defaultCols): string {
  const p: Record<string, string | undefined> = {
    q: q.q || undefined, loc: q.view || undefined, kq: q.mode === "or" ? "or" : undefined, sx: q.sort && q.sort !== cfg.defaultSort ? q.sort : undefined, chieu: q.dir === "asc" ? "asc" : undefined,
    cs: q.size && q.size !== 20 ? String(q.size) : undefined, trang: q.page && q.page > 1 ? String(q.page) : undefined, kt_tu: q.kFrom || undefined, kt_den: q.kTo || undefined, ver: q.ver === "all" ? "all" : undefined,
    cot: q.colsExplicit && q.cols && q.cols.join(",") !== defaultCols.join(",") ? q.cols.join(",") : undefined, ...extra,
  };
  for (const [k, v] of Object.entries(q.f ?? {})) p[`f_${k}`] = v;
  const e = Object.entries(p).filter(([, v]) => v);
  return e.length ? `?${e.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&")}` : "";
}

/** Chuyển bộ lọc URL sang JSON gửi cho RPC danh sách (khóa trùng tên bộ lọc; multi → mảng). */
export function filterJson(q: ListQuery, cfg: ListCfg): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const d of cfg.filters) { const v = q.f[d.name]; if (!v) continue; o[d.name] = d.type === "multi" ? v.split(",") : v; }
  if (q.ver === "all") o.versions = "all";
  return o;
}
