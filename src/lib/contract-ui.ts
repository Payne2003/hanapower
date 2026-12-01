// Cấu hình giao diện Hợp đồng (dùng chung lưới / thanh công cụ / KPI / bộ lọc / xuất của danh sách doanh nghiệp).
import { CONTRACT_STATUS } from "@/lib/status-maps";
import type { ListCfg, Tone } from "@/lib/sales-ui";
import { APPROVAL_STATE } from "@/lib/quote-ui";

export { vnd, UUID_RE } from "@/lib/sales-ui";
export { APPROVAL_STATE };
const N = "bg-neutral-100 text-neutral-700 ring-neutral-300", A = "bg-amber-50 text-amber-800 ring-amber-300", G = "bg-emerald-50 text-emerald-800 ring-emerald-300", R = "bg-red-50 text-red-800 ring-red-300", B = "bg-sky-50 text-sky-800 ring-sky-300";

export const LEGAL_STAGE: Record<string, Tone> = {
  draft: ["Soạn thảo", N], drafting: ["Đang soạn thảo", N], legal_review: ["Pháp chế kiểm tra", A], negotiating: ["Đàm phán", B], approval: ["Đang phê duyệt", A], pending_signature: ["Chờ ký", B], signed: ["Đã ký", G], effective: ["Có hiệu lực", G],
};
export const DELIVERY_STATE: Record<string, Tone> = { not_started: ["Chưa triển khai", N], in_progress: ["Đang thực hiện", B], completed: ["Hoàn thành", G] };
export const ACCEPTANCE_STATE: Record<string, Tone> = { none: ["Chưa nghiệm thu", N], partial: ["Nghiệm thu một phần", A], full: ["Nghiệm thu đủ", G] };
export const PAYMENT_STATE: Record<string, Tone> = { none: ["Chưa có lịch", N], unpaid: ["Chưa thanh toán", A], partial: ["Thanh toán một phần", B], paid: ["Đã thanh toán", G], overdue: ["Quá hạn", R] };
export const RISK_LEVEL: Record<string, Tone> = { none: ["Không rủi ro", G], low: ["Thấp", B], medium: ["Trung bình", A], high: ["Cao", R] };
export const SIGN_METHOD: Record<string, string> = { wet: "Ký tay (bản giấy)", scan: "Bản scan có đóng dấu", esign: "Ký số (nhà cung cấp bên ngoài)" };
export const OBLIGATION_KIND: Record<string, string> = { brief: "Cung cấp brief / tài liệu", resources: "Cung cấp nguồn lực", production: "Sản xuất", delivery: "Bàn giao", payment: "Thanh toán", acceptance: "Nghiệm thu", warranty: "Bảo hành", other: "Khác" };
export const OBLIGATION_STATUS: Record<string, Tone> = { open: ["Chưa làm", N], in_progress: ["Đang làm", B], done: ["Hoàn thành", G], waived: ["Miễn trừ", A] };
export const AMEND_KIND: Record<string, string> = { price: "Điều chỉnh giá", quantity: "Điều chỉnh số lượng", duration: "Gia hạn / đổi thời hạn", scope: "Điều chỉnh phạm vi", renewal: "Gia hạn hợp đồng", other: "Khác" };
export const AMEND_STATUS: Record<string, Tone> = { draft: ["Nháp", N], pending_approval: ["Chờ duyệt", A], approved: ["Đã duyệt", B], signed: ["Đã ký", B], effective: ["Có hiệu lực", G], rejected: ["Bị từ chối", R], cancelled: ["Đã hủy", N] };
export const SIG_STATUS: Record<string, Tone> = { recorded: ["Đã ghi nhận", A], verified: ["Đã xác minh", G], rejected: ["Không hợp lệ", R] };
export const PAY_STATUS: Record<string, Tone> = { planned: ["Kế hoạch", N], due: ["Đến hạn", A], invoiced: ["Đã xuất hóa đơn", B], paid: ["Đã thu", G], cancelled: ["Đã hủy", N] };
export const PAY_TRIGGER: Record<string, string> = { on_signing: "Khi ký hợp đồng", on_activation: "Khi hợp đồng có hiệu lực", on_milestone: "Theo milestone", on_delivery: "Khi bàn giao", after_acceptance: "Sau nghiệm thu", on_acceptance: "Khi nghiệm thu", date: "Theo ngày", recurring: "Định kỳ", net_days: "Sau số ngày từ hóa đơn" };
export const ACCEPT_SCOPE: Record<string, string> = { video: "Theo video / sản phẩm", service: "Theo dịch vụ", stage: "Theo giai đoạn", milestone: "Theo milestone", full: "Toàn bộ hợp đồng" };
export const TEMPLATE_KIND: Record<string, string> = { video_production: "Sản xuất video", media: "Truyền thông", advertising: "Quảng cáo", technology: "Công nghệ", recurring: "Dịch vụ định kỳ", design: "Thiết kế", collaborator: "Cộng tác viên", nda: "Bảo mật (NDA)", amendment: "Phụ lục", handover_minutes: "Biên bản bàn giao", acceptance_minutes: "Biên bản nghiệm thu", liquidation_minutes: "Biên bản thanh lý" };
export const CONTRACT_FILE_KIND: Record<string, string> = { contract: "Bản hợp đồng", signed_copy: "Bản đã ký", scan: "Bản scan", amendment: "Phụ lục", legal_review: "Ý kiến pháp chế", approval: "Tài liệu phê duyệt", handover: "Biên bản bàn giao", acceptance_minutes: "Biên bản nghiệm thu", invoice_doc: "Hóa đơn / chứng từ", liquidation: "Biên bản thanh lý", evidence: "Bằng chứng khác", other: "Khác" };
export const LIFE_ACTION: Record<string, string> = { suspend: "Tạm dừng", resume: "Tiếp tục thực hiện", dispute: "Ghi nhận tranh chấp", terminate: "Chấm dứt", cancel: "Hủy hợp đồng nháp", complete: "Hoàn thành", liquidate: "Thanh lý" };
export const DETAIL_TABS: { key: string; label: string; fin?: boolean; cost?: boolean }[] = [
  { key: "tong-quan", label: "Tổng quan" }, { key: "phap-ly", label: "Thông tin pháp lý" }, { key: "san-pham", label: "Sản phẩm & dịch vụ" }, { key: "dieu-khoan", label: "Điều khoản" }, { key: "phien-ban", label: "Phiên bản & phụ lục" },
  { key: "phe-duyet", label: "Phê duyệt & chữ ký" }, { key: "nghia-vu", label: "Nghĩa vụ" }, { key: "don-hang", label: "Đơn hàng & dự án" }, { key: "nghiem-thu", label: "Nghiệm thu" }, { key: "thanh-toan", label: "Thanh toán & công nợ", fin: true },
  { key: "chi-phi", label: "Chi phí & lợi nhuận", cost: true }, { key: "rui-ro", label: "Rủi ro" }, { key: "gia-han", label: "Gia hạn" }, { key: "tai-lieu", label: "Tài liệu" }, { key: "lich-su", label: "Lịch sử & audit" },
];
export type Opt = [string, string];
export function contractCfg(o: { people?: Opt[]; depts?: Opt[]; accounts?: Opt[] } = {}): ListCfg {
  const m = (r: Record<string, Tone>): Opt[] => Object.entries(r).map(([k, v]): Opt => [k, v[0]]);
  return {
    module: "contract", path: "/hop-dong", title: "Hợp đồng", unit: "hợp đồng", prefix: "contract", exportPath: "/hop-dong/xuat", costPerm: "contracts.view_cost", fileKinds: CONTRACT_FILE_KIND,
    searchHint: "Tìm mã hợp đồng, báo giá, cơ hội, khách hàng, người phụ trách (có/không dấu)…",
    cols: [
      { key: "code", label: "Mã hợp đồng", type: "text", sort: "code", sub: "opp_name" },
      { key: "account_name", label: "Khách hàng", type: "link", href: "/tai-khoan/{account_id}", sort: "account" },
      { key: "opp_name", label: "Cơ hội", type: "link", href: "/co-hoi?chon={opportunity_id}", sort: "opportunity" },
      { key: "quote_code", label: "Báo giá", type: "link", href: "/bao-gia?chon={quote_id}" },
      { key: "owner_name", label: "Người phụ trách", type: "text", sort: "owner" },
      { key: "dept_name", label: "Phòng ban", type: "text" },
      { key: "status", label: "Trạng thái", type: "badge", badge: "status", sort: "status" },
      { key: "legal_stage", label: "Giai đoạn pháp lý", type: "badge", badge: "legal" },
      { key: "approval_state", label: "Phê duyệt", type: "badge", badge: "approval" },
      { key: "delivery_state", label: "Triển khai", type: "badge", badge: "delivery" },
      { key: "acceptance_state", label: "Nghiệm thu", type: "badge", badge: "acceptance" },
      { key: "payment_state", label: "Thanh toán", type: "badge", badge: "payment" },
      { key: "initial_value", label: "Giá trị ban đầu", type: "money", align: "right" },
      { key: "amendment_value", label: "Phụ lục", type: "money", align: "right" },
      { key: "current_value", label: "Giá trị hiện hành", type: "money", align: "right", sort: "value" },
      { key: "accepted_value", label: "Đã nghiệm thu", type: "money", align: "right", sort: "accepted" },
      { key: "invoiced_value", label: "Đã xuất hóa đơn", type: "money", align: "right" },
      { key: "paid_value", label: "Đã thu", type: "money", align: "right" },
      { key: "receivable", label: "Công nợ", type: "money", align: "right", sort: "receivable" },
      { key: "planned_profit", label: "Lợi nhuận dự kiến", type: "money", align: "right", cost: true, sort: "profit" },
      { key: "effective_date", label: "Hiệu lực", type: "date", sort: "effective" },
      { key: "expiry_date", label: "Hết hạn", type: "date", sort: "expiry" },
      { key: "days_to_expiry", label: "Còn lại", type: "days" },
      { key: "risk_level", label: "Rủi ro", type: "badge", badge: "risk", sort: "risk" },
      { key: "obligations_open", label: "Nghĩa vụ mở", type: "number", align: "right" },
      { key: "order_count", label: "Đơn hàng", type: "number", align: "right" },
      { key: "created_at", label: "Ngày tạo", type: "date", sort: "created" },
    ],
    defaultCols: ["account_name", "opp_name", "quote_code", "owner_name", "status", "legal_stage", "acceptance_state", "payment_state", "current_value", "accepted_value", "receivable", "effective_date", "expiry_date", "days_to_expiry", "risk_level"],
    fixedCol: "code", sorts: ["code", "account", "opportunity", "owner", "status", "value", "accepted", "receivable", "profit", "effective", "expiry", "risk", "created"], defaultSort: "created",
    filters: [
      { name: "status", label: "Trạng thái", type: "multi", options: m(CONTRACT_STATUS) }, { name: "legal_stage", label: "Giai đoạn pháp lý", type: "select", options: m(LEGAL_STAGE) }, { name: "approval", label: "Phê duyệt", type: "select", options: m(APPROVAL_STATE) },
      { name: "delivery", label: "Triển khai", type: "select", options: m(DELIVERY_STATE) }, { name: "acceptance", label: "Nghiệm thu", type: "select", options: m(ACCEPTANCE_STATE) }, { name: "payment", label: "Thanh toán", type: "select", options: m(PAYMENT_STATE) },
      { name: "risk", label: "Mức rủi ro", type: "select", options: m(RISK_LEVEL) },
      { name: "owner", label: "Người phụ trách", type: "select", options: o.people ?? [] }, { name: "dept", label: "Phòng ban", type: "select", options: o.depts ?? [] }, { name: "account", label: "Khách hàng", type: "select", options: o.accounts ?? [] },
      { name: "value_min", label: "Giá trị từ (₫)", type: "number" }, { name: "value_max", label: "Giá trị đến (₫)", type: "number" },
      { name: "effective_from", label: "Hiệu lực từ ngày", type: "date" }, { name: "effective_to", label: "Hiệu lực đến ngày", type: "date" }, { name: "expiry_from", label: "Hết hạn từ ngày", type: "date" }, { name: "expiry_to", label: "Hết hạn đến ngày", type: "date" },
      { name: "created_from", label: "Tạo từ ngày", type: "date" }, { name: "created_to", label: "Tạo đến ngày", type: "date" },
    ],
    quick: [{ key: "", label: "Tất cả" }, { key: "draft", label: "Nháp" }, { key: "pending_approval", label: "Chờ duyệt" }, { key: "pending_signature", label: "Chờ ký" }, { key: "pending_effective", label: "Chờ hiệu lực" }, { key: "active", label: "Đang hiệu lực" },
      { key: "expiring", label: "Sắp hết hạn" }, { key: "expired", label: "Hết hạn" }, { key: "pending_acceptance", label: "Chờ nghiệm thu" }, { key: "completed", label: "Hoàn thành" }, { key: "liquidated", label: "Thanh lý" }, { key: "at_risk", label: "Có rủi ro" }, { key: "mine", label: "Của tôi" }],
    badges: { status: CONTRACT_STATUS, legal: LEGAL_STAGE, approval: APPROVAL_STATE, delivery: DELIVERY_STATE, acceptance: ACCEPTANCE_STATE, payment: PAYMENT_STATE, risk: RISK_LEVEL },
    defaultKpis: ["total", "total_value", "pending_approval", "pending_signature", "active", "expiring", "pending_acceptance", "at_risk", "accepted_value", "receivable", "amendment_value", "planned_profit"],
  };
}
