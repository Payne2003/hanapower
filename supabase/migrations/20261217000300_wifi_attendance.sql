-- =====================================================================
-- 0300 · Chấm công tự động qua Wi-Fi văn phòng (không cần bấm nút)
--   Máy tính / thiết bị mạng văn phòng chạy Agent nhẹ quét danh sách
--   thiết bị đang kết nối Wi-Fi (MAC) và gửi định kỳ lên /api/attendance/wifi-sync.
--   Lần đầu thấy thiết bị trong ngày → tự ghi check_in (status = present);
--   các lần thấy tiếp theo (sau min_checkout_minutes) → tự cập nhật check_out.
-- =====================================================================

create table if not exists public.wifi_attendance_config (
  org_id               uuid primary key references public.organizations(id) on delete cascade,
  enabled              boolean not null default false,
  office_ssid          text,
  sync_token_hash      text,
  sync_token_preview   text,
  min_checkout_minutes int not null default 10 check (min_checkout_minutes between 0 and 480),
  active_start_time    text not null default '06:30' check (active_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  active_end_time      text not null default '22:00' check (active_end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  last_sync_at         timestamptz,
  last_sync_host       text,
  last_sync_count      int not null default 0 check (last_sync_count >= 0),
  updated_at           timestamptz not null default now()
);

create index if not exists wifi_attendance_config_token_idx
  on public.wifi_attendance_config(sync_token_hash)
  where sync_token_hash is not null;

create table if not exists public.staff_wifi_devices (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  user_id      uuid not null,
  mac_address  text not null check (mac_address ~ '^([0-9A-F]{2}:){5}[0-9A-F]{2}$'),
  device_label text,
  is_active    boolean not null default true,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (org_id, mac_address),
  foreign key (org_id, user_id) references public.profiles(org_id, id) on delete cascade
);

create index if not exists staff_wifi_devices_org_user_idx
  on public.staff_wifi_devices(org_id, user_id);

create table if not exists public.wifi_seen_devices (
  org_id       uuid not null references public.organizations(id) on delete cascade,
  mac_address  text not null check (mac_address ~ '^([0-9A-F]{2}:){5}[0-9A-F]{2}$'),
  ip_address   text,
  hostname     text,
  office_name  text,
  last_seen_at timestamptz not null default now(),
  primary key (org_id, mac_address)
);

create index if not exists wifi_seen_devices_recent_idx
  on public.wifi_seen_devices(org_id, last_seen_at desc);

create table if not exists public.wifi_office_agents (
  org_id          uuid not null references public.organizations(id) on delete cascade,
  office_name     text not null check (length(trim(office_name)) > 0),
  host_name       text,
  last_sync_at    timestamptz not null default now(),
  last_sync_count int not null default 0 check (last_sync_count >= 0),
  primary key (org_id, office_name)
);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.wifi_attendance_config enable row level security;
alter table public.staff_wifi_devices enable row level security;
alter table public.wifi_seen_devices enable row level security;
alter table public.wifi_office_agents enable row level security;

drop policy if exists wifi_attendance_config_sel on public.wifi_attendance_config;
create policy wifi_attendance_config_sel on public.wifi_attendance_config
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_permission('payroll.view'));

drop policy if exists staff_wifi_devices_sel on public.staff_wifi_devices;
create policy staff_wifi_devices_sel on public.staff_wifi_devices
  for select to authenticated
  using (org_id = app.current_org_id() and (app.has_permission('payroll.view') or user_id = auth.uid()));

drop policy if exists wifi_seen_devices_sel on public.wifi_seen_devices;
create policy wifi_seen_devices_sel on public.wifi_seen_devices
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_permission('payroll.manage'));

drop policy if exists wifi_office_agents_sel on public.wifi_office_agents;
create policy wifi_office_agents_sel on public.wifi_office_agents
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_permission('payroll.view'));

-- Chặn cộng tác viên khỏi dữ liệu chấm công Wi-Fi nội bộ
drop policy if exists wifi_attendance_config_no_collab on public.wifi_attendance_config;
create policy wifi_attendance_config_no_collab on public.wifi_attendance_config
  as restrictive for select to authenticated
  using (not app.has_role('collaborator'));

drop policy if exists staff_wifi_devices_no_collab on public.staff_wifi_devices;
create policy staff_wifi_devices_no_collab on public.staff_wifi_devices
  as restrictive for select to authenticated
  using (not app.has_role('collaborator'));

drop policy if exists wifi_seen_devices_no_collab on public.wifi_seen_devices;
create policy wifi_seen_devices_no_collab on public.wifi_seen_devices
  as restrictive for select to authenticated
  using (not app.has_role('collaborator'));

drop policy if exists wifi_office_agents_no_collab on public.wifi_office_agents;
create policy wifi_office_agents_no_collab on public.wifi_office_agents
  as restrictive for select to authenticated
  using (not app.has_role('collaborator'));

revoke all on public.wifi_attendance_config, public.staff_wifi_devices, public.wifi_seen_devices, public.wifi_office_agents from anon, authenticated;
grant select on public.wifi_attendance_config, public.staff_wifi_devices, public.wifi_seen_devices, public.wifi_office_agents to authenticated;
grant all on public.wifi_attendance_config, public.staff_wifi_devices, public.wifi_seen_devices, public.wifi_office_agents to service_role;
