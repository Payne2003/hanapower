// Hằng số và hàm thuần dùng chung (máy chủ + trình duyệt) của phân hệ Tài khoản / Customer 360.

export type StageKey = "prospect" | "approached" | "consulting" | "quoted" | "negotiating" | "signed" | "implementing" | "caring" | "renewed" | "churned";

/** Vòng đời khách hàng — thứ tự là thứ tự cột Kanban. */
export const STAGES: { key: StageKey; label: string; color: string; tone: string }[] = [
  { key: "prospect", label: "Tiềm năng", color: "var(--chart-slate)", tone: "bg-slate-100 text-slate-700" },
  { key: "approached", label: "Đã tiếp cận", color: "var(--chart-ocean)", tone: "bg-sky-50 text-sky-700" },
  { key: "consulting", label: "Đang tư vấn", color: "var(--chart-blue)", tone: "bg-indigo-50 text-indigo-700" },
  { key: "quoted", label: "Đã gửi báo giá", color: "var(--chart-violet)", tone: "bg-violet-50 text-violet-700" },
  { key: "negotiating", label: "Đang đàm phán", color: "var(--chart-amber)", tone: "bg-amber-50 text-amber-700" },
  { key: "signed", label: "Đã ký hợp đồng", color: "var(--chart-green)", tone: "bg-emerald-50 text-emerald-700" },
  { key: "implementing", label: "Đang triển khai", color: "var(--chart-mint)", tone: "bg-emerald-50 text-emerald-800" },
  { key: "caring", label: "Đang chăm sóc", color: "var(--chart-mint)", tone: "bg-teal-50 text-teal-700" },
  { key: "renewed", label: "Tái ký", color: "var(--chart-mint)", tone: "bg-cyan-50 text-cyan-700" },
  { key: "churned", label: "Ngừng hợp tác", color: "var(--chart-rose)", tone: "bg-red-50 text-red-700" },
];
export const STAGE: Record<string, (typeof STAGES)[number]> = Object.fromEntries(STAGES.map((s) => [s.key, s]));

export const TYPES: Record<string, string> = { customer: "Khách hàng", partner: "Đối tác", competitor: "Đối thủ" };
export const SEGMENTS: Record<string, string> = { enterprise: "Doanh nghiệp lớn", sme: "SME", startup: "Startup", individual: "Cá nhân", government: "Cơ quan nhà nước", other: "Khác" };
export const PRIORITY: Record<string, { label: string; tone: string }> = {
  high: { label: "Cao", tone: "bg-red-50 text-red-700" },
  normal: { label: "Bình thường", tone: "bg-slate-100 text-slate-700" },
  low: { label: "Thấp", tone: "bg-sky-50 text-sky-700" },
};
export const TIER: Record<string, { label: string; tone: string }> = {
  vip: { label: "VIP", tone: "bg-violet-50 text-violet-700" },
  strategic: { label: "Chiến lược", tone: "bg-indigo-50 text-indigo-700" },
  high_potential: { label: "Tiềm năng cao", tone: "bg-emerald-50 text-emerald-700" },
  normal: { label: "Bình thường", tone: "bg-slate-100 text-slate-700" },
  needs_care: { label: "Cần chăm sóc", tone: "bg-amber-50 text-amber-700" },
  churn_risk: { label: "Nguy cơ rời bỏ", tone: "bg-red-50 text-red-700" },
};
export const ACTIVITY_KIND: Record<string, string> = { call: "Cuộc gọi", email: "Email", meeting: "Cuộc họp", care: "Chăm sóc khách hàng", complaint: "Khiếu nại", other: "Khác" };

/** Quy mô doanh nghiệp suy từ số nhân viên (không lưu riêng, tránh lệch dữ liệu). */
export function sizeLabel(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n < 10) return "Siêu nhỏ (<10)";
  if (n < 50) return "Nhỏ (10–49)";
  if (n < 250) return "Vừa (50–249)";
  return "Lớn (≥250)";
}

/** Góc nhìn nhanh (khóa trùng với `p_view` của account_list). */
export const QUICK_VIEWS: { key: string; label: string }[] = [
  { key: "", label: "Tất cả" }, { key: "customers", label: "Khách hàng" }, { key: "active", label: "Đang hoạt động" }, { key: "potential", label: "Tiềm năng" },
  { key: "vip", label: "VIP" }, { key: "churn_risk", label: "Nguy cơ rời bỏ" }, { key: "churned", label: "Ngừng hợp tác" },
  { key: "partners", label: "Đối tác" }, { key: "competitors", label: "Đối thủ" },
  { key: "has_debt", label: "Có công nợ" }, { key: "overdue_debt", label: "Nợ quá hạn" }, { key: "expiring", label: "Sắp hết hạn HĐ" },
  { key: "uncared", label: "Chưa chăm sóc" }, { key: "mine", label: "Của tôi" },
];
export const QUICK_KEYS = QUICK_VIEWS.map((v) => v.key).filter(Boolean);

/** Cột bảng: money = chỉ hiện khi người xem có quyền xem tiền. */
export type ColKey = "code" | "name" | "short_name" | "type" | "segment" | "industry" | "size" | "tax_code" | "phone" | "email" | "website" | "address" | "province" | "contact" | "owner" | "dept"
  | "stage" | "priority" | "score" | "contracts" | "value" | "projects" | "revenue" | "debt" | "interaction" | "care" | "created" | "updated";
export const COLUMNS: { key: ColKey; label: string; sort?: string; money?: boolean; align?: "right" }[] = [
  { key: "code", label: "Mã", sort: "code" }, { key: "name", label: "Khách hàng", sort: "name" }, { key: "short_name", label: "Tên viết tắt" },
  { key: "type", label: "Loại", sort: "type" }, { key: "segment", label: "Phân khúc" }, { key: "industry", label: "Ngành nghề", sort: "industry" }, { key: "size", label: "Quy mô" },
  { key: "tax_code", label: "Mã số thuế" }, { key: "phone", label: "Điện thoại" }, { key: "email", label: "Email" }, { key: "website", label: "Website" },
  { key: "address", label: "Địa chỉ" }, { key: "province", label: "Khu vực", sort: "province" },
  { key: "contact", label: "Người liên hệ chính" }, { key: "owner", label: "Phụ trách", sort: "owner" }, { key: "dept", label: "Phòng ban" },
  { key: "stage", label: "Trạng thái", sort: "stage" }, { key: "priority", label: "Ưu tiên", sort: "priority" }, { key: "score", label: "Điểm", sort: "score", align: "right" },
  { key: "contracts", label: "Hợp đồng", sort: "contracts", align: "right" }, { key: "value", label: "Giá trị HĐ", sort: "value", align: "right" },
  { key: "projects", label: "Dự án đang chạy", sort: "projects", align: "right" },
  { key: "revenue", label: "Doanh thu", sort: "revenue", money: true, align: "right" }, { key: "debt", label: "Công nợ", sort: "debt", money: true, align: "right" },
  { key: "interaction", label: "Tương tác gần nhất", sort: "interaction" }, { key: "care", label: "Chăm sóc tiếp", sort: "care" },
  { key: "created", label: "Ngày tạo", sort: "created" }, { key: "updated", label: "Cập nhật", sort: "updated" },
];
export const DEFAULT_COLS: ColKey[] = ["code", "name", "type", "industry", "contact", "owner", "stage", "score", "contracts", "revenue", "debt", "interaction"];
export const COL_KEYS = COLUMNS.map((c) => c.key);

/** KPI: link = khóa góc nhìn nhanh khi bấm; sort = sắp xếp khi bấm (KPI tiền không có tập con riêng). */
export type KpiDef = { key: string; label: string; field: string; kind: "count" | "money" | "pct"; link?: string; sort?: string; money?: boolean; cmp?: string };
export const KPIS: KpiDef[] = [
  { key: "total", label: "Tổng số tài khoản", field: "total", kind: "count", link: "" },
  { key: "customers", label: "Tổng số khách hàng", field: "customers", kind: "count", link: "customers" },
  { key: "active", label: "Khách hàng đang hoạt động", field: "active", kind: "count", link: "active" },
  { key: "potential", label: "Khách hàng tiềm năng", field: "potential", kind: "count", link: "potential" },
  { key: "vip", label: "Khách hàng VIP", field: "vip", kind: "count", link: "vip" },
  { key: "churn_risk", label: "Nguy cơ rời bỏ", field: "churn_risk", kind: "count", link: "churn_risk" },
  { key: "churned", label: "Ngừng hợp tác", field: "churned", kind: "count", link: "churned" },
  { key: "partners", label: "Đối tác", field: "partners", kind: "count", link: "partners" },
  { key: "competitors", label: "Đối thủ", field: "competitors", kind: "count", link: "competitors" },
  { key: "new_month", label: "Khách hàng mới trong tháng", field: "new_month", kind: "count", link: "new_month", cmp: "growth_pct" },
  { key: "contract_value", label: "Tổng giá trị hợp đồng", field: "contract_value", kind: "money", sort: "value" },
  { key: "revenue", label: "Tổng doanh thu thực tế", field: "revenue", kind: "money", sort: "revenue", money: true, cmp: "revenue_growth_pct" },
  { key: "debt", label: "Tổng công nợ", field: "debt", kind: "money", link: "has_debt", money: true },
  { key: "pipeline", label: "Giá trị cơ hội đang mở", field: "pipeline", kind: "money" },
  { key: "conversion", label: "Tỷ lệ chuyển đổi", field: "conversion_pct", kind: "pct" },
  { key: "retention", label: "Tỷ lệ giữ chân", field: "retention_pct", kind: "pct" },
];
export const DEFAULT_KPIS = ["total", "customers", "active", "vip", "churn_risk", "contract_value", "revenue", "debt"];

export type AccountRow = {
  id: string; code: string; name: string; short_name: string | null; type: string; segment: string | null; industry_id: string | null; industry_name: string | null;
  employee_count: number | null; tax_code: string | null; phone: string | null; email: string | null; website: string | null; address: string | null; representative: string | null;
  owner_id: string | null; owner_name: string | null; owner_depts: string[]; stage: StageKey; stage_changed_at: string; priority: string; is_active: boolean;
  province: string | null; credit_limit: number | null; next_care_date: string | null; primary_contact_id: string | null; primary_contact_name: string | null; contact_count: number;
  created_at: string; updated_at: string; deleted_at: string | null;
  contract_count: number; contract_value: number; contract_active: number; next_expiry: string | null; expiring30: boolean;
  project_total: number; project_active: number; project_done: number; project_late: number;
  opp_open: number; opp_open_value: number; opp_weighted: number; opp_won: number; opp_lost: number;
  revenue: number | null; revenue_month: number | null; revenue_prev_month: number | null; debt: number | null; debt_overdue: number | null; max_overdue_days: number | null;
  last_interaction: string | null; uncared: boolean; score: number | null; tier: string | null; scored: boolean; money_ok: boolean;
};
export type ScoreFactor = { key: string; label: string; score: number | null; weight: number; evaluable: boolean; value: number | null; target: number | null };
export type AccountDetail = AccountRow & {
  note: string | null; parent_account_id: string | null; source_id: string | null; score_factors: ScoreFactor[];
  score_settings: { weights: Record<string, number>; thresholds: Record<string, number>; stale_days: number; computed_at: string };
  raw: Record<string, unknown>;
};
export type AccountList = {
  total: number; rows: AccountRow[]; sums: { revenue: number | null; debt: number | null; contract_value: number | null };
  counts: Record<string, number>;
};
export type Kpis = Record<string, number | boolean | null>;

export const DETAIL_TABS: { key: string; label: string; needs?: "finance" | "audit" }[] = [
  { key: "tong-quan", label: "Tổng quan" }, { key: "lien-he", label: "Người liên hệ" }, { key: "co-hoi", label: "Cơ hội" }, { key: "bao-gia", label: "Báo giá" },
  { key: "hop-dong", label: "Hợp đồng" }, { key: "du-an", label: "Dự án" }, { key: "tai-chinh", label: "Tài chính", needs: "finance" },
  { key: "cong-viec", label: "Công việc & lịch hẹn" }, { key: "tuong-tac", label: "Lịch sử tương tác" }, { key: "nhat-ky", label: "Nhật ký hệ thống", needs: "audit" },
];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tiền gọn: 1.250.000.000 → "1,25 tỷ"; dưới 1 triệu hiển thị đầy đủ. */
export function vnd(n: number | string | null | undefined, compact = false): string {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  if (compact) {
    const a = Math.abs(v);
    const f = (x: number) => x.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
    if (a >= 1e9) return `${f(v / 1e9)} tỷ`;
    if (a >= 1e6) return `${f(v / 1e6)} tr`;
  }
  return `${v.toLocaleString("vi-VN")} ₫`;
}
