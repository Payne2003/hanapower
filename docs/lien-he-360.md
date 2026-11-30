# Liên hệ → Contact 360

Route: `/lien-he` (danh sách + thanh chi tiết bên phải), `/lien-he/[id]` (trang đầy đủ), `/lien-he/trung-lap` (hàng đợi trùng lặp, so sánh, gộp, lịch sử gộp), `/lien-he/bao-cao`, `/lien-he/cau-hinh` (chấm điểm, automation, nhãn, lịch sử nhập), `/lien-he/xuat` (CSV / Excel), `/lien-he/tep/[id]` (tải / xem tệp), `/lien-he/tep/tai-len` (tải tệp lên).
Nhánh: `claude/internal-task-management-app-mau8my` · Migration mới: `20261127000995_contact_360.sql` (schema), `20261127000996_contact_360_read.sql` (đọc / điểm / báo cáo), `20261127000997_contact_360_write.sql` (ghi / gộp / automation). Workflow “Cập nhật cơ sở dữ liệu cloud” tự áp dụng khi gộp vào `main`.

## 1. Nguyên tắc
- Xây **trong** HanaPower, dùng lại kiến trúc Customer 360: `app.contact_rows()` là nguồn số liệu duy nhất (danh sách, KPI, chi tiết, báo cáo, điểm, cờ trùng đều đọc từ đây nên không lệch nhau); quyền và quy tắc nằm ở CSDL (RLS + hàm `SECURITY DEFINER`, `set search_path = ''`); giao diện chỉ ẩn / hiện nút.
- Dùng lại bảng `contacts`, `accounts`, `opportunities`, `quotes`, `contracts`, `orders`, `projects`, `tasks`, `crm_notes`, `account_activities`, `audit_logs`, `saved_views`, `user_prefs`, `notifications`. Không tạo CRM riêng, không dữ liệu giả; không có nút / tab / biểu đồ trang trí.
- Chỉ **thêm** cột / bảng; không xóa dữ liệu cũ. Liên hệ cũ được cấp mã `LH0001…`; trạng thái suy từ dữ liệu thật (có cơ hội liên quan → “Đang tương tác”, còn lại “Mới tạo”). Liên hệ đã gắn công ty được ghi vào lịch sử công tác hiện tại.
- Không bao giờ tự gộp, tự gán vai trò, tự suy quan hệ từ chức danh, tự gửi email / tin nhắn ra ngoài.

## 2. Chức năng đã làm
| Nhóm | Nội dung |
|---|---|
| KPI | 15 chỉ số từ CSDL (tổng, đang hoạt động, mới trong tháng + tăng trưởng, VIP/chiến lược, ra quyết định, đại diện chính, tiềm năng, cần chăm sóc, lâu chưa tương tác, có lịch hẹn hôm nay, đã nghỉ / không hiệu lực, nghi trùng, tăng trưởng, tỷ lệ hồ sơ hoàn thiện, tỷ lệ chăm sóc đúng hạn). Bấm KPI để lọc; người dùng tự chọn KPI hiển thị (lưu riêng). Không đủ dữ liệu → hiện “Chưa có dữ liệu”, không bịa số. |
| Danh sách | Tìm / lọc / sắp xếp / phân trang **phía máy chủ**; tìm tên **không phân biệt dấu**, tìm số điện thoại theo dạng chuẩn (`+84 901…` = `0901…`); 32 cột, ẩn / hiện, đổi thứ tự (mũi tên hoặc kéo-thả), **đổi độ rộng cột** (kéo mép), cột Liên hệ ghim trái, lưu cấu hình cột riêng từng người; chọn nhiều dòng; sửa nhanh trạng thái / ưu tiên ngay trên bảng; hàng loạt: giao người phụ trách, đổi trạng thái, gắn / bỏ nhãn, lưu trữ / khôi phục, xuất dòng đã chọn; góc nhìn đã lưu (riêng hoặc dùng chung) + góc nhìn mặc định. |
| Bộ lọc | AND / OR: công ty, ngành, phòng ban, chức danh, cấp quản lý, người phụ trách (của tôi / chưa giao), nhóm (phòng ban người phụ trách), nguồn, vai trò Buying Committee, mức ảnh hưởng, trạng thái, ưu tiên, phân loại quan hệ, nhãn, khu vực, khoảng điểm ảnh hưởng / tương tác, khoảng ngày tạo / tương tác gần nhất, lâu chưa chăm sóc, có lịch hẹn hôm nay, nghi trùng, đang có cơ hội; 13 góc nhìn nhanh có số đếm. |
| Kiểu xem | Bảng · Thẻ · Kanban (kéo thả đổi trạng thái vòng đời) · Organization View (công ty → phòng ban) · Relationship Map toàn cục (quan hệ thật giữa các liên hệ đang lọc). |
| Contact 360 | Thanh bên phải (kéo đổi độ rộng, thu gọn / mở rộng, mở toàn màn hình, Esc đóng và trả tiêu điểm; ngăn trượt trên màn hẹp) + trang đầy đủ, URL trực tiếp. **12 tab**: Tổng quan · Công ty & tổ chức · Sơ đồ quan hệ · Buying Committee · Cơ hội · Báo giá/Hợp đồng/Đơn hàng · Dự án · Công việc & lịch hẹn · Lịch sử tương tác · Hồ sơ & tài liệu · Chăm sóc & hỗ trợ · Nhật ký thay đổi (+ tab Chỉnh sửa cho người có quyền). Nút nhanh chỉ hiện khi thật sự dùng được (gọi / email ẩn khi “Không liên hệ”). |
| Tổng quan | Ảnh đại diện + danh thiếp (tải lên, ≤ 2 MB), điểm ảnh hưởng và điểm tương tác **tách riêng** kèm bảng thành phần / dữ liệu / tỷ trọng, vòng đời + lịch sử, ngày sinh **chỉ hiện với quyền `contacts.view_pii`**, ghi chú, giao người phụ trách, lưu trữ / khôi phục, cảnh báo (không liên hệ, nghi trùng, lâu chưa chăm sóc, đã chuyển công tác). |
| Công ty & tổ chức | Công ty hiện tại, quản lý trực tiếp, đại diện chính, **lịch sử công tác** (đổi công ty / chức danh tự ghi, thêm công ty đã từng làm), đồng nghiệp cùng công ty. |
| Sơ đồ quan hệ | SVG: kéo nền, cuộn / nút ± thu phóng, kéo nút, bấm nút / đường để xem, thêm / sửa / xóa, lọc theo phòng ban và cơ hội, nét đứt = chưa xác minh; đánh dấu “đã xác minh” **bắt buộc có nguồn**. Chỉ vẽ quan hệ người dùng khai báo (báo cáo cho, được giới thiệu bởi, có ảnh hưởng tới, làm việc cùng, là trợ lý của). |
| Buying Committee | 10 vai trò (Decision Maker, Economic Buyer, Champion, Influencer, Technical Buyer, End User, Procurement, Legal, Gatekeeper, Unknown); một người nhiều vai trò trong cùng cơ hội và tham gia nhiều cơ hội; mức ảnh hưởng, đã xác minh + nguồn; lịch sử thay đổi vai trò; thấy thành viên khác của ủy ban. |
| Chứng từ / Dự án | Vai trò trên báo giá / hợp đồng / đơn hàng (người nhận báo giá, xác nhận, ký, phê duyệt, nhận bàn giao, phụ trách thanh toán) và vai trò trong dự án — **chỉ khi được gán rõ ràng**. |
| Tương tác | Dòng thời gian thống nhất (tương tác, ghi chú, công việc, cơ hội, Buying Committee, báo giá, hợp đồng, ticket, trạng thái, thay đổi hồ sơ) có lọc theo loại + tìm nội dung; ghi tương tác (loại, chiều, kết quả, cơ hội liên quan, ngày theo dõi). Công việc / lịch hẹn dùng chung module Công việc. |
| Tài liệu | Kéo-thả **nhiều tệp**, tiến độ từng tệp, xem trước PDF / ảnh, tải xuống, phân loại, **phiên bản** (cùng tên → v2, v3…), người tải, dung lượng. Kiểm tra máy chủ: phần mở rộng, chữ ký tệp (magic bytes), ≤ 10 MB, từ chối tệp thực thi; nội dung nằm trong CSDL — **không có đường dẫn công khai**; mọi lượt tải kiểm tra quyền (`crm.files` + phạm vi liên hệ) và ghi nhật ký. |
| Hỗ trợ | Ticket (hỗ trợ / khiếu nại / phản hồi) có mã `TK####`, ưu tiên → hạn SLA (Khẩn 4h, Cao 8h, Thường 24h, Thấp 72h), trạng thái, kết quả xử lý, mức hài lòng 1–5 (chỉ khi đã xử lý). Khiếu nại của liên hệ “chiến lược” báo cho quản lý. |
| Trùng lặp & gộp | Phát hiện theo email / điện thoại chuẩn hóa / họ tên có-không dấu (+ cùng công ty, cùng chức danh) → mức Mạnh / Có khả năng / Cần kiểm tra; cảnh báo ngay khi nhập; hàng đợi, so sánh cạnh nhau, chọn hồ sơ giữ lại, chọn giá trị từng trường, **xem trước ảnh hưởng**, “Không phải trùng” / “Giữ cả hai”. Gộp trong **một giao dịch**, chuyển tương tác, công việc, ghi chú, cơ hội, vai trò, tài liệu, dự án, ticket, nhãn, quan hệ, lịch sử công tác; ghi nhật ký; **khôi phục được**. Không tự gộp. |
| Chấm điểm | 0–100, **hai điểm riêng**: ảnh hưởng (vai trò + mức ảnh hưởng *đã xác minh*) và tương tác (tần suất 90 ngày, độ gần đây, phản hồi, hài lòng, dự án, cơ hội, hồ sơ đầy đủ). Trọng số / ngưỡng / số ngày cấu hình được; hiển thị lý do + dữ liệu + thời điểm tính; thiếu dữ liệu → “Chưa đủ dữ liệu” (không tính điểm); phân loại: Chiến lược / Quan trọng / Tiềm năng / Thông thường / Cần chăm sóc / Mất tương tác. Không dùng thuộc tính nhạy cảm. |
| Vòng đời | 11 trạng thái (Mới tạo → … → Đã lưu trữ), có lịch sử + ghi chú, tách khỏi Lead / Cơ hội; đổi trạng thái đơn lẻ, hàng loạt, Kanban. |
| Automation | 12 quy tắc cấu hình được (bật / tắt, tham số, người nhận): lâu chưa chăm sóc, nhắc lịch hẹn, theo dõi sau cuộc họp, chờ phản hồi báo giá, hồ sơ thiếu thông tin, nghi trùng, mất tương tác, việc chăm sóc định kỳ, đổi người phụ trách, sinh nhật (chỉ khi bật + có ngày sinh + không từ chối), xác minh khi chuyển công tác, khiếu nại liên hệ chiến lược. Idempotent (mỗi sự kiện một lần), thử lại tối đa 3 lần, có nhật ký chạy, “chạy ngay”. **Chỉ thông báo trong ứng dụng / tạo công việc** — không gửi email / tin nhắn ngoài. |
| Kênh & đồng ý | Kênh ưu tiên, trạng thái đồng ý (+ thời điểm, nguồn), “Không liên hệ”, “Không gọi”. |
| Nhập / Xuất | Nhập: dùng trình nhập hiện có (mẫu, xem trước, kiểm tra email, chuẩn hóa điện thoại, đối chiếu công ty, phát hiện trùng email / **điện thoại** / họ tên + công ty, lỗi theo dòng) + **lịch sử nhập** (tệp, tổng, thêm, bỏ qua, lỗi). Xuất: CSV (UTF-8 BOM) và **Excel**, theo bộ lọc / dòng chọn / cột chọn; chống chèn công thức (`= + - @`); không xuất ngày sinh; ghi nhật ký `contact.export`. |
| Báo cáo | Tăng trưởng theo tháng, theo công ty / ngành / chức danh / nguồn / trạng thái / phân loại, theo nhân viên (chăm sóc, tỷ lệ phản hồi), mức hoàn thiện hồ sơ, lâu chưa chăm sóc, nguy cơ mất tương tác, cơ hội theo vai trò + độ phủ Buying Committee, chất lượng dữ liệu, tỷ lệ nghi trùng; lọc khoảng thời gian; bấm dòng để xem danh sách nguồn. |

## 3. Quyền
| Quyền | Ý nghĩa | system_admin | manager | team_lead | accountant |
|---|---|:-:|:-:|:-:|:-:|
| `crm.view` | Xem liên hệ | ✔ | ✔ | ✔ | ✔ |
| `crm.manage` | Tạo / sửa, tương tác, quan hệ, vai trò, ticket | ✔ | ✔ | ✔ | — |
| `crm.view_all` | Xem toàn doanh nghiệp (thiếu: chỉ liên hệ mình phụ trách hoặc thuộc khách mình được xem — kể cả khi gọi API / biết ID) | ✔ | ✔ | ✔ | ✔ |
| `crm.assign` | Giao / đổi người phụ trách | ✔ | ✔ | ✔ | — |
| `crm.export` | Xuất dữ liệu | ✔ | ✔ | ✔ | ✔ |
| `crm.archive` | Lưu trữ, khôi phục, xem lưu trữ | ✔ | ✔ | — | — |
| `crm.audit` | Xem nhật ký thay đổi | ✔ | ✔ | — | — |
| `crm.settings` | Cấu hình chấm điểm | ✔ | ✔ | — | — |
| `crm.files` *(mới)* | Xem / tải / tải lên / xóa tài liệu liên hệ | ✔ | ✔ | ✔ | — |
| `contacts.view_pii` *(mới)* | Xem / sửa ngày sinh | ✔ | ✔ | — | — |
| `contacts.merge` *(mới)* | Xem hàng đợi trùng, gộp, khôi phục gộp | ✔ | ✔ | — | — |
| `contacts.automation` *(mới)* | Cấu hình / chạy automation, xem nhật ký chạy | ✔ | ✔ | — | — |
| `finance.view` | Xem giá trị cơ hội / chứng từ ở tab liên quan | ✔ | ✔ | — | ✔ |

Các nhóm “Giám đốc / Trưởng phòng / Sale / Marketing / CSKH …” trong yêu cầu được ánh xạ vào vai trò hiện có; quyền mới chỉ gán cho vai trò có sẵn nên hành vi hiện tại không đổi. Quản trị chỉnh ở Cài đặt → vai trò.

## 4. Cơ sở dữ liệu
### Trước → sau
- `contacts`: thêm `code` (unique theo doanh nghiệp, trigger tự cấp), `nickname`, `preferred_channel`, `work_address`, `province`, `management_level`, `source_id`, `influence` + `influence_verified` + `influence_source`, `status` (enum `contact_status`) + `status_changed_at`, `priority`, `next_care_date`, `consent_status` / `consent_at` / `consent_source`, `do_not_contact`, `avatar_file_id`, `card_file_id`, `merged_into_id`.
- `account_activities`: dùng chung cho liên hệ — `account_id` nay nullable (ràng buộc: có công ty hoặc liên hệ), thêm `opportunity_id`, `direction`, `result`, `follow_up_date`, `file_id`; mở rộng loại (`message`, `appointment`, `feedback`).
- Bảng mới: `contact_labels`, `contact_label_links`, `contact_affiliations`, `contact_relationships`, `opportunity_contacts`, `opportunity_contact_history`, `document_contacts`, `project_contacts`, `contact_status_history`, `support_tickets`, `crm_files`, `crm_file_blobs`, `contact_dup_decisions`, `contact_merges`, `contact_score_settings`, `automation_rules`, `automation_runs`, `automation_state`, `import_runs`. `saved_views`: thêm scope `contact`. `org_counters`: `last_contact_no`, `last_ticket_no`.
- Chính sách đọc `contacts` theo phạm vi (xem toàn bộ / mình phụ trách / thuộc khách được xem); bảng con kiểm tra qua `app.can_see_contact()`; tệp chỉ đọc được khi có quyền; trigger `contacts_audit_*` ghi `contact.create / update / owner_change / company_change / title_change / status_change / archive / restore / merge` với giá trị trước–sau.
- Chỉ mục: `contacts(org,status|owner|created)`, GIN email, tên chuẩn hóa; `contact_affiliations(account)`, `opportunity_contacts(contact)`, `document_contacts(contact)`, `project_contacts(contact)`, `support_tickets(contact|account)`, `crm_files(entity)`, `account_activities(contact, occurred_at)`.

### Quan hệ
```mermaid
erDiagram
  accounts ||--o{ contacts : "account_id (hiện tại)"
  contacts ||--o{ contact_affiliations : "lịch sử công tác"
  accounts ||--o{ contact_affiliations : ""
  contacts ||--o{ contact_relationships : "from / to"
  contacts ||--o{ opportunity_contacts : "Buying Committee"
  opportunities ||--o{ opportunity_contacts : ""
  opportunity_contacts ||--o{ opportunity_contact_history : ""
  contacts ||--o{ document_contacts : "vai trò chứng từ"
  quotes ||--o{ document_contacts : "doc_type=quote"
  contracts ||--o{ document_contacts : "doc_type=contract"
  orders ||--o{ document_contacts : "doc_type=order"
  contacts ||--o{ project_contacts : ""
  projects ||--o{ project_contacts : ""
  contacts ||--o{ account_activities : "tương tác"
  contacts ||--o{ support_tickets : "hỗ trợ / SLA"
  contacts ||--o{ crm_files : "tài liệu"
  crm_files ||--|| crm_file_blobs : "nội dung"
  contacts ||--o{ contact_label_links : ""
  contact_labels ||--o{ contact_label_links : ""
  contacts ||--o{ contact_status_history : "vòng đời"
  contacts ||--o{ contact_merges : "kept / merged"
  contacts ||--o{ contact_dup_decisions : "không trùng / giữ cả hai"
  contacts ||--o{ tasks : "related_type=contact"
  contacts }o--|| profiles : "owner_id"
```

### API (RPC; tất cả kiểm tra quyền trong CSDL)
Đọc: `contact_list`, `contact_kpis`, `contact_detail`, `contact_timeline`, `contact_history`, `contact_report`, `contact_dup_list`, `contact_duplicates`, `contact_merge_preview`, `contact_merge_list`, `get_crm_file`.
Ghi: `save_contact`, `set_contact_status`, `set_contacts_status`, `assign_contacts`, `archive_contacts`, `restore_contacts`, `save_contact_label`, `delete_contact_label`, `label_contacts`, `save_affiliation`, `delete_affiliation`, `save_relationship`, `delete_relationship`, `set_opportunity_contact`, `remove_opportunity_contact`, `add_document_contact`, `remove_document_contact`, `add_project_contact`, `remove_project_contact`, `log_contact_activity`, `save_ticket`, `add_crm_file`, `delete_crm_file`, `log_crm_file_download`, `dismiss_contact_dup`, `merge_contacts`, `restore_contact_merge`, `save_contact_score_settings`, `save_automation_rule`, `run_contact_automations`, `log_contact_export`, `log_import_run`, `save_contact_view`. Dùng lại `set_pref`, `save_task`, `delete_view`.
Route handler: `GET /lien-he/xuat` (CSV / `?dinhdang=xlsx`), `GET /lien-he/tep/[id]`, `POST /lien-he/tep/tai-len` (kiểm tra Origin chống CSRF, chữ ký tệp, quyền ở CSDL).

## 5. Kiểm thử (kết quả thật)
- `tests/db/contacts360.test.ts`: **25 bài** — quyền / phạm vi (kể cả truy vấn bảng trực tiếp), che ngày sinh, chuẩn hóa điện thoại / email, lịch sử công ty, giao người phụ trách, vòng đời, nhãn, quan hệ, Buying Committee (nhiều vai trò / nhiều cơ hội), vai trò chứng từ / dự án, tương tác + dòng thời gian, ticket + SLA, tệp + phiên bản + quyền, phát hiện trùng, **gộp không mất dữ liệu + khôi phục**, chấm điểm (không đủ dữ liệu → không điểm), automation (idempotent), danh sách / tìm / lọc, KPI = CSDL, báo cáo, góc nhìn / nhật ký xuất / nhập, **hiệu năng 5.000 liên hệ**.
- `tests/e2e/contacts360.spec.ts`: **14 bài** — KPI = CSDL + tìm không dấu / số điện thoại + sắp xếp / phân trang, tạo liên hệ có cảnh báo trùng + 12 tab không lỗi, panel + Esc + toàn màn hình, đổi công ty giữ lịch sử + tương tác + lọc, Buying Committee nhiều vai trò, sơ đồ quan hệ (nét đứt, xác minh cần nguồn, thu phóng), tài liệu (nhiều tệp, từ chối tệp thực thi, người không quyền bị chặn, nhật ký tải), ticket SLA + công việc, hàng loạt + nhãn + AND/OR + sửa nhanh + cột riêng + 5 kiểu xem, trùng → so sánh → gộp → khôi phục, xuất CSV / Excel chống công thức + quyền + báo cáo, cấu hình (kiểm tra hợp lệ, automation, chạy ngay), Contact 360 ↔ Customer 360 + hồi quy, điện thoại 390px không tràn ngang.
- Hiệu năng (5.000 liên hệ, máy kiểm thử): danh sách một trang và tìm kiếm trong ngưỡng kiểm tra của bài hiệu năng; hàng đợi trùng lặp ≈ 1,3 s (tính theo từng lần mở).
- Toàn bộ: vitest **205/205** (39 unit + 166 CSDL, gồm 25 bài Contact 360), Playwright **90/90** (gồm 14 bài Contact 360 và hồi quy các phân hệ khác); `tsc`, `eslint`, `next build` sạch.

## 6. Triển khai
1. Gộp nhánh vào `main` → workflow “Cập nhật cơ sở dữ liệu cloud” tự áp dụng 3 migration (hoặc chạy tay workflow đó). Migration cần extension `unaccent` (có sẵn trên Supabase; tạo trong schema `extensions`).
2. Dữ liệu cũ: mã `LH…`, trạng thái và lịch sử công tác hiện tại được điền tự động; xem lại trạng thái các liên hệ quan trọng.
3. Cấp quyền mới (`crm.files`, `contacts.view_pii`, `contacts.merge`, `contacts.automation`) cho vai trò đặc thù nếu doanh nghiệp đã tùy chỉnh quyền. Automation mặc định **tắt** (trừ 2 quy tắc theo sự kiện); bật ở `/lien-he/cau-hinh`.

## 7. Rollback
Chỉ dùng khi cần gỡ hẳn tính năng (mất dữ liệu mới: vai trò Buying Committee, quan hệ, tệp, ticket, lịch sử gộp, cấu hình). **Sao lưu trước.** Nên sửa tiến bằng migration mới thay vì gỡ.
```sql
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'contact_list','contact_kpis','contact_detail','contact_timeline','contact_history','contact_report','contact_dup_list','contact_duplicates','contact_merge_preview','contact_merge_list','get_crm_file',
    'save_contact','set_contact_status','set_contacts_status','assign_contacts','archive_contacts','restore_contacts','save_contact_label','delete_contact_label','label_contacts','save_affiliation',
    'delete_affiliation','save_relationship','delete_relationship','set_opportunity_contact','remove_opportunity_contact','add_document_contact','remove_document_contact','add_project_contact',
    'remove_project_contact','log_contact_activity','save_ticket','add_crm_file','delete_crm_file','log_crm_file_download','dismiss_contact_dup','merge_contacts','restore_contact_merge',
    'save_contact_score_settings','save_automation_rule','run_contact_automations','log_contact_export','log_import_run','save_contact_view']) loop
    execute 'drop function ' || r.sig; end loop; end $$;
drop trigger if exists contacts_audit_ins on public.contacts; drop trigger if exists contacts_audit_upd on public.contacts; drop trigger if exists contacts_code on public.contacts;
drop trigger if exists support_tickets_code on public.support_tickets;
drop function if exists app.trg_contact_audit(), app.trg_contact_code(), app.trg_ticket_code(), app.contact_rows(boolean, uuid[]), app.contact_dup_pairs(uuid), app.contact_completeness(public.contacts),
  app.merge_move_plan(uuid, uuid), app.dedup_arr(text[]), app.rule_on(uuid, text), app.rule_param(uuid, text, text, numeric), app.rule_targets(uuid, text, uuid),
  app.auto_claim(uuid, text, text, uuid, text, text), app.auto_notify(uuid, text, text, uuid, text, text, text, uuid), app.can_see_contact(uuid), app.can_see_doc(text, uuid), app.name_key(text, text), app.contact_name(text, text), app.clean_phone(text) cascade;
drop table if exists public.automation_runs, public.automation_state, public.automation_rules, public.import_runs, public.contact_merges, public.contact_dup_decisions, public.contact_score_settings,
  public.crm_file_blobs, public.crm_files, public.support_tickets, public.contact_status_history, public.project_contacts, public.document_contacts, public.opportunity_contact_history,
  public.opportunity_contacts, public.contact_relationships, public.contact_affiliations, public.contact_label_links, public.contact_labels cascade;
alter table public.account_activities drop constraint if exists account_activities_target;
alter table public.account_activities drop column opportunity_id, drop column direction, drop column result, drop column follow_up_date, drop column file_id;
delete from public.account_activities where account_id is null;
alter table public.account_activities alter column account_id set not null;
alter table public.saved_views drop constraint saved_views_scope_check, add constraint saved_views_scope_check check (scope in ('project', 'finance', 'account'));
alter table public.contacts drop column code, drop column nickname, drop column preferred_channel, drop column work_address, drop column province, drop column management_level, drop column source_id,
  drop column influence, drop column influence_verified, drop column influence_source, drop column status, drop column status_changed_at, drop column priority, drop column next_care_date,
  drop column consent_status, drop column consent_at, drop column consent_source, drop column do_not_contact, drop column avatar_file_id, drop column card_file_id, drop column merged_into_id;
drop type public.contact_status;
delete from public.role_permissions where permission in ('crm.files','contacts.view_pii','contacts.merge','contacts.automation');
-- khôi phục chính sách đọc contacts như migration 990 (org + chưa xóa + phạm vi khách được xem)
```
Sau đó đưa `app.next_no` về bản ở migration 0990 và xóa dòng 0995–0997 khỏi bảng theo dõi migration. Chính sách đọc `contacts_sel` cần tạo lại đúng như bản trong migration 0990.

## 8. Chưa làm / hạn chế (nói rõ, không giả định)
- **Nhập: chưa “cập nhật bản ghi đã có” (insert-or-update)** — trình nhập hiện có chỉ thêm mới và bỏ qua dòng trùng (có báo lý do từng dòng); chưa có ánh xạ cột thủ công (cột nhận theo tên tiêu đề) và chưa xử lý nền cho tệp rất lớn (giới hạn 5.000 dòng / 10 MB mỗi lần).
- **Chi nhánh**: hệ thống chưa có bảng chi nhánh nên không có bộ lọc / phạm vi theo chi nhánh; phạm vi truy cập hiện: toàn doanh nghiệp, hoặc liên hệ mình phụ trách / thuộc khách mình được xem. Lọc “nhóm” dùng phòng ban của người phụ trách.
- **Tích hợp Zalo / cuộc gọi / email thật** chưa có (không có kết nối sẵn): hệ thống chỉ **ghi nhận** tương tác thủ công và tạo thông báo trong ứng dụng; không gửi tin ra ngoài. Nút “Gọi / Gửi email” là liên kết `tel:` / `mailto:` của thiết bị.
- Tên trạng thái vòng đời là cố định (chưa cho doanh nghiệp đổi tên / thêm trạng thái); đã có lịch sử và quy tắc chuyển.
- Ghim thêm cột ngoài cột Liên hệ chưa làm (đã có: ẩn / hiện, đổi thứ tự kéo-thả, đổi độ rộng kéo mép, lưu cấu hình riêng).
- Quét mã độc ngoài kiểm tra chữ ký / phần mở rộng / kích thước chưa có; giới hạn tốc độ (rate limit) riêng cho API chưa thêm (dựa giới hạn nền tảng); CSRF: server action của Next.js kiểm tra Origin, route tải lên tự kiểm tra Origin.
- Phát hiện trùng tính theo từng lần mở danh sách / hàng đợi (≈ 1,3 s ở 5.000 liên hệ); chưa lưu sẵn bảng cặp trùng. Hiển thị tên theo thứ tự “Họ Tên” (dữ liệu mẫu cũ lưu họ / tên ngược nên hiện “Hà Thu”).
- Liên hệ chưa có công ty và chưa giao người phụ trách chỉ người có `crm.view_all` thấy được.
- Tab Báo giá / Hợp đồng / Đơn hàng: chưa có luồng tự động nhắc theo trạng thái chứng từ ngoài 2 quy tắc đã làm (nhắc phản hồi báo giá, theo dõi sau họp).
- Tab “tài liệu / ticket” cho **tài khoản** (Customer 360) dùng được cùng bảng `support_tickets` / `crm_files` nhưng chưa dựng giao diện.
