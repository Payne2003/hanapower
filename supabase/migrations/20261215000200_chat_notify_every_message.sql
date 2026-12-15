-- =====================================================================
-- Trò chuyện: tin nhắn thứ hai trở đi (khi tin trước chưa đọc) cũng báo và kêu chuông.
-- Trước đây chat_send bỏ qua nếu đã có thông báo chưa đọc của cùng cuộc trò chuyện; nay thay thông báo cũ
-- bằng thông báo mới (vẫn một dòng/cuộc trò chuyện) và kèm nội dung tin nhắn. Chỉ đổi phần thông báo.
-- =====================================================================
create or replace function public.chat_send(p_conv uuid, p_client_id text, p_body text, p_reply_to uuid default null, p_thread_root uuid default null, p_entity jsonb default null, p_mentions uuid[] default '{}', p_mention_all boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); c public.chat_conversations; v_role text; v_old public.chat_messages; v_seq bigint; v_id uuid; v_body text := trim(coalesce(p_body, '')); v_mem uuid[]; u uuid; r record; v_link text; v_name text; v_entity jsonb; v_prev text; v_had_mention boolean;
begin
  c := app.chat_conv(p_conv); v_role := app.chat_role(p_conv);
  if p_client_id is null or length(p_client_id) not between 8 and 64 then raise exception 'Thiếu mã tin nhắn phía máy khách' using errcode = '22023'; end if;
  select * into v_old from public.chat_messages where conversation_id = p_conv and sender_id = auth.uid() and client_id = p_client_id;
  if found then return jsonb_build_object('id', v_old.id, 'seq', v_old.seq, 'duplicate', true); end if;
  perform app.chat_can_post(p_conv);
  if v_body = '' then raise exception 'Tin nhắn trống' using errcode = '22023'; end if;
  if length(v_body) > 8000 then raise exception 'Tin nhắn quá dài (tối đa 8000 ký tự)' using errcode = '22023'; end if;
  if (select count(*) from public.chat_messages where sender_id = auth.uid() and created_at > now() - interval '10 seconds') >= 30 then raise exception 'Bạn gửi quá nhanh, vui lòng thử lại sau giây lát' using errcode = '54000'; end if;
  v_entity := app.chat_entity(p_conv, p_entity);
  if p_reply_to is not null and not exists (select 1 from public.chat_messages where id = p_reply_to and conversation_id = p_conv) then raise exception 'Tin được trả lời không tồn tại' using errcode = '22023'; end if;
  if p_thread_root is not null and not exists (select 1 from public.chat_messages where id = p_thread_root and conversation_id = p_conv and thread_root is null) then raise exception 'Chuỗi trả lời không hợp lệ' using errcode = '22023'; end if;
  if p_mention_all and (v_role not in ('owner', 'admin', 'moderator') or c.kind = 'direct') then raise exception 'Bạn không có quyền nhắc cả nhóm' using errcode = '42501'; end if;
  perform 1 from public.chat_conversations where id = p_conv for update;
  select * into v_old from public.chat_messages where conversation_id = p_conv and sender_id = auth.uid() and client_id = p_client_id;
  if found then return jsonb_build_object('id', v_old.id, 'seq', v_old.seq, 'duplicate', true); end if;
  update public.chat_conversations set last_seq = last_seq + 1, last_message_at = now(), updated_at = now() where id = p_conv returning last_seq into v_seq;
  insert into public.chat_messages (org_id, conversation_id, seq, sender_id, body, body_norm, reply_to, thread_root, client_id, entity)
  values (v_org, p_conv, v_seq, auth.uid(), v_body, app.unaccent_vi(lower(v_body)), p_reply_to, p_thread_root, p_client_id, v_entity) returning id into v_id;
  if v_entity->>'type' = 'poll' then update public.chat_polls set message_id = v_id where id = (v_entity->>'id')::uuid; end if;
  delete from public.chat_typing where conversation_id = p_conv and user_id = auth.uid();
  update public.chat_members set last_read_seq = v_seq where conversation_id = p_conv and user_id = auth.uid() and last_read_seq = v_seq - 1;
  select coalesce(array_agg(user_id), '{}') into v_mem from public.chat_members where conversation_id = p_conv and left_at is null and user_id <> auth.uid() and (p_mention_all or user_id = any (coalesce(p_mentions, '{}')));
  foreach u in array v_mem loop insert into public.chat_mentions (message_id, user_id, conversation_id, seq) values (v_id, u, p_conv, v_seq) on conflict do nothing; end loop;
  v_link := '/tro-chuyen?c=' || p_conv::text;
  select full_name into v_name from public.profiles where id = auth.uid(); v_name := coalesce(v_name, 'Ai đó');
  -- Mỗi tin mới THAY thông báo chưa đọc cũ của cuộc trò chuyện này (giữ một dòng/cuộc trò chuyện)
  -- bằng một thông báo mới, để người nhận lần nào cũng thấy báo và nghe chuông, kèm nội dung tin.
  v_prev := left(regexp_replace(v_body, '\s+', ' ', 'g'), 100) || case when length(v_body) > 100 then '…' else '' end;
  for r in select m.user_id, m.notify_level, m.muted, (m.user_id = any (v_mem)) mentioned from public.chat_members m where m.conversation_id = p_conv and m.left_at is null and m.user_id <> auth.uid() loop
    if r.mentioned or (r.notify_level = 'all' and not r.muted) then
      with gone as (delete from public.notifications where user_id = r.user_id and kind in ('chat', 'chat_mention') and link = v_link and read_at is null returning kind)
      select coalesce(bool_or(kind = 'chat_mention'), false) into v_had_mention from gone;
      if r.mentioned or v_had_mention then
        perform app.notify_link(v_org, r.user_id, 'chat_mention', v_name || case when r.mentioned then ' đã nhắc đến bạn' else '' end || coalesce(' trong ' || c.name, '') || ': ' || v_prev, v_link);
      else
        perform app.notify_link(v_org, r.user_id, 'chat', v_name || coalesce(' trong ' || c.name, '') || ': ' || v_prev, v_link);
      end if;
    end if;
  end loop;
  return jsonb_build_object('id', v_id, 'seq', v_seq, 'duplicate', false);
end $$;

-- Đọc hết cuộc trò chuyện thì thông báo tin nhắn của nó cũng coi là đã đọc (chuông không còn đếm).
create or replace function public.chat_mark_read(p_conv uuid, p_seq bigint default null) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv);
  update public.chat_members set last_read_seq = greatest(last_read_seq, least(coalesce(p_seq, c.last_seq), c.last_seq)) where conversation_id = p_conv and user_id = auth.uid();
  if p_seq is null or p_seq >= c.last_seq then
    update public.notifications set read_at = now() where user_id = auth.uid() and kind in ('chat', 'chat_mention') and link = '/tro-chuyen?c=' || p_conv::text and read_at is null;
  end if;
end $$;
