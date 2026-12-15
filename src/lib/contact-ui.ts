// Hằng số và hàm thuần dùng chung (máy chủ + trình duyệt) của phân hệ Liên hệ / Contact 360.

export type StatusKey = "new" | "verified" | "approaching" | "interacting" | "caring" | "active" | "paused" | "lost_contact" | "moved" | "invalid" | "archived";

/** Vòng đời liên hệ — tách biệt với trạng thái Lead / Cơ hội. Thứ tự = thứ tự cột Kanban. */
export const STATUSES: { key: StatusKey; label: string; color: string; tone: string }[] = [
  { key: "new", label: "Mới tạo", color: "var(--chart-slate)", tone: "bg-slate-100 text-slate-700" },
  { key: "verified", label: "Đã xác minh", color: "var(--chart-ocean)", tone: "bg-sky-50 text-sky-700" },
  { key: "approaching", label: "Đang tiếp cận", color: "var(--chart-blue)", tone: "bg-indigo-50 text-indigo-700" },
  { key: "interacting", label: "Đang tương tác", color: "var(--chart-violet)", tone: "bg-violet-50 text-violet-700" },
  { key: "caring", label: "Đang chăm sóc", color: "var(--chart-mint)", tone: "bg-teal-50 text-teal-700" },
  { key: "active", label: "Liên hệ tích cực", color: "var(--chart-green)", tone: "bg-emerald-50 text-emerald-700" },
  { key: "paused", label: "Tạm ngừng liên hệ", color: "var(--chart-amber)", tone: "bg-amber-50 text-amber-700" },
  { key: "lost_contact", label: "Mất liên lạc", color: "var(--warning-ink)", tone: "bg-orange-50 text-orange-700" },
  { key: "moved", label: "Đã chuyển công tác", color: "var(--chart-rose)", tone: "bg-red-50 text-red-700" },
  { key: "invalid", label: "Không còn hiệu lực", color: "var(--danger-ink)", tone: "bg-red-50 text-red-800" },
  { key: "archived", label: "Đã lưu trữ", color: "var(--line)", tone: "bg-slate-100 text-slate-500" },
];
export const STATUS: Record<string, (typeof STATUSES)[number]> = Object.fromEntries(STATUSES.map((s) => [s.key, s]));

export const PRIORITY: Record<string, { label: string; tone: string }> = {
  high: { label: "Cao", tone: "bg-red-50 text-red-700" }, normal: { label: "Bình thường", tone: "bg-slate-100 text-slate-700" }, low: { label: "Thấp", tone: "bg-sky-50 text-sky-700" },
};
export const CHANNELS: Record<string, string> = { phone: "Điện thoại", email: "Email", zalo: "Zalo", meeting: "Gặp trực tiếp", other: "Khác" };
export const LEVELS: Record<string, string> = { executive: "Ban điều hành", director: "Giám đốc / Trưởng khối", manager: "Trưởng phòng / Quản lý", lead: "Trưởng nhóm", staff: "Nhân viên", other: "Khác" };
export const INFLUENCE: Record<string, { label: string; tone: string }> = {
  unknown: { label: "Chưa xác định", tone: "bg-slate-100 text-slate-600" }, low: { label: "Thấp", tone: "bg-sky-50 text-sky-700" },
  medium: { label: "Trung bình", tone: "bg-amber-50 text-amber-700" }, high: { label: "Cao", tone: "bg-violet-50 text-violet-700" },
};
export const CONSENT: Record<string, string> = { unknown: "Chưa rõ", opted_in: "Đã đồng ý nhận thông tin", opted_out: "Từ chối nhận thông tin" };

/** Phân loại quan hệ (tính từ điểm ảnh hưởng + điểm tương tác; null = chưa đủ dữ liệu). */
export const CLASS: Record<string, { label: string; tone: string }> = {
  strategic: { label: "Chiến lược", tone: "bg-violet-50 text-violet-700" }, important: { label: "Quan trọng", tone: "bg-indigo-50 text-indigo-700" },
  potential: { label: "Tiềm năng", tone: "bg-emerald-50 text-emerald-700" }, normal: { label: "Thông thường", tone: "bg-slate-100 text-slate-700" },
  needs_care: { label: "Cần chăm sóc", tone: "bg-amber-50 text-amber-700" }, lost_interaction: { label: "Mất tương tác", tone: "bg-red-50 text-red-700" },
};

/** Vai trò trong Buying Committee. */
export const ROLES: Record<string, { label: string; short: string; tone: string }> = {
  decision_maker: { label: "Decision Maker — Người ra quyết định", short: "Decision Maker", tone: "bg-violet-50 text-violet-700" },
  economic_buyer: { label: "Economic Buyer — Người phê duyệt ngân sách", short: "Economic Buyer", tone: "bg-indigo-50 text-indigo-700" },
  champion: { label: "Champion — Người ủng hộ nội bộ", short: "Champion", tone: "bg-emerald-50 text-emerald-700" },
  influencer: { label: "Influencer — Người có ảnh hưởng", short: "Influencer", tone: "bg-sky-50 text-sky-700" },
  technical_buyer: { label: "Technical Buyer — Người đánh giá kỹ thuật", short: "Technical Buyer", tone: "bg-teal-50 text-teal-700" },
  end_user: { label: "End User — Người sử dụng", short: "End User", tone: "bg-slate-100 text-slate-700" },
  procurement: { label: "Procurement — Bộ phận mua hàng", short: "Procurement", tone: "bg-amber-50 text-amber-700" },
  legal: { label: "Legal — Bộ phận pháp lý", short: "Legal", tone: "bg-orange-50 text-orange-700" },
  gatekeeper: { label: "Gatekeeper — Người kiểm soát tiếp cận", short: "Gatekeeper", tone: "bg-red-50 text-red-700" },
  unknown: { label: "Unknown — Chưa xác định", short: "Chưa xác định", tone: "bg-slate-100 text-slate-500" },
};
export const REL_KINDS: Record<string, string> = { reports_to: "báo cáo cho", referred_by: "được giới thiệu bởi", influences: "có ảnh hưởng tới", works_with: "làm việc cùng", assistant_of: "là trợ lý của" };
export const DOC_ROLES: Record<string, string> = { quote_recipient: "Người nhận báo giá", confirmer: "Người xác nhận", signer: "Người ký hợp đồng", approver: "Người phê duyệt", handover_receiver: "Người nhận bàn giao", payment_owner: "Người phụ trách thanh toán" };
export const ACTIVITY_KIND: Record<string, string> = { call: "Cuộc gọi", email: "Email", meeting: "Cuộc họp", care: "Chăm sóc", complaint: "Khiếu nại", message: "Tin nhắn ghi nhận", appointment: "Lịch hẹn", feedback: "Phản hồi khách hàng", other: "Khác" };
export const RESULT: Record<string, string> = { responded: "Đã phản hồi", no_answer: "Không nghe máy / không phản hồi", positive: "Tích cực", neutral: "Trung lập", negative: "Tiêu cực", follow_up: "Cần theo dõi" };
export const TICKET_KIND: Record<string, string> = { support: "Hỗ trợ", complaint: "Khiếu nại", feedback: "Phản hồi" };
export const TICKET_STATUS: Record<string, string> = { open: "Mới mở", in_progress: "Đang xử lý", waiting: "Chờ khách", resolved: "Đã xử lý", closed: "Đã đóng" };
export const TICKET_PRIORITY: Record<string, string> = { low: "Thấp", normal: "Bình thường", high: "Cao", urgent: "Khẩn" };
export const FILE_KIND: Record<string, string> = { avatar: "Ảnh đại diện", business_card: "Danh thiếp", profile: "Hồ sơ công việc", meeting_minutes: "Biên bản họp", exchange: "Tài liệu trao đổi", approval: "Tài liệu phê duyệt", other: "Khác" };
export const RULES: { kind: string; label: string; hint: string; params?: { key: "days" | "hours" | "min_pct"; label: string; def: number }[]; event?: boolean }[] = [
  { kind: "uncared", label: "Nhắc liên hệ lâu chưa được chăm sóc", hint: "Thông báo cho người nhận khi không có tương tác trong số ngày cấu hình (mỗi liên hệ một lần mỗi tháng).", params: [{ key: "days", label: "Số ngày", def: 30 }] },
  { kind: "appointment_reminder", label: "Nhắc lịch hẹn", hint: "Thông báo cho người được giao trước giờ hẹn gắn với liên hệ.", params: [{ key: "hours", label: "Trước (giờ)", def: 24 }] },
  { kind: "meeting_follow_up", label: "Nhắc theo dõi sau cuộc họp", hint: "Cuộc họp đã qua mà chưa có tương tác hay công việc tiếp theo.", params: [{ key: "days", label: "Trong (ngày)", def: 3 }] },
  { kind: "quote_response", label: "Nhắc phản hồi báo giá", hint: "Báo giá đã gửi quá số ngày mà chưa có phản hồi.", params: [{ key: "days", label: "Số ngày", def: 5 }] },
  { kind: "incomplete_profile", label: "Cảnh báo hồ sơ thiếu thông tin", hint: "Mức hoàn thiện hồ sơ dưới ngưỡng.", params: [{ key: "min_pct", label: "Dưới (%)", def: 60 }] },
  { kind: "duplicate_suspect", label: "Cảnh báo liên hệ nghi trùng", hint: "Cặp trùng khớp mạnh mới phát hiện." },
  { kind: "lost_interaction", label: "Cảnh báo mất tương tác", hint: "Không tương tác quá số ngày.", params: [{ key: "days", label: "Số ngày", def: 90 }] },
  { kind: "periodic_care_task", label: "Tạo công việc chăm sóc định kỳ", hint: "Cho liên hệ ưu tiên cao / ra quyết định / có vai trò đã xác minh.", params: [{ key: "days", label: "Chu kỳ (ngày)", def: 30 }] },
  { kind: "owner_changed", label: "Thông báo khi đổi người phụ trách", hint: "Theo sự kiện — mặc định bật.", event: true },
  { kind: "birthday", label: "Nhắc sinh nhật", hint: "Chỉ khi có ngày sinh, liên hệ không từ chối nhận thông tin và bạn chủ động bật." },
  { kind: "job_change_verify", label: "Nhắc xác minh khi chuyển công tác", hint: "Tạo công việc xác minh khi đổi trạng thái sang Đã chuyển công tác." },
  { kind: "complaint_strategic", label: "Báo quản lý khi liên hệ chiến lược khiếu nại", hint: "Theo sự kiện — mặc định bật.", event: true },
];

export const QUICK_VIEWS: { key: string; label: string }[] = [
  { key: "", label: "Tất cả" }, { key: "active", label: "Đang hoạt động" }, { key: "new_month", label: "Mới trong tháng" }, { key: "vip", label: "VIP (chiến lược)" },
  { key: "decision", label: "Ra quyết định" }, { key: "primary", label: "Người đại diện chính" }, { key: "potential", label: "Tiềm năng" }, { key: "needs_care", label: "Cần chăm sóc" },
  { key: "uncared", label: "Lâu chưa tương tác" }, { key: "appointment", label: "Có lịch hẹn hôm nay" }, { key: "invalid", label: "Đã nghỉ / không hiệu lực" }, { key: "duplicate", label: "Nghi trùng" },
  { key: "lost", label: "Mất tương tác" }, { key: "mine", label: "Của tôi" },
];
export const QUICK_KEYS = QUICK_VIEWS.map((v) => v.key).filter(Boolean);

export type ColKey = "code" | "name" | "nickname" | "company" | "industry" | "title" | "department" | "level" | "phone" | "phone2" | "email" | "email2" | "channel" | "address" | "province" | "owner" | "team" | "source"
  | "influence" | "inf_score" | "eng_score" | "class" | "status" | "priority" | "primary" | "interaction" | "care" | "opps" | "completeness" | "created" | "updated" | "labels";
export const COLUMNS: { key: ColKey; label: string; sort?: string; align?: "right" }[] = [
  { key: "code", label: "Mã", sort: "code" }, { key: "name", label: "Liên hệ", sort: "name" }, { key: "nickname", label: "Tên gọi" }, { key: "company", label: "Công ty", sort: "company" },
  { key: "industry", label: "Ngành nghề" }, { key: "title", label: "Chức danh", sort: "title" }, { key: "department", label: "Phòng ban", sort: "department" }, { key: "level", label: "Cấp quản lý" },
  { key: "phone", label: "Điện thoại chính" }, { key: "phone2", label: "Điện thoại phụ" }, { key: "email", label: "Email công việc" }, { key: "email2", label: "Email phụ" },
  { key: "channel", label: "Kênh ưu tiên" }, { key: "address", label: "Địa chỉ làm việc" }, { key: "province", label: "Khu vực" }, { key: "owner", label: "Phụ trách", sort: "owner" }, { key: "team", label: "Nhóm phụ trách" },
  { key: "source", label: "Nguồn" }, { key: "influence", label: "Ảnh hưởng" }, { key: "inf_score", label: "Điểm ảnh hưởng", sort: "influence", align: "right" },
  { key: "eng_score", label: "Điểm tương tác", sort: "engagement", align: "right" }, { key: "class", label: "Phân loại" }, { key: "status", label: "Trạng thái", sort: "status" },
  { key: "priority", label: "Ưu tiên", sort: "priority" }, { key: "primary", label: "Đại diện chính" }, { key: "interaction", label: "Tương tác gần nhất", sort: "interaction" },
  { key: "care", label: "Chăm sóc tiếp", sort: "care" }, { key: "opps", label: "Cơ hội", sort: "opps", align: "right" }, { key: "completeness", label: "Hoàn thiện", sort: "completeness", align: "right" },
  { key: "created", label: "Ngày tạo", sort: "created" }, { key: "updated", label: "Cập nhật", sort: "updated" }, { key: "labels", label: "Nhãn" },
];
export const DEFAULT_COLS: ColKey[] = ["code", "name", "company", "title", "phone", "email", "owner", "status", "class", "interaction", "opps"];
export const COL_KEYS = COLUMNS.map((c) => c.key);

export type KpiDef = { key: string; label: string; field: string; kind: "count" | "pct"; link?: string; cmp?: string };
export const KPIS: KpiDef[] = [
  { key: "total", label: "Tổng số liên hệ", field: "total", kind: "count", link: "" },
  { key: "active", label: "Liên hệ đang hoạt động", field: "active", kind: "count", link: "active" },
  { key: "new_month", label: "Liên hệ mới trong tháng", field: "new_month", kind: "count", link: "new_month", cmp: "growth_pct" },
  { key: "vip", label: "Liên hệ VIP (chiến lược)", field: "vip", kind: "count", link: "vip" },
  { key: "decision", label: "Người ra quyết định", field: "decision", kind: "count", link: "decision" },
  { key: "primary", label: "Người đại diện chính", field: "primary", kind: "count", link: "primary" },
  { key: "potential", label: "Liên hệ tiềm năng", field: "potential", kind: "count", link: "potential" },
  { key: "needs_care", label: "Liên hệ cần chăm sóc", field: "needs_care", kind: "count", link: "needs_care" },
  { key: "uncared", label: "Lâu chưa tương tác", field: "uncared", kind: "count", link: "uncared" },
  { key: "appointment", label: "Có lịch hẹn hôm nay", field: "appointment", kind: "count", link: "appointment" },
  { key: "invalid", label: "Đã nghỉ / không hiệu lực", field: "invalid", kind: "count", link: "invalid" },
  { key: "duplicate", label: "Nghi trùng lặp", field: "duplicate", kind: "count", link: "duplicate" },
  { key: "growth", label: "Tăng trưởng so với tháng trước", field: "growth_pct", kind: "pct" },
  { key: "completeness", label: "Tỷ lệ hoàn thiện hồ sơ", field: "completeness_avg", kind: "pct" },
  { key: "care_ontime", label: "Tỷ lệ chăm sóc đúng hạn", field: "care_ontime_pct", kind: "pct" },
];
export const DEFAULT_KPIS = ["total", "active", "new_month", "vip", "decision", "needs_care", "uncared", "duplicate"];

export type Label = { id: string; name: string; color: string };
export type ContactRow = {
  id: string; code: string; first_name: string; last_name: string; full_name: string; salutation: string | null; nickname: string | null; account_id: string | null; account_name: string | null; account_code: string | null;
  industry_id: string | null; industry_name: string | null; job_title: string | null; department: string | null; management_level: string | null; phone: string | null; phone2: string | null; email: string | null; email2: string | null;
  preferred_channel: string | null; work_address: string | null; province: string | null; owner_id: string | null; owner_name: string | null; owner_depts: string[]; source_id: string | null; source_name: string | null;
  influence: string; influence_verified: boolean; is_primary: boolean; is_decision_maker: boolean; status: StatusKey; status_changed_at: string; priority: string; next_care_date: string | null;
  consent_status: string; do_not_contact: boolean; avatar_file_id: string | null; labels: Label[]; created_at: string; updated_at: string; deleted_at: string | null;
  opp_count: number; opp_open: number; committee_roles: string[]; project_count: number; ticket_count: number; ticket_open: number; satisfaction_avg: number | null;
  activity_count: number; activity_90: number; last_interaction: string | null; appointment_today: boolean; completeness: number; uncared: boolean; lost: boolean; dup_level: string | null; dup_count: number;
  influence_score: number | null; engagement_score: number | null; influence_scored: boolean; engagement_scored: boolean; relationship_class: string | null;
};
export type ScoreFactor = { key: string; label: string; score: number | null; weight: number; evaluable: boolean; value: unknown; target: number | null };
export type ContactDetail = ContactRow & {
  score_factors: { engagement: ScoreFactor[]; influence: ScoreFactor[] }; raw: Record<string, unknown>; pii_ok: boolean;
  score_settings: { weights: Record<string, number>; influence_weights: Record<string, number>; thresholds: Record<string, number>; stale_days: number; lost_days: number; computed_at: string };
};
export type ContactList = { total: number; rows: ContactRow[]; counts: Record<string, number> };
export type Kpis = Record<string, number | null>;

export const DETAIL_TABS: { key: string; label: string; needs?: "audit" | "write" }[] = [
  { key: "tong-quan", label: "Tổng quan" }, { key: "cong-ty", label: "Công ty & tổ chức" }, { key: "so-do", label: "Sơ đồ quan hệ" }, { key: "buying-committee", label: "Buying Committee" },
  { key: "co-hoi", label: "Cơ hội" }, { key: "chung-tu", label: "Báo giá · Hợp đồng · Đơn hàng" }, { key: "du-an", label: "Dự án" }, { key: "cong-viec", label: "Công việc & lịch hẹn" },
  { key: "tuong-tac", label: "Lịch sử tương tác" }, { key: "tai-lieu", label: "Hồ sơ & tài liệu" }, { key: "ho-tro", label: "Chăm sóc & hỗ trợ" }, { key: "nhat-ky", label: "Nhật ký thay đổi", needs: "audit" },
];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const fileHref = (id: string | null | undefined, view = true) => (id ? `/lien-he/tep/${id}${view ? "?xem=1" : ""}` : null);
