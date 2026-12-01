// Cấu hình giao diện Đơn hàng (dùng chung lưới / thanh công cụ / KPI / bộ lọc / xuất của danh sách doanh nghiệp).
import { ORDER_STATUS } from "@/lib/status-maps";
import type { ListCfg, Tone } from "@/lib/sales-ui";

export { vnd, UUID_RE } from "@/lib/sales-ui";
const N = "bg-neutral-100 text-neutral-700 ring-neutral-300", A = "bg-amber-50 text-amber-800 ring-amber-300", G = "bg-emerald-50 text-emerald-800 ring-emerald-300", R = "bg-red-50 text-red-800 ring-red-300", B = "bg-sky-50 text-sky-800 ring-sky-300", I = "bg-indigo-50 text-indigo-800 ring-indigo-300", O = "bg-orange-50 text-orange-800 ring-orange-300";
export { ORDER_STATUS };
export const PRIORITY: Record<string, Tone> = { low: ["Thấp", N], normal: ["Bình thường", B], high: ["Cao", A], urgent: ["Khẩn", R] };
export const ITEM_STATUS: Record<string, Tone> = { planned: ["Đã lên kế hoạch", N], in_production: ["Đang sản xuất", I], qc: ["Kiểm tra chất lượng", I], review: ["Chờ khách duyệt", A], revision: ["Chỉnh sửa", O], delivered: ["Đã bàn giao", B], accepted: ["Đã nghiệm thu", G], cancelled: ["Đã hủy", R] };
export const WBS_KIND: Record<string, string> = { preproduction: "Tiền kỳ", production: "Sản xuất", post: "Hậu kỳ", qc: "Kiểm tra chất lượng", delivery: "Bàn giao", other: "Khác" };
export const WBS_STATUS: Record<string, Tone> = { todo: ["Chưa làm", N], doing: ["Đang làm", I], done: ["Hoàn thành", G], blocked: ["Vướng mắc", R] };
export const QC_RESULT: Record<string, Tone> = { pending: ["Chưa kiểm", N], passed: ["Đạt", G], failed: ["Không đạt", R] };
export const REVISION_STATUS: Record<string, Tone> = { open: ["Mới", A], in_progress: ["Đang xử lý", I], done: ["Đã xử lý", G], rejected: ["Từ chối", N] };
export const DELIVERY_STATUS: Record<string, Tone> = { delivered: ["Đã bàn giao", B], confirmed: ["Khách xác nhận", G], rejected: ["Đã hủy", N] };
export const DELIVERY_METHOD: Record<string, string> = { link: "Liên kết", file: "Tệp đã tải lên", meeting: "Họp bàn giao", other: "Khác" };
export const ORDER_FILE_KIND: Record<string, string> = { brief: "Brief", script: "Kịch bản", production_plan: "Kế hoạch sản xuất", qc_report: "Biên bản QC", delivery_proof: "Bằng chứng bàn giao", handover: "Biên bản bàn giao", acceptance_minutes: "Biên bản nghiệm thu", approval: "Tài liệu phê duyệt", evidence: "Bằng chứng khác", other: "Khác" };
export const VIEW_MODES: { key: string; label: string }[] = [{ key: "danh-sach", label: "Danh sách" }, { key: "bang", label: "Bảng trạng thái" }, { key: "lich", label: "Lịch" }, { key: "dong-thoi-gian", label: "Dòng thời gian" }];
export const DETAIL_TABS: { key: string; label: string; cost?: boolean }[] = [
  { key: "tong-quan", label: "Tổng quan" }, { key: "dong", label: "Dòng sản phẩm" }, { key: "ke-hoach", label: "Kế hoạch (WBS)" }, { key: "nguon-luc", label: "Nguồn lực" }, { key: "san-xuat", label: "Sản xuất & video" }, { key: "qc", label: "Kiểm tra chất lượng" },
  { key: "chinh-sua", label: "Chỉnh sửa" }, { key: "ban-giao", label: "Bàn giao" }, { key: "nghiem-thu", label: "Nghiệm thu" }, { key: "chi-phi", label: "Chi phí & lợi nhuận", cost: true }, { key: "tai-lieu", label: "Tài liệu" }, { key: "lich-su", label: "Lịch sử & audit" },
];
export type Opt = [string, string];
export function orderCfg(o: { people?: Opt[]; depts?: Opt[]; accounts?: Opt[] } = {}): ListCfg {
  const m = (r: Record<string, Tone>): Opt[] => Object.entries(r).map(([k, v]): Opt => [k, v[0]]);
  return {
    module: "order", path: "/don-hang", title: "Đơn hàng", unit: "đơn hàng", prefix: "order", exportPath: "/don-hang/xuat", costPerm: "orders.view_cost", fileKinds: ORDER_FILE_KIND,
    searchHint: "Tìm mã đơn, hợp đồng, cơ hội, khách hàng, người phụ trách (có/không dấu)…",
    cols: [
      { key: "code", label: "Mã đơn hàng", type: "text", sort: "code", sub: "opp_name" },
      { key: "contract_code", label: "Hợp đồng", type: "link", href: "/hop-dong?chon={contract_id}", sort: "contract" },
      { key: "account_name", label: "Khách hàng", type: "link", href: "/tai-khoan/{account_id}", sort: "account" },
      { key: "status", label: "Trạng thái", type: "badge", badge: "status", sort: "status" },
      { key: "priority", label: "Ưu tiên", type: "badge", badge: "priority", sort: "priority" },
      { key: "owner_name", label: "Người phụ trách", type: "text", sort: "owner" },
      { key: "lead_name", label: "Phụ trách sản xuất", type: "text" },
      { key: "dept_name", label: "Phòng ban", type: "text" },
      { key: "total", label: "Giá trị đơn", type: "money", align: "right", sort: "total" },
      { key: "accepted_value", label: "Đã nghiệm thu", type: "money", align: "right", sort: "accepted" },
      { key: "remaining_value", label: "Còn lại", type: "money", align: "right" },
      { key: "progress", label: "Tiến độ (WBS)", type: "pct", align: "right", sort: "progress" },
      { key: "delivered_pct", label: "Đã bàn giao", type: "pct", align: "right" },
      { key: "item_count", label: "Số dòng", type: "number", align: "right" },
      { key: "open_revisions", label: "Chỉnh sửa mở", type: "number", align: "right" },
      { key: "start_date", label: "Bắt đầu", type: "date" },
      { key: "due_date", label: "Hạn giao", type: "date", sort: "due" },
      { key: "days_to_due", label: "Còn lại (ngày)", type: "days" },
      { key: "project_code", label: "Dự án", type: "text" },
      { key: "planned_cost", label: "Giá vốn dự kiến", type: "money", align: "right", cost: true },
      { key: "cost", label: "Chi phí thực tế", type: "money", align: "right", cost: true },
      { key: "planned_profit", label: "Lợi nhuận dự kiến", type: "money", align: "right", cost: true },
      { key: "created_at", label: "Ngày tạo", type: "date", sort: "created" },
    ],
    defaultCols: ["contract_code", "account_name", "status", "priority", "owner_name", "total", "accepted_value", "progress", "delivered_pct", "open_revisions", "due_date", "days_to_due"],
    fixedCol: "code", sorts: ["code", "account", "contract", "owner", "status", "total", "accepted", "due", "progress", "priority", "created"], defaultSort: "created",
    filters: [
      { name: "status", label: "Trạng thái", type: "multi", options: m(ORDER_STATUS) }, { name: "priority", label: "Ưu tiên", type: "select", options: m(PRIORITY) }, { name: "overdue", label: "Quá hạn", type: "select", options: [["yes", "Quá hạn"], ["no", "Không quá hạn"]] },
      { name: "owner", label: "Người phụ trách", type: "select", options: o.people ?? [] }, { name: "lead", label: "Phụ trách sản xuất", type: "select", options: o.people ?? [] }, { name: "dept", label: "Phòng ban", type: "select", options: o.depts ?? [] }, { name: "account", label: "Khách hàng", type: "select", options: o.accounts ?? [] },
      { name: "value_min", label: "Giá trị từ (₫)", type: "number" }, { name: "value_max", label: "Giá trị đến (₫)", type: "number" },
      { name: "due_from", label: "Hạn giao từ ngày", type: "date" }, { name: "due_to", label: "Hạn giao đến ngày", type: "date" }, { name: "created_from", label: "Tạo từ ngày", type: "date" }, { name: "created_to", label: "Tạo đến ngày", type: "date" },
    ],
    quick: [{ key: "", label: "Tất cả" }, { key: "draft", label: "Chờ xác nhận" }, { key: "active", label: "Chờ sản xuất" }, { key: "in_production", label: "Đang sản xuất" }, { key: "quality_check", label: "Kiểm tra chất lượng" }, { key: "customer_review", label: "Chờ khách duyệt" },
      { key: "revision", label: "Chỉnh sửa" }, { key: "delivery", label: "Bàn giao" }, { key: "accepted", label: "Đã nghiệm thu" }, { key: "completed", label: "Hoàn thành" }, { key: "overdue", label: "Quá hạn" }, { key: "due_soon", label: "Sắp đến hạn" }, { key: "on_hold", label: "Tạm dừng" }, { key: "mine", label: "Của tôi" }],
    badges: { status: ORDER_STATUS, priority: PRIORITY },
    defaultKpis: ["total", "pending_confirm", "in_progress", "quality_check", "customer_review", "revision", "delivered", "accepted", "overdue", "due_soon", "total_value", "accepted_value"],
  };
}
