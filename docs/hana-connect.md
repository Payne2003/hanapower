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

**Mở rộng (migration `…001102_connect_ext`)**
- **Tệp & ghi âm**: tối đa 8 MB, MIME theo danh sách cho phép (ảnh, PDF, Office, văn bản, âm thanh), kiểm tra đầu tệp PDF/PNG/JPEG, hạn mức 100 MB/giờ/người; lưu CSDL (`chat_files`), tải qua `/api/chat/file/[id]` (kiểm quyền thành viên, `nosniff`, CSP sandbox, không phục vụ HTML). Ghi âm dùng `MediaRecorder` của trình duyệt (tối đa 2 phút), gửi như tệp âm thanh; nút chỉ hiện khi trình duyệt hỗ trợ.
- **Thăm dò ý kiến**: 2–10 lựa chọn, một hoặc nhiều lựa chọn, **bỏ phiếu ẩn danh**, đóng thăm dò.
- **Thẻ bản ghi** (video, khách hàng, cơ hội, báo giá, hợp đồng, đơn hàng): `chat_card` chạy `SECURITY INVOKER` nên đọc theo quyền (RLS) của người xem; người không có quyền chỉ thấy “không có quyền xem”. Báo giá chờ duyệt hiện nhãn “Chờ duyệt” và dẫn tới trang báo giá — **không** tạo luồng phê duyệt thứ hai.
- **Hiện diện / đang gõ / đã xem**: nhịp tim 15 giây, online nếu có nhịp trong 45 giây; một dòng mỗi người, không lưu lịch sử; mỗi người có thể ẩn “đang hoạt động” và “đã xem”. “Đã xem” theo từng người chỉ cho cuộc trò chuyện ≤ 30 thành viên.
- **Quản trị** `/tro-chuyen/quan-tri` (quyền `chat.admin`): số liệu, danh sách kênh/nhóm (chỉ siêu dữ liệu; **không** đọc được nội dung riêng tư, tin nhắn trực tiếp không nằm trong danh sách), lưu trữ/khôi phục kênh, nhật ký.
- **Lưu giữ & xuất dữ liệu**: đặt số ngày lưu giữ (30–3650) và bật/tắt cho phép xuất; “Dọn dữ liệu quá hạn” xóa nội dung tin + tệp (chạy khi quản trị bấm — **chưa có tác vụ tự động theo lịch**); xuất JSON phần cuộc trò chuyện mình được xem. Nhật ký chỉ ghi số lượng, không chép nội dung.
- **Realtime (gợi ý)**: giao diện đăng ký `postgres_changes` trên `chat_conversations`; khi báo có đổi thì kéo ngay theo con trỏ seq. Đã kiểm chứng trên stack cục bộ (trạng thái `SUBSCRIBED`, E2E). Vẫn giữ thăm dò dự phòng (15 giây khi Realtime sống, 3 giây khi không, 20 giây khi tab ẩn). Chưa kiểm chứng trên cloud/proxy khác.

## Kiểm thử tải (cục bộ, một máy, không phải sản xuất) — `node scripts/chat-load-test.mjs`
8 người gửi đồng thời 200 tin: ~370–530 tin/giây, độ trễ p50 10–15 ms, p95 ~50 ms; `seq` liên tục 1..200, không trùng, không mất; gửi lại cùng mã 3 lần song song ⇒ 1 bản ghi. Với lịch sử 200.200 tin trong một cuộc trò chuyện (đã ANALYZE): trang mới nhất p50 3 ms, trang cũ 3 ms, đồng bộ tin lỡ 3 ms, danh sách hội thoại ~1 ms, tổng chưa đọc ~1 ms, tìm kiếm ~11 ms. Giới hạn của phép đo: một DB cục bộ, ≤ 8 người dùng đồng thời, chưa đo hàng nghìn kết nối/Realtime. Hệ thống giới hạn 30 tin/10 giây/người nên không thể bơm nhanh hơn từ một tài khoản. Đếm chưa đọc có trần 100 (hiện “99+”); tìm kiếm khớp theo tiền tố từ (không phân biệt dấu).
Phát hiện nhờ phép đo: thiếu chỉ mục khóa ngoại làm xóa cuộc trò chuyện lớn rất chậm (đã bổ sung), và truy vấn phân trang không dùng chỉ mục khi sắp xếp động (đã tách hai nhánh).

## Chưa làm / giới hạn (không giả lập)
- **Gọi thoại/video, phòng họp**: hệ thống chưa có media server (SFU) → chưa có, không có nút giả.
- **Trợ lý AI**: chưa có dịch vụ AI → chưa có.
- **Không có mã hóa đầu cuối**; nội dung lưu trong CSDL của doanh nghiệp, được bảo vệ bằng RLS/RPC.
- Chưa có: tin nhắn thoại có sóng âm/phiên âm, tải tệp lớn theo từng phần (resumable), xem trước tài liệu Office, @nhóm/@phòng ban, thăm dò ẩn danh có hạn chót tự đóng, tác vụ dọn dữ liệu tự động, ảo hóa danh sách rất dài (danh sách tải theo trang 40 tin), phiên bản di động riêng.
- Chưa triển khai các thay đổi mở rộng này lên cloud (chờ yêu cầu).

## Kiểm thử
`tests/db/connect.test.ts` (18) + `tests/db/connect-ext.test.ts` (8); `tests/e2e/connect.spec.ts` (5: nhắn trực tiếp hai người dùng thật, mất mạng/gửi lại không trùng, cô lập, tệp + thăm dò + thẻ + hiện diện + xuất dữ liệu, Realtime + quản trị).
