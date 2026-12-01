# Audit — HANA Connect (Trò chuyện & phối hợp doanh nghiệp)

Ngày: 2026-12-01 · Căn cứ: `main` sau PR #19.

## 1. Hiện trạng
| Hạng mục | Kết quả kiểm tra |
|---|---|
| Trang `/tro-chuyen` | Chỉ là màn hình trống ("đang được phát triển"). **Chưa có** hội thoại, tin nhắn, bảng CSDL, API. |
| Bảng `channels` | Là **kênh YouTube** của sản xuất video — không liên quan chat. Không được dùng lại. |
| Thảo luận theo video | `video_comments` (video_id, author_id, body) hiển thị trong trang video. **Giữ nguyên làm nguồn lịch sử duy nhất của video**; HANA Connect chỉ liên kết, không tạo bản sao. |
| Thông báo | `notifications` (+ `app.notify_link`, `app.notify_permission`) và badge ở sidebar (`/thong-bao`). Tái sử dụng để báo DM / mention. |
| Công việc | `tasks`, `task_assignees`, RPC `save_task` (kiểm quyền, liên kết `related_type`). Dùng cho "tạo việc từ tin nhắn". |
| Nhân sự / phòng ban | `profiles` (department_id, job_title, is_active), `departments`, `project_members`. |
| Phân quyền | `role_permissions` + `app.has_permission`; RLS theo `app.current_org_id()`. |
| Realtime | Dịch vụ Supabase Realtime có trong stack (cục bộ và cloud) nhưng **mã ứng dụng chưa dùng**; có `lib/supabase/browser.ts`. |
| Lưu tệp | Tệp CRM lưu `bytea` trong `crm_file_blobs` (≤ 10 MB); Supabase Storage có trong stack. Chưa có upload lớn / resumable. |
| Job nền | Không có hàng đợi riêng; dùng RPC + trigger. |
| AI service | **Không có** → không xây AI Assistant. |
| Gọi thoại / video | **Không có** máy chủ media (SFU/TURN) → không tuyên bố gọi video. |

## 2. Quyết định kiến trúc
- Tin nhắn **lưu CSDL (transaction) trước** khi trả thành công; RPC `chat_send` idempotent theo `(conversation, sender, client_id)`; thứ tự theo `seq` tăng đơn điệu **trong từng hội thoại** (khóa dòng hội thoại).
- Realtime chỉ là **gợi ý có cập nhật** (đổi `last_seq` của hội thoại qua `postgres_changes`, đã qua RLS); dữ liệu luôn lấy lại bằng RPC theo con trỏ `seq` → không mất tin khi rớt Realtime; có polling dự phòng khi Realtime không kết nối.
- Mọi ghi qua RPC `security definer`; bảng chat không cấp ghi trực tiếp cho `authenticated`. Kênh riêng tư: kiểm quyền thành viên ở CSDL (đọc, tìm kiếm, thông báo); quản trị hệ thống **không** mặc nhiên đọc tin riêng tư.
- Không tạo bảng trùng: công việc dùng `tasks`; thông báo dùng `notifications`; thảo luận video giữ `video_comments`.

## 3. Phạm vi triển khai (nói rõ)
Làm trong đợt này: nền tảng nhắn tin (DM, nhóm, kênh công khai / riêng tư / thông báo, kênh phòng ban & dự án), tin nhắn idempotent + phân trang con trỏ + đồng bộ tin thiếu, chưa đọc chính xác nhiều thiết bị, reply / thread / reaction / ghim / lưu / sửa / xóa mềm, mention + thông báo không trùng, tìm kiếm có dấu / không dấu theo quyền, tạo công việc từ tin nhắn, giao diện 4 vùng, kiểm thử.
**Chưa làm** (cần hạ tầng hoặc đợt sau): gọi thoại / video / chia sẻ màn hình / họp (thiếu media server), AI Assistant (thiếu AI service), tải tệp lớn resumable, Video Review theo timestamp, thẻ CRM / phê duyệt trong chat, bình chọn, presence nâng cao, Communication Admin Center, load test, E2EE (không có).
