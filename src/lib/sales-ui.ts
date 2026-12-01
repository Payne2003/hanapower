// Kiểu dữ liệu và hằng số dùng chung (máy chủ + trình duyệt) cho các danh sách doanh nghiệp: Báo giá, Hợp đồng, Đơn hàng.
// Mỗi phân hệ chỉ khai báo cấu hình (ListCfg) — lưới dữ liệu, thanh công cụ, KPI, bộ lọc, góc nhìn lưu và xuất dùng chung một bộ mã.
export { vnd, UUID_RE } from "@/lib/account-ui";

export type Tone = [label: string, classes: string];
export type ColType = "text" | "money" | "pct" | "number" | "date" | "datetime" | "badge" | "link" | "days" | "bool" | "text2";
export type ColDef = {
  key: string; label: string; type: ColType; align?: "right"; sort?: string; cost?: boolean;
  badge?: string;            // tên bảng badge trong ListCfg.badges
  href?: string;             // mẫu liên kết, ví dụ "/co-hoi/{opportunity_id}" (thay {tên trường})
  sub?: string;              // trường phụ hiển thị dưới (type text2)
  empty?: string;            // chữ khi không có dữ liệu
};
export type FilterDef = { name: string; label: string; type: "select" | "date" | "number" | "text" | "multi"; options?: [string, string][] };
export type KpiDef = { code: string; key: string; label: string; kind: "count" | "money" | "pct" | "days" | "hours" | "ratio"; definition: string; formula: string; source: string; period: string; permission: string | null; exclusions: string; link?: string; to?: string };
export type QuickView = { key: string; label: string };
export type ListCfg = {
  module: "quote" | "contract" | "order" | "report"; path: string; title: string; unit: string; prefix: string;           // prefix: khóa cấu hình riêng (quote | contract | order)
  cols: ColDef[]; defaultCols: string[]; fixedCol: string; filters: FilterDef[]; quick: QuickView[]; sorts: string[]; defaultSort: string; searchHint: string;
  badges: Record<string, Record<string, Tone>>; defaultKpis: string[]; exportPath: string; fileKinds: Record<string, string>; costPerm: string | null;
};
export type ListData = { total: number; rows: Record<string, unknown>[]; counts: Record<string, number>; sums: Record<string, number> };
export type Prefs = { columns: string[] | null; kpis: string[]; defaultView: string | null };
export type ViewItem = { id: string; name: string; params: string; shared: boolean; mine: boolean };

export const fmtDate = (v: unknown): string => {
  if (!v) return "—";
  const s = String(v).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
export const fmtDateTime = (v: unknown): string => {
  if (!v) return "—";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
export function kpiText(k: Pick<KpiDef, "kind">, v: unknown, money: (n: number, c?: boolean) => string): string {
  if (v === null || v === undefined) return k.kind === "count" ? "—" : "Chưa có dữ liệu";
  if (k.kind === "money") return money(Number(v), true);
  if (k.kind === "pct") return `${v}%`;
  if (k.kind === "days") return `${v} ngày`;
  if (k.kind === "hours") return `${v} giờ`;
  if (k.kind === "ratio") return `${v}×`;
  return Number(v).toLocaleString("vi-VN");
}
