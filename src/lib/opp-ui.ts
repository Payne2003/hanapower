// Hằng số, kiểu dữ liệu và hàm thuần dùng chung (máy chủ + trình duyệt) của phân hệ Cơ hội / Sales Pipeline 360.
export { vnd, UUID_RE } from "@/lib/account-ui";

export const OPP_TYPES: Record<string, string> = { new_business: "Kinh doanh mới", renewal: "Gia hạn", upsell: "Upsell", cross_sell: "Cross-sell", other: "Khác" };
export const OPP_PRIORITY: Record<string, { label: string; tone: string }> = {
  urgent: { label: "Khẩn", tone: "bg-red-50 text-red-700" }, high: { label: "Cao", tone: "bg-orange-50 text-orange-700" },
  normal: { label: "Bình thường", tone: "bg-slate-100 text-slate-700" }, low: { label: "Thấp", tone: "bg-sky-50 text-sky-700" },
};
export const FORECAST_CAT: Record<string, { label: string; tone: string }> = {
  pipeline: { label: "Pipeline", tone: "bg-slate-100 text-slate-700" }, best_case: { label: "Best Case", tone: "bg-sky-50 text-sky-700" }, commit: { label: "Commit", tone: "bg-emerald-50 text-emerald-700" },
  closed: { label: "Closed Won", tone: "bg-emerald-100 text-emerald-800" }, omitted: { label: "Omitted", tone: "bg-slate-100 text-slate-500" },
};
export const HEALTH: Record<string, { label: string; tone: string; color: string }> = {
  healthy: { label: "Khỏe mạnh", tone: "bg-emerald-50 text-emerald-700", color: "var(--chart-green)" }, progressing: { label: "Đang tiến triển", tone: "bg-sky-50 text-sky-700", color: "var(--chart-ocean)" },
  watch: { label: "Cần theo dõi", tone: "bg-amber-50 text-amber-700", color: "var(--chart-amber)" }, risk: { label: "Có rủi ro", tone: "bg-orange-50 text-orange-700", color: "var(--warning-ink)" },
  high_risk: { label: "Rủi ro cao", tone: "bg-red-50 text-red-700", color: "var(--chart-rose)" },
};
export const LOST_REASONS: Record<string, string> = {
  price: "Giá bán", budget: "Ngân sách khách hàng", competitor: "Đối thủ cạnh tranh", requirements: "Không đáp ứng yêu cầu", timing: "Không đúng thời điểm",
  no_decision_maker: "Không có người quyết định", cancelled: "Khách hàng hủy kế hoạch", no_contact: "Mất liên lạc", consulting_quality: "Chất lượng tư vấn", other: "Lý do khác",
};
export const MEMBER_ROLES: Record<string, string> = { sales: "Nhân viên kinh doanh", account_manager: "Account Manager", sales_manager: "Sales Manager", technical: "Chuyên viên kỹ thuật", finance: "Nhân viên tài chính", legal: "Pháp chế", project_manager: "Project Manager", support: "Thành viên hỗ trợ" };
export const COST_CATEGORY: Record<string, string> = { labor: "Nhân sự", production: "Sản xuất", outsource: "Thuê ngoài", freelancer: "Cộng tác viên", ads: "Quảng cáo", equipment: "Thiết bị", contingency: "Phát sinh dự kiến", other: "Khác" };
export const APPROVAL_KIND: Record<string, string> = { discount: "Chiết khấu", price: "Giá bán", below_min: "Giá dưới mức tối thiểu", low_margin: "Biên lợi nhuận thấp", payment_terms: "Điều khoản thanh toán đặc biệt", budget: "Ngân sách", contract: "Hợp đồng", terms_change: "Thay đổi điều kiện thương mại" };
export const APPROVAL_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Chờ duyệt", tone: "bg-amber-50 text-amber-700" }, approved: { label: "Đã duyệt", tone: "bg-emerald-50 text-emerald-700" },
  rejected: { label: "Từ chối", tone: "bg-red-50 text-red-700" }, cancelled: { label: "Đã hủy", tone: "bg-slate-100 text-slate-600" },
};
export const RISK_LEVEL: Record<string, string> = { low: "Thấp", medium: "Trung bình", high: "Cao" };
export const COMMISSION_STATUS: Record<string, { label: string; tone: string }> = {
  expected: { label: "Dự kiến", tone: "bg-slate-100 text-slate-700" }, eligible: { label: "Đủ điều kiện", tone: "bg-sky-50 text-sky-700" }, approved: { label: "Đã duyệt", tone: "bg-emerald-50 text-emerald-700" },
  paid: { label: "Đã chi", tone: "bg-emerald-100 text-emerald-800" }, cancelled: { label: "Đã hủy", tone: "bg-slate-100 text-slate-500" },
};
export const OPP_FILE_KIND: Record<string, string> = { brief: "Brief khách hàng", requirement: "Hồ sơ yêu cầu", script: "Kịch bản video", proposal: "Proposal", quote: "Báo giá", production_plan: "Kế hoạch sản xuất", tech_doc: "Tài liệu kỹ thuật",
  meeting_minutes: "Biên bản họp", contract: "Hợp đồng", evidence: "Bằng chứng thắng / thua", other: "Khác" };
export const REQUIRED_FIELDS: Record<string, string> = { contact_id: "Có người liên hệ chính", expected_close_date: "Có ngày dự kiến chốt", next_step: "Có bước hành động tiếp theo", needs: "Đã ghi nhu cầu khách hàng", budget_verified: "Ngân sách đã xác minh",
  need_verified: "Nhu cầu đã xác minh", decision_maker: "Có người ra quyết định đã xác minh", has_products: "Có sản phẩm / dịch vụ", has_quote: "Có báo giá", quote_accepted: "Có báo giá được chấp nhận" };
export const PIPELINE_KIND: Record<string, string> = { general: "Chung", video: "Sản xuất video", media: "Dịch vụ truyền thông", ads: "Quảng cáo", tech: "Dịch vụ công nghệ", software: "Phần mềm", consulting: "Tư vấn", enterprise: "Khách hàng doanh nghiệp", renewal: "Gia hạn hợp đồng", upsell: "Upsell / Cross-sell" };
export const ACTIVITY_LABEL: Record<string, string> = { call: "Cuộc gọi", email: "Email", meeting: "Cuộc họp", care: "Chăm sóc", complaint: "Khiếu nại", message: "Tin nhắn", appointment: "Lịch hẹn", feedback: "Phản hồi khách hàng", other: "Khác" };

export const QUICK_VIEWS: { key: string; label: string }[] = [
  { key: "", label: "Tất cả" }, { key: "open", label: "Đang mở" }, { key: "mine", label: "Của tôi" }, { key: "new_month", label: "Mới trong tháng" }, { key: "overdue", label: "Quá hạn chốt" },
  { key: "near7", label: "Chốt trong 7 ngày" }, { key: "near30", label: "Chốt trong 30 ngày" }, { key: "at_risk", label: "Có rủi ro" }, { key: "stale", label: "Không hoạt động" },
  { key: "no_quote", label: "Chưa có báo giá" }, { key: "no_dm", label: "Chưa có người quyết định" }, { key: "needs_approval", label: "Cần phê duyệt" }, { key: "big", label: "Cơ hội lớn" },
  { key: "won", label: "Đã thắng" }, { key: "lost", label: "Đã thua" }, { key: "hold", label: "Tạm hoãn" },
];
export const QUICK_KEYS = QUICK_VIEWS.map((v) => v.key).filter(Boolean);

export type ColKey = "code" | "name" | "account" | "contact" | "dm" | "pipeline" | "stage" | "type" | "source" | "owner" | "dept" | "products" | "subtotal" | "discount" | "tax" | "value" | "cost" | "profit" | "margin"
  | "probability" | "weighted" | "close" | "closed" | "days_in_stage" | "cycle" | "priority" | "health" | "forecast" | "activity" | "next_step" | "competitors" | "quotes" | "contracts" | "created" | "updated" | "labels";
export const COLUMNS: { key: ColKey; label: string; sort?: string; align?: "right"; cost?: boolean }[] = [
  { key: "code", label: "Mã", sort: "code" }, { key: "name", label: "Cơ hội", sort: "name" }, { key: "account", label: "Khách hàng", sort: "account" }, { key: "contact", label: "Người liên hệ" }, { key: "dm", label: "Người ra quyết định" },
  { key: "pipeline", label: "Pipeline" }, { key: "stage", label: "Giai đoạn", sort: "stage" }, { key: "type", label: "Loại cơ hội" }, { key: "source", label: "Nguồn" }, { key: "owner", label: "Phụ trách", sort: "owner" },
  { key: "dept", label: "Phòng ban" }, { key: "products", label: "Sản phẩm", align: "right" }, { key: "subtotal", label: "Trước thuế", align: "right" }, { key: "discount", label: "Chiết khấu", align: "right" }, { key: "tax", label: "Thuế", align: "right" },
  { key: "value", label: "Tổng giá trị", sort: "value", align: "right" }, { key: "cost", label: "Chi phí dự kiến", sort: "cost", align: "right", cost: true }, { key: "profit", label: "Lợi nhuận gộp", sort: "profit", align: "right", cost: true },
  { key: "margin", label: "Biên LN", sort: "margin", align: "right", cost: true }, { key: "probability", label: "Xác suất", sort: "probability", align: "right" }, { key: "weighted", label: "Doanh thu kỳ vọng", sort: "weighted", align: "right" },
  { key: "close", label: "Dự kiến chốt", sort: "close" }, { key: "closed", label: "Chốt thực tế", sort: "closed" }, { key: "days_in_stage", label: "Ngày ở giai đoạn", sort: "days_in_stage", align: "right" },
  { key: "cycle", label: "Chu kỳ (ngày)", sort: "cycle", align: "right" }, { key: "priority", label: "Ưu tiên", sort: "priority" }, { key: "health", label: "Sức khỏe", sort: "health" }, { key: "forecast", label: "Forecast" },
  { key: "activity", label: "Tương tác gần nhất", sort: "activity" }, { key: "next_step", label: "Bước tiếp theo" }, { key: "competitors", label: "Đối thủ", align: "right" }, { key: "quotes", label: "Báo giá", sort: "quotes", align: "right" },
  { key: "contracts", label: "Hợp đồng", align: "right" }, { key: "created", label: "Ngày tạo", sort: "created" }, { key: "updated", label: "Cập nhật", sort: "updated" }, { key: "labels", label: "Nhãn" },
];
export const DEFAULT_COLS: ColKey[] = ["code", "name", "account", "stage", "owner", "value", "probability", "weighted", "close", "health", "days_in_stage", "activity"];
export const COL_KEYS = COLUMNS.map((c) => c.key);

export type KpiDef = { key: string; label: string; field: string; kind: "count" | "money" | "pct" | "days" | "ratio"; link?: string; to?: string; formula: string; source: string; period: string; cmp?: string };
export const KPIS: KpiDef[] = [
  { key: "total", label: "Tổng số cơ hội", field: "total", kind: "count", link: "", formula: "Đếm mọi cơ hội chưa lưu trữ trong phạm vi bạn được xem.", source: "opportunities", period: "Toàn bộ" },
  { key: "open", label: "Cơ hội đang mở", field: "open", kind: "count", link: "open", formula: "Cơ hội chưa Thắng / Thua / Tạm hoãn.", source: "opportunities · giai đoạn", period: "Hiện tại" },
  { key: "open_value", label: "Open Pipeline", field: "open_value", kind: "money", link: "open", formula: "Open Pipeline = Σ giá trị các cơ hội chưa kết thúc.", source: "opportunities.expected_revenue (tổng dòng sản phẩm không tùy chọn)", period: "Hiện tại" },
  { key: "weighted", label: "Weighted Pipeline", field: "weighted", kind: "money", link: "open", formula: "Weighted Pipeline = Σ (giá trị × xác suất) của cơ hội chưa kết thúc. Doanh thu kỳ vọng của cơ hội = giá trị × xác suất / 100.", source: "opportunities", period: "Hiện tại" },
  { key: "new_period", label: "Cơ hội mới trong kỳ", field: "new_period", kind: "count", link: "new_month", formula: "Cơ hội có ngày tạo nằm trong kỳ chọn.", source: "opportunities.created_at", period: "Kỳ chọn (mặc định tháng này)" },
  { key: "won", label: "Cơ hội đã thắng", field: "won", kind: "count", link: "won", formula: "Cơ hội ở giai đoạn Thắng có ngày chốt thực tế trong kỳ.", source: "opportunities.closed_on", period: "Kỳ chọn" },
  { key: "lost", label: "Cơ hội đã thua", field: "lost", kind: "count", link: "lost", formula: "Cơ hội ở giai đoạn Thua có ngày chốt thực tế trong kỳ.", source: "opportunities.closed_on", period: "Kỳ chọn" },
  { key: "won_value", label: "Giá trị cơ hội thắng", field: "won_value", kind: "money", link: "won", formula: "Σ giá trị đã thống nhất (nếu có) hoặc giá trị cơ hội của cơ hội thắng. Không phải doanh thu kế toán hay tiền thực thu.", source: "opportunities.agreed_value", period: "Kỳ chọn" },
  { key: "lost_value", label: "Giá trị cơ hội thua", field: "lost_value", kind: "money", link: "lost", formula: "Σ giá trị cơ hội đã thua trong kỳ.", source: "opportunities", period: "Kỳ chọn" },
  { key: "win_rate", label: "Tỷ lệ thắng", field: "win_rate", kind: "pct", formula: "Win Rate = số thắng / (số thắng + số thua) trong cùng kỳ. Không có mẫu → không tính.", source: "opportunities", period: "Kỳ chọn" },
  { key: "conversion_rate", label: "Tỷ lệ chuyển đổi", field: "conversion_rate", kind: "pct", formula: "Trong số cơ hội TẠO trong kỳ: tỷ lệ đã thắng.", source: "opportunities", period: "Kỳ chọn" },
  { key: "avg_open_value", label: "Giá trị cơ hội trung bình", field: "avg_open_value", kind: "money", link: "open", formula: "Trung bình giá trị các cơ hội đang mở.", source: "opportunities", period: "Hiện tại" },
  { key: "avg_cycle_days", label: "Chu kỳ bán hàng TB", field: "avg_cycle_days", kind: "days", link: "won", formula: "Trung bình (ngày chốt − ngày tạo) của cơ hội thắng trong kỳ.", source: "opportunities", period: "Kỳ chọn" },
  { key: "overdue", label: "Quá hạn dự kiến chốt", field: "overdue", kind: "count", link: "overdue", formula: "Cơ hội mở có ngày dự kiến chốt trước hôm nay.", source: "opportunities.expected_close_date", period: "Hiện tại" },
  { key: "risk", label: "Có nguy cơ thất bại", field: "risk", kind: "count", link: "at_risk", formula: "Điểm sức khỏe dưới ngưỡng “Cần theo dõi” (Có rủi ro / Rủi ro cao). Cơ hội chưa đủ dữ liệu không bị tính.", source: "Deal Health Score", period: "Hiện tại" },
  { key: "stale", label: "Không có hoạt động gần đây", field: "stale", kind: "count", link: "stale", formula: "Cơ hội mở không có tương tác / ghi chú / việc hoàn thành / báo giá gửi trong số ngày cấu hình.", source: "account_activities · crm_notes · tasks · quotes", period: "Hiện tại" },
  { key: "near7", label: "Sắp chốt trong 7 ngày", field: "near7", kind: "count", link: "near7", formula: "Cơ hội mở có ngày dự kiến chốt trong 7 ngày tới.", source: "opportunities.expected_close_date", period: "7 ngày tới" },
  { key: "near30", label: "Sắp chốt trong 30 ngày", field: "near30", kind: "count", link: "near30", formula: "Cơ hội mở có ngày dự kiến chốt trong 30 ngày tới.", source: "opportunities.expected_close_date", period: "30 ngày tới" },
  { key: "target_month", label: "Chỉ tiêu kinh doanh (tháng)", field: "target_month", kind: "money", to: "du-bao", formula: "Chỉ tiêu toàn doanh nghiệp của tháng; nếu chưa đặt thì cộng chỉ tiêu cá nhân.", source: "sales_targets", period: "Tháng này" },
  { key: "target_pct", label: "Hoàn thành chỉ tiêu", field: "target_pct", kind: "pct", to: "du-bao", formula: "Giá trị thắng trong tháng / chỉ tiêu tháng. Chưa đặt chỉ tiêu → không tính.", source: "sales_targets · opportunities", period: "Tháng này" },
  { key: "fc_month", label: "Doanh thu dự báo tháng", field: "fc_month", kind: "money", to: "du-bao", formula: "Dự báo cơ sở = Closed Won + Weighted Pipeline (trừ Omitted) có ngày chốt trong tháng. Chưa phải doanh thu kế toán.", source: "opportunities · Forecast Category", period: "Tháng này" },
  { key: "fc_quarter", label: "Doanh thu dự báo quý", field: "fc_quarter", kind: "money", to: "du-bao", formula: "Như dự báo tháng, theo quý hiện tại.", source: "opportunities · Forecast Category", period: "Quý này" },
  { key: "fc_year", label: "Doanh thu dự báo năm", field: "fc_year", kind: "money", to: "du-bao", formula: "Như dự báo tháng, theo năm hiện tại.", source: "opportunities · Forecast Category", period: "Năm nay" },
  { key: "coverage", label: "Pipeline Coverage", field: "coverage", kind: "ratio", to: "du-bao", formula: "Pipeline Coverage = giá trị Pipeline đủ điều kiện (mở, không Omitted, xác suất > 0, chốt trong tháng) / chỉ tiêu còn lại. Không có chỉ tiêu còn lại → không tính.", source: "opportunities · sales_targets", period: "Tháng này" },
  { key: "velocity", label: "Sales Velocity (₫/ngày)", field: "velocity", kind: "money", formula: "Sales Velocity = số cơ hội đủ điều kiện × giá trị TB cơ hội thắng × tỷ lệ thắng / chu kỳ TB — mẫu 365 ngày gần nhất. Thiếu mẫu hoặc chu kỳ = 0 → không tính.", source: "opportunities", period: "365 ngày gần nhất" },
];
export const DEFAULT_KPIS = ["open", "open_value", "weighted", "new_period", "won", "win_rate", "overdue", "risk", "target_pct", "fc_month", "coverage", "velocity"];

export type Label = { id: string; name: string; color: string };
export type OppRow = {
  id: string; code: string; name: string; account_id: string; account_name: string; account_code: string | null; industry_id: string | null; industry_name: string | null; contact_id: string | null; contact_name: string | null;
  dm_id: string | null; dm_name: string | null; dm_verified: boolean; source_lead_id: string | null; pipeline_id: string; pipeline_name: string; stage_id: string; stage_name: string; stage_color: string; stage_kind: "open" | "won" | "lost" | "hold";
  stage_position: number; base_stage: string; expected_days: number | null; opp_type: string; source_id: string | null; source_name: string | null; owner_id: string | null; owner_name: string | null; dept_id: string | null; dept_name: string | null;
  priority: string; value: number; subtotal: number; discount_total: number; tax_total: number; probability: number; weighted: number; est_cost: number | null; gross_profit: number | null; margin_pct: number | null;
  expected_close_date: string | null; closed_on: string | null; created_at: string; updated_at: string; deleted_at: string | null; stage_changed_at: string; days_in_stage: number; cycle_days: number;
  next_step: string | null; next_step_date: string | null; forecast: string; price_book_id: string | null; price_book_name: string | null; last_activity: string | null; days_since_activity: number;
  overdue: boolean; near7: boolean; near30: boolean; stale: boolean; quote_count: number; quote_status: string | null; quote_code: string | null; quote_accepted: boolean; contract_count: number; contract_value: number; order_count: number;
  has_dm: boolean; pending_approvals: number; needs_approval: boolean; product_count: number; competitor_count: number; checklist_done: number; checklist_total: number; slip_count: number; labels: Label[];
  budget_amount: number | null; budget_verified: boolean; need_verified: boolean; big: boolean; version: number;
  health_score: number | null; health_class: string | null; health_scored: boolean; health_evaluable_pct: number; risk: boolean;
};
export type HealthFactor = { key: string; label: string; score: number | null; weight: number; evaluable: boolean; value: unknown; target: unknown; action: string };
export type StageOpt = { id: string; name: string; color: string; kind: string; position: number; default_probability: number; expected_days: number | null; required_fields: string[]; requires_approval: boolean; blockers: string[] };
export type OppDetail = OppRow & {
  score_factors: HealthFactor[]; raw: Record<string, unknown>; stages: StageOpt[]; cost_ok: boolean; gate: string | null; needs: string[]; fingerprint: string;
  cfg: { min_margin_pct: number; discount_levels: { above: number; level: number }[]; health_thresholds: Record<string, number>; stale_days: number };
  can: { close: boolean; reopen: boolean; discount: boolean; approve: boolean; commission: boolean; cost: boolean; files: boolean; assign: boolean; audit: boolean; project: boolean };
};
export type BoardStage = { stage_id: string; name: string; color: string; kind: string; position: number; default_probability: number; count: number; value: number; weighted: number; overdue: number; risk: number; cards: OppRow[] };
export type StageTotal = { stage_id: string; name: string; color: string; kind: string; position: number; count: number; value: number; weighted: number };
export type OppList = { total: number; rows: OppRow[]; counts: Record<string, number>; sums: { value: number; weighted: number }; board: BoardStage[] | null; stages: StageTotal[] };
export type OppKpis = Record<string, number | string | boolean | null>;

export const DETAIL_TABS: { key: string; label: string; needs?: "audit" }[] = [
  { key: "tong-quan", label: "Tổng quan" }, { key: "khach-hang", label: "Khách hàng & liên hệ" }, { key: "san-pham", label: "Sản phẩm & CPQ" }, { key: "bao-gia", label: "Báo giá" }, { key: "hop-dong", label: "Hợp đồng & đơn hàng" },
  { key: "deal-room", label: "Deal Room" }, { key: "cong-viec", label: "Công việc & lịch hẹn" }, { key: "playbook", label: "Sales Playbook" }, { key: "doi-thu", label: "Đối thủ" }, { key: "tai-chinh", label: "Tài chính" },
  { key: "phe-duyet", label: "Phê duyệt" }, { key: "tai-lieu", label: "Hồ sơ & tài liệu" }, { key: "hoat-dong", label: "Lịch sử hoạt động" }, { key: "nhat-ky", label: "Nhật ký hệ thống", needs: "audit" },
];
export const DISPLAYS = ["bang", "kanban", "du-bao", "lich", "phan-tich", "dong-thoi-gian"] as const;
export type Display = (typeof DISPLAYS)[number];
export const fileHref = (id: string | null | undefined, view = true) => (id ? `/co-hoi/tep/${id}${view ? "?xem=1" : ""}` : null);

export const OPP_RULES: { kind: string; label: string; hint: string; params?: { key: "days" | "hours" | "min_pct"; label: string; def: number }[]; event?: boolean }[] = [
  { kind: "opp_stale", label: "Nhắc cơ hội lâu không hoạt động", hint: "Cơ hội đang mở không có tương tác quá số ngày (mỗi cơ hội một lần mỗi tuần).", params: [{ key: "days", label: "Số ngày", def: 14 }] },
  { kind: "opp_overdue", label: "Cảnh báo quá ngày dự kiến chốt", hint: "Mỗi ngày dự kiến chốt chỉ báo một lần." },
  { kind: "opp_near_close", label: "Nhắc cơ hội sắp đến hạn chốt", hint: "Trước ngày dự kiến chốt.", params: [{ key: "days", label: "Trước (ngày)", def: 7 }] },
  { kind: "opp_high_risk", label: "Cảnh báo cơ hội rủi ro cao", hint: "Điểm sức khỏe thuộc nhóm rủi ro cao (mỗi tuần một lần)." },
  { kind: "opp_no_decision_maker", label: "Cảnh báo thiếu người ra quyết định", hint: "Cơ hội từ giai đoạn đánh giá nhu cầu trở đi chưa có người ra quyết định đã xác minh." },
  { kind: "opp_no_budget", label: "Cảnh báo chưa xác minh ngân sách", hint: "Cơ hội từ giai đoạn đánh giá nhu cầu trở đi chưa xác minh ngân sách." },
  { kind: "opp_quote_expiring", label: "Nhắc báo giá sắp hết hạn", hint: "Báo giá đã gửi sắp hết hiệu lực.", params: [{ key: "days", label: "Trước (ngày)", def: 3 }] },
  { kind: "opp_big_deal", label: "Thông báo cơ hội giá trị lớn", hint: "Giá trị vượt ngưỡng ở mục Cấu hình chung." },
  { kind: "opp_won_handover", label: "Tạo công việc bàn giao khi thắng", hint: "Tạo công việc bàn giao cho người phụ trách và thông báo (không tự tạo dự án)." },
  { kind: "opp_lost_review", label: "Nhắc phân tích khi thua", hint: "Nhắc người phụ trách rà soát lý do thua." },
  { kind: "opp_renewal", label: "Tạo cơ hội gia hạn", hint: "Hợp đồng sắp hết hạn → tạo cơ hội gia hạn (mỗi hợp đồng một lần).", params: [{ key: "days", label: "Trước (ngày)", def: 60 }] },
  { kind: "opp_snapshot", label: "Tự động chụp snapshot dự báo hằng ngày", hint: "Mỗi ngày một snapshot khi có người truy cập; dùng để so sánh dự báo." },
];
