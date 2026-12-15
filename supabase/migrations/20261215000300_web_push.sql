-- =====================================================================
-- Thông báo đẩy (Web Push): nhận thông báo kể cả khi đã tắt ứng dụng / trình duyệt.
--
--  * push_subscriptions: mỗi thiết bị (trình duyệt) đã bật thông báo của một người.
--  * app.push_settings: khóa VAPID + mã bí mật + địa chỉ ứng dụng. Máy chủ Next.js tự sinh
--    lần đầu (qua khóa service_role), không cần cấu hình tay.
--  * Khi có thông báo mới, CSDL gọi POST <địa chỉ ứng dụng>/api/push/send qua pg_net
--    (có sẵn trên Supabase cloud). Máy chủ tự gửi lại những thông báo chưa gửi được.
--  * Không có pg_net (tự dựng): không lỗi; thông báo vẫn đẩy khi máy chủ được gọi /api/push/send.
-- =====================================================================

do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'Không bật được pg_net (%): thông báo đẩy sẽ chỉ gửi khi máy chủ gọi /api/push/send.', sqlerrm;
end $$;

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  user_id     uuid not null,
  endpoint    text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh      text not null check (length(p256dh) <= 200),
  auth        text not null check (length(auth) <= 100),
  user_agent  text check (length(user_agent) <= 400),
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  foreign key (org_id, user_id) references public.profiles(org_id, id) on delete cascade
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
-- Không có policy: chỉ truy cập qua các hàm bên dưới.

create table if not exists app.push_settings (
  id            int primary key default 1 check (id = 1),
  app_url       text,
  secret        text,
  vapid_public  text,
  vapid_private text,
  updated_at    timestamptz not null default now()
);
revoke all on app.push_settings from public;

alter table public.notifications add column if not exists pushed_at timestamptz;

-- ---------------------------------------------------------------------
-- Người dùng: bật / tắt thông báo trên thiết bị hiện tại
-- ---------------------------------------------------------------------
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id();
begin
  if auth.uid() is null or v_org is null then raise exception 'Chưa đăng nhập' using errcode = '42501'; end if;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid()) >= 20 then
    -- Giữ tối đa 20 thiết bị: bỏ thiết bị cũ nhất
    delete from public.push_subscriptions where id = (select id from public.push_subscriptions where user_id = auth.uid() order by coalesce(last_ok_at, created_at) limit 1);
  end if;
  insert into public.push_subscriptions (org_id, user_id, endpoint, p256dh, auth, user_agent)
  values (v_org, auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 400))
  on conflict (endpoint) do update set org_id = excluded.org_id, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, created_at = now();
end $$;

create or replace function public.push_unsubscribe(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text) to authenticated;

-- ---------------------------------------------------------------------
-- Máy chủ (service_role): cấu hình, lấy hàng đợi, đánh dấu đã gửi
-- ---------------------------------------------------------------------
create or replace function public.push_admin_settings()
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('app_url', app_url, 'secret', secret, 'vapid_public', vapid_public, 'vapid_private', vapid_private)
                   from app.push_settings where id = 1), '{}'::jsonb);
$$;

create or replace function public.push_admin_configure(p_app_url text, p_secret text, p_vapid_public text, p_vapid_private text)
returns void language sql security definer set search_path = '' as $$
  insert into app.push_settings (id, app_url, secret, vapid_public, vapid_private)
  values (1, p_app_url, p_secret, p_vapid_public, p_vapid_private)
  on conflict (id) do update set
    app_url = coalesce(excluded.app_url, app.push_settings.app_url),
    -- khóa VAPID và mã bí mật chỉ đặt một lần (đổi sẽ làm mất mọi đăng ký trên thiết bị)
    secret = coalesce(app.push_settings.secret, excluded.secret),
    vapid_public = coalesce(app.push_settings.vapid_public, excluded.vapid_public),
    vapid_private = coalesce(app.push_settings.vapid_private, excluded.vapid_private),
    updated_at = now();
$$;

-- Thông báo chưa gửi (chưa đọc, trong 30 phút) kèm thiết bị nhận
create or replace function public.push_admin_pending(p_ids bigint[] default null)
returns table (id bigint, message text, link text, kind text, endpoint text, p256dh text, auth text)
language sql security definer set search_path = '' as $$
  select n.id, n.message, n.link, n.kind, s.endpoint, s.p256dh, s.auth
  from public.notifications n
  join public.push_subscriptions s on s.user_id = n.user_id and s.org_id = n.org_id
  where n.pushed_at is null and n.read_at is null and n.created_at > now() - interval '30 minutes'
    and (p_ids is null or n.id = any(p_ids))
  order by n.id
  limit 500;
$$;

create or replace function public.push_admin_done(p_ids bigint[], p_ok text[], p_gone text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set pushed_at = now() where id = any(p_ids) and pushed_at is null;
  update public.push_subscriptions set last_ok_at = now() where endpoint = any(p_ok);
  delete from public.push_subscriptions where endpoint = any(p_gone);
end $$;

revoke all on function public.push_admin_settings() from public, anon, authenticated;
revoke all on function public.push_admin_configure(text, text, text, text) from public, anon, authenticated;
revoke all on function public.push_admin_pending(bigint[]) from public, anon, authenticated;
revoke all on function public.push_admin_done(bigint[], text[], text[]) from public, anon, authenticated;
do $$ begin
  grant execute on function public.push_admin_settings() to service_role;
  grant execute on function public.push_admin_configure(text, text, text, text) to service_role;
  grant execute on function public.push_admin_pending(bigint[]) to service_role;
  grant execute on function public.push_admin_done(bigint[], text[], text[]) to service_role;
exception when undefined_object then null; -- không có vai trò service_role (môi trường thử)
end $$;

-- ---------------------------------------------------------------------
-- Có thông báo mới → gọi máy chủ gửi đi (một lần cho cả câu lệnh, chỉ những người có thiết bị đăng ký)
-- ---------------------------------------------------------------------
create or replace function app.push_on_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_ids bigint[];
begin
  select app_url, secret into v_url, v_secret from app.push_settings where id = 1;
  if v_url is null or v_secret is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return null; end if;
  select array_agg(i.id) into v_ids from inserted i
  where exists (select 1 from public.push_subscriptions s where s.user_id = i.user_id);
  if v_ids is null then return null; end if;
  execute 'select net.http_post(url := $1, body := $2, params := ''{}''::jsonb, headers := $3, timeout_milliseconds := 8000)'
    using rtrim(v_url, '/') || '/api/push/send', jsonb_build_object('ids', to_jsonb(v_ids)),
          jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret);
  return null;
exception when others then
  -- Không bao giờ làm hỏng việc tạo thông báo
  raise warning 'push_on_notifications: %', sqlerrm;
  return null;
end $$;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  referencing new table as inserted for each statement execute function app.push_on_notifications();
