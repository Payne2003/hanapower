-- =====================================================================
-- 0400 · Chống gian lận / bỏ quên điện thoại qua đêm tại văn phòng
--   Nếu Agent phát hiện điện thoại vẫn nối Wi-Fi trong khung 01:00–05:30,
--   đánh dấu `overnight_seen_date = ngày hôm đó` để chặn tự check-in buổi sáng
--   và hiển thị cảnh báo vàng cho quản lý trên trang Chấm công.
-- =====================================================================

alter table public.wifi_attendance_config
  add column if not exists block_overnight boolean not null default true;

alter table public.staff_wifi_devices
  add column if not exists overnight_seen_date date,
  add column if not exists overnight_seen_at timestamptz;

create index if not exists staff_wifi_devices_overnight_idx
  on public.staff_wifi_devices(org_id, overnight_seen_date)
  where overnight_seen_date is not null;
