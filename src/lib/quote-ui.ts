// Cấu hình giao diện Báo giá (dùng chung lưới / thanh công cụ / KPI / bộ lọc / xuất của danh sách doanh nghiệp).
import { QUOTE_STATUS } from "@/lib/status-maps";
import type { ListCfg, Tone } from "@/lib/sales-ui";

export { vnd, UUID_RE } from "@/lib/sales-ui";
export const APPROVAL_STATE: Record<string, Tone> = {
  none: ["Chưa gửi duyệt", "bg-neutral-100 text-neutral-700 ring-neutral-300"], pending: ["Chờ duyệt", "bg-amber-50 text-amber-800 ring-amber-300"],
  approved: ["Đã duyệt", "bg-emerald-50 text-emerald-800 ring-emerald-300"], rejected: ["Bị từ chối", "bg-red-50 text-red-800 ring-red-300"],
};
export const QUOTE_FILE_KIND: Record<string, string> = { quote_pdf: "Bản PDF phát hành", acceptance_evidence: "Bằng chứng chấp nhận", approval: "Tài liệu phê duyệt", requirement: "Yêu cầu của khách", proposal: "Đề xuất / hồ sơ năng lực", evidence: "Bằng chứng khác", other: "Khác" };
export const RESPONSE_METHOD: Record<string, string> = { email: "Email", meeting: "Cuộc họp", phone: "Điện thoại", signed_copy: "Bản ký / đóng dấu", portal: "Cổng khách hàng", other: "Khác", migrated: "Dữ liệu cũ" };
export const DUE_RULE: Record<string, string> = { on_signing: "Khi ký hợp đồng", on_acceptance: "Khi khách chấp nhận", on_milestone: "Theo milestone", on_delivery: "Khi bàn giao", after_acceptance: "Sau nghiệm thu", net_days: "Sau số ngày từ hóa đơn", recurring: "Định kỳ" };
export const TERM_LABEL: Record<string, string> = { scope_of_work: "Phạm vi công việc", acceptance_criteria: "Tiêu chí nghiệm thu", payment_terms: "Điều khoản thanh toán", delivery_days: "Thời gian thực hiện (ngày)", expiry_date: "Ngày hết hạn", revision_limit: "Số lần chỉnh sửa cam kết", recipient_name: "Người nhận" };
export const DETAIL_TABS: { key: string; label: string }[] = [
  { key: "tong-quan", label: "Tổng quan" }, { key: "khach-hang", label: "Khách hàng & cơ hội" }, { key: "san-pham", label: "Sản phẩm & dịch vụ" }, { key: "gia-von", label: "Giá vốn & lợi nhuận" }, { key: "dieu-khoan", label: "Điều khoản thương mại" },
  { key: "thanh-toan", label: "Thanh toán" }, { key: "phe-duyet", label: "Phê duyệt" }, { key: "phien-ban", label: "Phiên bản" }, { key: "tai-lieu", label: "Tài liệu" }, { key: "phan-hoi", label: "Phản hồi khách hàng" },
  { key: "hop-dong", label: "Hợp đồng" }, { key: "lich-su", label: "Lịch sử hoạt động" },
];

export type Opt = [string, string];
export function quoteCfg(o: { people?: Opt[]; depts?: Opt[]; accounts?: Opt[] } = {}): ListCfg {
  const st = Object.entries(QUOTE_STATUS).map(([k, v]): Opt => [k, v[0]]);
  return {
    module: "quote", path: "/bao-gia", title: "Báo giá", unit: "báo giá", prefix: "quote", exportPath: "/bao-gia/xuat", costPerm: "quotes.view_cost", fileKinds: QUOTE_FILE_KIND,
    searchHint: "Tìm mã báo giá, cơ hội, khách hàng, người phụ trách (có/không dấu)…",
    cols: [
      { key: "code", label: "Mã báo giá", type: "text", sort: "code", sub: "opp_name" },
      { key: "version_label", label: "Phiên bản", type: "text" },
      { key: "account_name", label: "Khách hàng", type: "link", href: "/tai-khoan/{account_id}", sort: "account" },
      { key: "opp_name", label: "Cơ hội liên kết", type: "link", href: "/co-hoi?chon={opportunity_id}", sort: "opportunity" },
      { key: "owner_name", label: "Người phụ trách", type: "text", sort: "owner" },
      { key: "dept_name", label: "Phòng ban", type: "text" },
      { key: "subtotal", label: "Trước thuế", type: "money", align: "right", sort: "subtotal" },
      { key: "discount_total", label: "Chiết khấu", type: "money", align: "right", sort: "discount" },
      { key: "tax_amount", label: "Thuế", type: "money", align: "right" },
      { key: "total", label: "Tổng giá trị", type: "money", align: "right", sort: "total" },
      { key: "cost", label: "Giá vốn", type: "money", align: "right", cost: true },
      { key: "profit", label: "Lợi nhuận", type: "money", align: "right", cost: true, sort: "profit" },
      { key: "margin_pct", label: "Biên LN", type: "pct", align: "right", cost: true, sort: "margin" },
      { key: "status", label: "Trạng thái", type: "badge", badge: "status", sort: "status" },
      { key: "approval_state", label: "Phê duyệt", type: "badge", badge: "approval" },
      { key: "created_at", label: "Ngày tạo", type: "date", sort: "created" },
      { key: "sent_at", label: "Ngày gửi", type: "date", sort: "sent" },
      { key: "expiry_date", label: "Ngày hết hạn", type: "date", sort: "expiry" },
      { key: "days_to_expiry", label: "Còn lại", type: "days" },
      { key: "contract_code", label: "Hợp đồng", type: "link", href: "/hop-dong/{contract_id}" },
    ],
    defaultCols: ["version_label", "account_name", "opp_name", "owner_name", "dept_name", "subtotal", "discount_total", "tax_amount", "total", "cost", "profit", "status", "approval_state", "created_at", "sent_at", "expiry_date", "contract_code"],
    fixedCol: "code", sorts: ["code", "account", "opportunity", "owner", "status", "total", "subtotal", "discount", "profit", "margin", "sent", "expiry", "updated", "created"], defaultSort: "created",
    filters: [
      { name: "status", label: "Trạng thái", type: "multi", options: st }, { name: "approval", label: "Phê duyệt", type: "select", options: Object.entries(APPROVAL_STATE).map(([k, v]): Opt => [k, v[0]]) },
      { name: "owner", label: "Người phụ trách", type: "select", options: o.people ?? [] }, { name: "dept", label: "Phòng ban", type: "select", options: o.depts ?? [] }, { name: "account", label: "Khách hàng", type: "select", options: o.accounts ?? [] },
      { name: "contract", label: "Hợp đồng", type: "select", options: [["yes", "Đã có hợp đồng"], ["no", "Chưa có hợp đồng"]] },
      { name: "value_min", label: "Giá trị từ (₫)", type: "number" }, { name: "value_max", label: "Giá trị đến (₫)", type: "number" },
      { name: "created_from", label: "Tạo từ ngày", type: "date" }, { name: "created_to", label: "Tạo đến ngày", type: "date" }, { name: "sent_from", label: "Gửi từ ngày", type: "date" }, { name: "sent_to", label: "Gửi đến ngày", type: "date" },
      { name: "expiry_from", label: "Hết hạn từ ngày", type: "date" }, { name: "expiry_to", label: "Hết hạn đến ngày", type: "date" }, { name: "margin_below", label: "Biên lợi nhuận dưới (%)", type: "number" },
    ],
    quick: [{ key: "", label: "Tất cả" }, { key: "draft", label: "Nháp" }, { key: "pending", label: "Chờ duyệt" }, { key: "approved", label: "Đã duyệt" }, { key: "sent", label: "Đã gửi" }, { key: "negotiating", label: "Thương lượng" },
      { key: "accepted", label: "Khách chấp nhận" }, { key: "rejected", label: "Khách từ chối" }, { key: "expiring", label: "Sắp hết hạn" }, { key: "expired", label: "Hết hạn" }, { key: "no_contract", label: "Chưa có hợp đồng" }, { key: "mine", label: "Của tôi" }],
    badges: { status: QUOTE_STATUS, approval: APPROVAL_STATE },
    defaultKpis: ["total", "new", "pending", "sent", "negotiating", "accepted", "expiring", "no_contract", "value", "accepted_value", "conversion", "approval_hours"],
  };
}
