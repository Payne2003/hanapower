-- =====================================================================
-- 0500 · Duyệt văn phòng theo Router Gateway MAC + tọa độ GPS
--   Dùng 1 tệp Agent duy nhất cài lên nhiều máy ở nhiều văn phòng.
--   Agent tự đọc Gateway MAC của Router + GPS (nếu Windows bật Vị trí)
--   gửi lên máy chủ:
--     - Router chưa duyệt → lưu `pending` (kèm tọa độ GPS để mở Google Maps),
--       KHÔNG ghi chấm công cho đến khi quản trị bấm Duyệt và đặt tên văn phòng.
--     - Router đã duyệt (`approved`) → tự nhận đúng tên văn phòng & chấm công.
--     - Router bị từ chối (`rejected`, vd Wi-Fi nhà riêng/cafe) → tự bỏ qua.
-- =====================================================================

create table if not exists public.wifi_office_routers (
  org_id          uuid not null references public.organizations(id) on delete cascade,
  gateway_mac     text not null check (gateway_mac ~ '^([0-9A-F]{2}:){5}[0-9A-F]{2}$'),
  gateway_ip      text,
  office_name     text,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  latitude        double precision,
  longitude       double precision,
  gps_accuracy    double precision,
  last_host_name  text,
  last_sync_at    timestamptz not null default now(),
  last_sync_count int not null default 0 check (last_sync_count >= 0),
  decided_by      uuid references auth.users(id) on delete set null,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  primary key (org_id, gateway_mac)
);

create index if not exists wifi_office_routers_status_idx
  on public.wifi_office_routers(org_id, status, last_sync_at desc);

alter table public.wifi_office_routers enable row level security;

drop policy if exists wifi_office_routers_sel on public.wifi_office_routers;
create policy wifi_office_routers_sel on public.wifi_office_routers
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_permission('payroll.view'));

drop policy if exists wifi_office_routers_no_collab on public.wifi_office_routers;
create policy wifi_office_routers_no_collab on public.wifi_office_routers
  as restrictive for select to authenticated
  using (not app.has_role('collaborator'));

revoke all on public.wifi_office_routers from anon, authenticated;
grant select on public.wifi_office_routers to authenticated;
grant all on public.wifi_office_routers to service_role;
