# HANA Connect — Trung tâm trao đổi nội bộ

Mở rộng module **Trò chuyện** (`/tro-chuyen`). Kiểm toán hiện trạng: `docs/hana-connect-audit.md`.

## Kiến trúc
- **Lưu trước, báo sau**: `chat_send` ghi CSDL rồi mới trả thành công. Realtime/thăm dò chỉ là cách *biết có tin mới*; dữ liệu luôn lấy lại theo **con trỏ `seq`** của từng cuộc trò chuyện (`chat_messages(after=…)`).
- **Idempotent**: duy nhất `(conversation_id, sender_id, client_id)`; gửi lại cùng `client_id` trả về đúng tin cũ (`duplicate=true`).
- **Thứ tự**: `seq` tăng đơn điệu nhờ khóa hàng cuộc trò chuyện.
- **Chưa đọc**: `chat_members.last_read_seq` (đồng bộ mọi thiết bị, không bao giờ lùi trừ khi “đánh dấu chưa đọc”).
- **Mọi ghi qua RPC `security definer`**; bảng chat đã thu hồi quyền trực tiếp; RLS theo thành viên. Quản trị viên **không** tự đọc được kênh riêng tư.
- Dùng lại: `profiles`, `departments`, `projects`/`project_members`, `tasks` (qua `save_task`), `notifications`, `role_permissions`, `app.write_audit`. Thảo luận video (`video_comments`) giữ nguyên.
- Giao diện gọi RPC qua `POST /api/chat` (danh sách RPC cho phép; quyền do CSDL kiểm).

## Bảng
`chat_conversations`, `chat_members`, `chat_messages`, `chat_message_revisions`, `chat_reactions`, `chat_mentions`, `chat_pins`, `chat_bookmarks`.

## RPC
`chat_open_direct`, `chat_create`, `chat_ensure_link_channel(department|project)`, `chat_list`, `chat_unread_total`, `chat_browse`, `chat_join/leave`, `chat_messages`, `chat_send`, `chat_edit`, `chat_delete`, `chat_react`, `chat_mark_read/unread`, `chat_pin(s)`, `chat_bookmark(s)`, `chat_set_pref`, `chat_members`, `chat_directory`, `chat_member_add/remove`, `chat_set_role`, `chat_update`, `chat_search`, `chat_task_from_message`.

## Quyền
`chat.use` (admin, quản lý, trưởng nhóm, content, editor, kế toán, nhân sự), `chat.create_channel` (admin, quản lý, trưởng nhóm), `chat.announce` (admin, quản lý), `chat.admin` (admin; chưa có màn hình quản trị riêng). Vai trò trong kênh: owner / admin / moderator / member / guest / readonly. Cộng tác viên không có quyền Trò chuyện.
- Nhắc tên chỉ tới thành viên của chính cuộc trò chuyện; `@tất cả` cần owner/admin/moderator.
- Thông báo: mỗi cuộc trò chuyện tối đa 1 thông báo chưa đọc mỗi loại (`chat`, `chat_mention`); tắt tiếng/`notify_level` được tôn trọng; gỡ thành viên xóa thông báo chưa đọc của kênh đó.
- Kênh phòng ban/dự án: thành viên thêm sau **không** xem lịch sử cũ (`history_for_new=false`).

## Đã làm
Nhắn trực tiếp, nhóm, kênh công khai/riêng tư, kênh thông báo (chỉ quản trị đăng), kênh theo phòng ban/dự án (RPC); reply, thread, sửa (lưu lịch sử), xóa mềm, reaction, ghim, lưu tin, đánh dấu chưa đọc, tạo công việc từ tin (thẻ đọc trực tiếp từ module Công việc), tìm kiếm không dấu có kiểm quyền, huy hiệu chưa đọc ở menu, gửi lạc quan + gửi lại khi mất mạng, bộ lọc/nhóm/thu gọn, panel thành viên/ghim/đã lưu/tìm kiếm.

## Chưa làm / giới hạn (không giả lập)
- **Gọi thoại/video, phòng họp**: hệ thống chưa có media server → chưa có, không có nút giả.
- **Trợ lý AI**: chưa có dịch vụ AI → chưa có.
- **Realtime phía trình duyệt**: bảng `chat_conversations` đã vào publication nhưng giao diện hiện **thăm dò 3 giây** (20 giây khi tab ẩn) theo con trỏ seq; chưa kiểm chứng Realtime qua gateway.
- Chưa có: tệp đính kèm/giọng nói, thăm dò ý kiến, thẻ CRM/phê duyệt/video, hiện diện (online) và “đang gõ”, tin xác nhận đã đọc theo người, Communication Admin Center, chính sách lưu giữ/xuất dữ liệu, tự động hóa, ảo hóa danh sách dài, kiểm thử tải. Không có mã hóa đầu cuối.
- Chưa triển khai lên cloud/production (chờ yêu cầu).

## Kiểm thử
`tests/db/connect.test.ts` (18), `tests/e2e/connect.spec.ts` (3: hai người dùng thật, mất mạng/gửi lại không trùng, cô lập).
