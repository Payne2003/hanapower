-- Thông báo đẩy: ghi lại lần gửi gần nhất / lỗi gần nhất để tự chẩn đoán trên trang Thông báo.
alter table app.push_settings add column if not exists last_sent_at timestamptz;
alter table app.push_settings add column if not exists last_error text;
alter table app.push_settings add column if not exists last_error_at timestamptz;

create or replace function public.push_admin_report(p_sent int, p_error text)
returns void language sql security definer set search_path = '' as $$
  update app.push_settings set
    last_sent_at = case when p_sent > 0 then now() else last_sent_at end,
    last_error = coalesce(left(p_error, 500), last_error),
    last_error_at = case when p_error is not null then now() else last_error_at end
  where id = 1;
$$;

-- Tạo một thông báo cho chính người gọi (gửi thử đường thật). Chỉ máy chủ gọi.
create or replace function public.push_admin_self_test(p_user uuid)
returns bigint language sql security definer set search_path = '' as $$
  insert into public.notifications (org_id, user_id, kind, message, link)
  select p.org_id, p.id, 'push_test', 'Thông báo thử: thiết bị đã nhận được thông báo khi không mở ứng dụng ✅', '/thong-bao'
  from public.profiles p where p.id = p_user and p.is_active
  returning id;
$$;

-- Trạng thái cho người dùng (không lộ khóa bí mật)
create or replace function public.push_status(p_endpoint text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'configured', exists (select 1 from app.push_settings where id = 1 and app_url is not null and vapid_public is not null),
    'app_url', (select app_url from app.push_settings where id = 1),
    'pg_net', to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null,
    'devices', (select count(*) from public.push_subscriptions where user_id = auth.uid()),
    'this_device', case when p_endpoint is null then null else exists (select 1 from public.push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint) end,
    'this_device_last_ok', (select last_ok_at from public.push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint),
    'pending', (select count(*) from public.notifications where user_id = auth.uid() and pushed_at is null and read_at is null and created_at > now() - interval '30 minutes'),
    'last_sent_at', (select last_sent_at from app.push_settings where id = 1),
    'last_error', (select last_error from app.push_settings where id = 1),
    'last_error_at', (select last_error_at from app.push_settings where id = 1)
  );
$$;

revoke all on function public.push_admin_report(int, text) from public, anon, authenticated;
revoke all on function public.push_admin_self_test(uuid) from public, anon, authenticated;
revoke all on function public.push_status(text) from public, anon;
grant execute on function public.push_status(text) to authenticated;
do $$ begin
  grant execute on function public.push_admin_report(int, text) to service_role;
  grant execute on function public.push_admin_self_test(uuid) to service_role;
exception when undefined_object then null;
end $$;
