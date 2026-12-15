-- Thông báo đẩy: máy chủ gửi ngay sau mỗi thao tác (không chỉ chờ pg_net). Nhiều nơi cùng gửi nên
-- "nhận việc" nguyên tử: mỗi thông báo chỉ một bên lấy được; gửi lỗi tạm thời thì trả lại để thử lần sau.

create or replace function public.push_admin_claim(p_ids bigint[] default null)
returns table (id bigint, message text, link text, kind text, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with c as (
    update public.notifications n set pushed_at = now()
    where n.id in (
      select x.id from public.notifications x
      where x.pushed_at is null and x.read_at is null and x.created_at > now() - interval '30 minutes'
        and (p_ids is null or x.id = any(p_ids))
        and exists (select 1 from public.push_subscriptions s where s.user_id = x.user_id and s.org_id = x.org_id)
      order by x.id limit 200
      for update skip locked)
    returning n.id, n.message, n.link, n.kind, n.user_id, n.org_id)
  select c.id, c.message, c.link, c.kind, s.endpoint, s.p256dh, s.auth
  from c join public.push_subscriptions s on s.user_id = c.user_id and s.org_id = c.org_id
  order by c.id;
end $$;

create or replace function public.push_admin_finish(p_retry bigint[], p_ok text[], p_gone text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set pushed_at = null where id = any(p_retry);
  update public.push_subscriptions set last_ok_at = now() where endpoint = any(p_ok);
  delete from public.push_subscriptions where endpoint = any(p_gone);
end $$;

revoke all on function public.push_admin_claim(bigint[]) from public, anon, authenticated;
revoke all on function public.push_admin_finish(bigint[], text[], text[]) from public, anon, authenticated;
do $$ begin
  grant execute on function public.push_admin_claim(bigint[]) to service_role;
  grant execute on function public.push_admin_finish(bigint[], text[], text[]) to service_role;
exception when undefined_object then null;
end $$;
