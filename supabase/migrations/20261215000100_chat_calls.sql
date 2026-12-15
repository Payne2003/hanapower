-- =====================================================================
-- HANA Connect — Gọi thoại / video 1-1 trong tin nhắn trực tiếp (CHỈ THÊM).
-- Âm thanh/hình ảnh đi thẳng giữa hai trình duyệt (WebRTC); CSDL chỉ giữ trạng thái cuộc gọi
-- và chuyển tín hiệu bắt tay (offer / answer / ICE). Realtime chỉ là gợi ý, luôn có thăm dò dự phòng.
-- =====================================================================
create table public.chat_calls (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, conversation_id uuid not null,
  caller_id uuid not null references auth.users(id) on delete cascade, callee_id uuid not null references auth.users(id) on delete cascade,
  video boolean not null default false,
  status text not null default 'ringing' check (status in ('ringing', 'active', 'ended', 'declined', 'missed', 'cancelled')),
  created_at timestamptz not null default now(), answered_at timestamptz, ended_at timestamptz, updated_at timestamptz not null default now(),
  foreign key (org_id, conversation_id) references public.chat_conversations(org_id, id) on delete cascade);
create index chat_calls_callee_idx on public.chat_calls(callee_id, status) where status in ('ringing', 'active');
create index chat_calls_caller_idx on public.chat_calls(caller_id, status) where status in ('ringing', 'active');

create table public.chat_call_signals (
  id bigint generated always as identity primary key, call_id uuid not null references public.chat_calls(id) on delete cascade,
  from_user uuid not null, to_user uuid not null, kind text not null check (kind in ('offer', 'answer', 'ice')),
  payload jsonb not null check (length(payload::text) <= 20000), created_at timestamptz not null default now());
create index chat_call_signals_to_idx on public.chat_call_signals(call_id, to_user, id);

alter table public.chat_calls enable row level security;
alter table public.chat_call_signals enable row level security;
revoke all on public.chat_calls, public.chat_call_signals from anon, authenticated;
-- Đọc trực tiếp chỉ để Realtime gợi ý (mỗi người chỉ thấy cuộc gọi / tín hiệu của chính mình); ghi luôn qua RPC.
grant select (id, status, caller_id, callee_id, updated_at) on public.chat_calls to authenticated;
create policy chat_calls_sel on public.chat_calls for select to authenticated using (caller_id = auth.uid() or callee_id = auth.uid());
grant select (id, call_id, to_user) on public.chat_call_signals to authenticated;
create policy chat_call_signals_sel on public.chat_call_signals for select to authenticated using (to_user = auth.uid());
do $$ begin if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
  alter publication supabase_realtime add table public.chat_calls, public.chat_call_signals; end if; end $$;

-- Kết thúc cuộc gọi: ghi trạng thái, để lại dòng hệ thống trong cuộc trò chuyện, báo cuộc gọi nhỡ.
create or replace function app.chat_call_finish(p_call uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare k public.chat_calls; v_seq bigint; v_body text; v_secs int; v_name text;
begin
  update public.chat_calls set status = p_status, ended_at = now(), updated_at = now() where id = p_call and status in ('ringing', 'active') returning * into k;
  if not found then return; end if;
  delete from public.chat_call_signals where call_id = p_call;
  if p_status = 'ended' and k.answered_at is not null then
    v_secs := greatest(0, extract(epoch from (k.ended_at - k.answered_at))::int);
    v_body := (case when k.video then 'Cuộc gọi video' else 'Cuộc gọi thoại' end) || ' · ' || (v_secs / 60)::text || ':' || lpad((v_secs % 60)::text, 2, '0');
  elsif p_status = 'declined' then v_body := (case when k.video then 'Cuộc gọi video' else 'Cuộc gọi thoại' end) || ' bị từ chối';
  else v_body := (case when k.video then 'Cuộc gọi video nhỡ' else 'Cuộc gọi nhỡ' end);
  end if;
  perform 1 from public.chat_conversations where id = k.conversation_id for update;
  update public.chat_conversations set last_seq = last_seq + 1, last_message_at = now(), updated_at = now() where id = k.conversation_id returning last_seq into v_seq;
  insert into public.chat_messages (org_id, conversation_id, seq, sender_id, kind, body, body_norm)
  values (k.org_id, k.conversation_id, v_seq, k.caller_id, 'system', '📞 ' || v_body, app.unaccent_vi(lower(v_body)));
  update public.chat_members set last_read_seq = v_seq where conversation_id = k.conversation_id and user_id = k.caller_id and last_read_seq = v_seq - 1;
  if p_status in ('missed', 'cancelled') then
    select full_name into v_name from public.profiles where id = k.caller_id;
    perform app.notify_link(k.org_id, k.callee_id, 'chat_call', 'Cuộc gọi nhỡ từ ' || coalesce(v_name, 'đồng nghiệp'), '/tro-chuyen?c=' || k.conversation_id::text);
  end if;
end $$;

-- Cuộc gọi đổ chuông quá 45 giây coi là nhỡ (gọi trong mọi RPC cuộc gọi, không cần tác vụ nền).
create or replace function app.chat_call_expire() returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.chat_calls where status = 'ringing' and created_at < now() - interval '45 seconds' and (caller_id = auth.uid() or callee_id = auth.uid()) loop
    perform app.chat_call_finish(r.id, 'missed');
  end loop;
  -- Cuộc gọi đang diễn ra nhưng không còn tín hiệu sống quá 2 phút (đóng trình duyệt đột ngột) thì kết thúc.
  for r in select id from public.chat_calls where status = 'active' and updated_at < now() - interval '2 minutes' and (caller_id = auth.uid() or callee_id = auth.uid()) loop
    perform app.chat_call_finish(r.id, 'ended');
  end loop;
end $$;
revoke all on function app.chat_call_finish(uuid, text), app.chat_call_expire() from public, anon, authenticated;

create or replace function public.chat_call_start(p_conv uuid, p_video boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); c public.chat_conversations; v_other uuid; v_id uuid;
begin
  c := app.chat_conv(p_conv);
  if c.kind <> 'direct' then raise exception 'Hiện chỉ gọi được trong tin nhắn trực tiếp' using errcode = '22023'; end if;
  if c.archived_at is not null then raise exception 'Cuộc trò chuyện đã lưu trữ' using errcode = '22023'; end if;
  select user_id into v_other from public.chat_members where conversation_id = p_conv and user_id <> auth.uid() and left_at is null limit 1;
  if v_other is null or not exists (select 1 from public.profiles where id = v_other and org_id = v_org and is_active) then raise exception 'Người nhận không còn hoạt động' using errcode = '22023'; end if;
  perform app.chat_call_expire();
  if (select count(*) from public.chat_calls where caller_id = auth.uid() and created_at > now() - interval '1 minute') >= 6 then raise exception 'Bạn gọi quá nhiều lần, vui lòng thử lại sau giây lát' using errcode = '54000'; end if;
  if exists (select 1 from public.chat_calls where status in ('ringing', 'active') and (caller_id = auth.uid() or callee_id = auth.uid())) then raise exception 'Bạn đang trong một cuộc gọi khác' using errcode = '22023'; end if;
  if exists (select 1 from public.chat_calls where status in ('ringing', 'active') and (caller_id = v_other or callee_id = v_other)) then raise exception 'Người nhận đang bận cuộc gọi khác' using errcode = '22023'; end if;
  insert into public.chat_calls (org_id, conversation_id, caller_id, callee_id, video) values (v_org, p_conv, auth.uid(), v_other, coalesce(p_video, false)) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.chat_call_answer(p_call uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); k public.chat_calls;
begin
  perform app.chat_call_expire();
  update public.chat_calls set status = 'active', answered_at = now(), updated_at = now() where id = p_call and org_id = v_org and callee_id = auth.uid() and status = 'ringing' returning * into k;
  if not found then raise exception 'Cuộc gọi đã kết thúc' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', k.id, 'status', k.status);
end $$;

create or replace function public.chat_call_end(p_call uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); k public.chat_calls;
begin
  select * into k from public.chat_calls where id = p_call and org_id = v_org and (caller_id = auth.uid() or callee_id = auth.uid());
  if not found then raise exception 'Không tìm thấy cuộc gọi' using errcode = 'P0002'; end if;
  if k.status = 'ringing' then perform app.chat_call_finish(p_call, case when k.caller_id = auth.uid() then 'cancelled' else 'declined' end);
  elsif k.status = 'active' then perform app.chat_call_finish(p_call, 'ended');
  end if;
  return jsonb_build_object('id', p_call, 'status', (select status from public.chat_calls where id = p_call));
end $$;

create or replace function public.chat_call_signal(p_call uuid, p_kind text, p_payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); k public.chat_calls;
begin
  select * into k from public.chat_calls where id = p_call and org_id = v_org and (caller_id = auth.uid() or callee_id = auth.uid()) and status in ('ringing', 'active');
  if not found then raise exception 'Cuộc gọi đã kết thúc' using errcode = 'P0002'; end if;
  if p_kind not in ('offer', 'answer', 'ice') or p_payload is null or jsonb_typeof(p_payload) <> 'object' or length(p_payload::text) > 20000 then raise exception 'Tín hiệu không hợp lệ' using errcode = '22023'; end if;
  if (select count(*) from public.chat_call_signals where call_id = p_call and from_user = auth.uid()) >= 300 then raise exception 'Quá nhiều tín hiệu cho một cuộc gọi' using errcode = '54000'; end if;
  insert into public.chat_call_signals (call_id, from_user, to_user, kind, payload)
  values (p_call, auth.uid(), case when k.caller_id = auth.uid() then k.callee_id else k.caller_id end, p_kind, p_payload);
end $$;

-- Một lần gọi trả về: cuộc gọi đang đổ chuông tới mình, trạng thái cuộc gọi đang theo dõi và tín hiệu mới gửi cho mình.
-- Khi theo dõi một cuộc gọi đang diễn ra, mỗi lần gọi cũng là "tín hiệu sống" của cuộc gọi đó.
create or replace function public.chat_call_poll(p_call uuid default null, p_after bigint default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_incoming jsonb; v_call jsonb; v_signals jsonb := '[]'::jsonb;
begin
  perform app.chat_call_expire();
  if p_call is not null then
    update public.chat_calls set updated_at = now() where id = p_call and status = 'active' and (caller_id = auth.uid() or callee_id = auth.uid()) and updated_at < now() - interval '10 seconds';
    select jsonb_build_object('id', k.id, 'status', k.status, 'video', k.video, 'answered_at', k.answered_at) into v_call
      from public.chat_calls k where k.id = p_call and k.org_id = v_org and (k.caller_id = auth.uid() or k.callee_id = auth.uid());
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'payload', s.payload) order by s.id), '[]'::jsonb) into v_signals
      from public.chat_call_signals s where s.call_id = p_call and s.to_user = auth.uid() and s.id > coalesce(p_after, 0);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'conversation_id', k.conversation_id, 'video', k.video, 'caller_id', k.caller_id,
      'caller_name', coalesce(p.full_name, 'Đồng nghiệp'), 'created_at', k.created_at) order by k.created_at desc), '[]'::jsonb) into v_incoming
    from public.chat_calls k left join public.profiles p on p.id = k.caller_id
    where k.org_id = v_org and k.callee_id = auth.uid() and k.status = 'ringing';
  return jsonb_build_object('incoming', v_incoming, 'call', v_call, 'signals', v_signals);
end $$;

revoke all on function public.chat_call_start(uuid, boolean), public.chat_call_answer(uuid), public.chat_call_end(uuid), public.chat_call_signal(uuid, text, jsonb), public.chat_call_poll(uuid, bigint) from public, anon;
grant execute on function public.chat_call_start(uuid, boolean), public.chat_call_answer(uuid), public.chat_call_end(uuid), public.chat_call_signal(uuid, text, jsonb), public.chat_call_poll(uuid, bigint) to authenticated;
