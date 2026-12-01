-- HANA Connect — RPC (security definer). Kiểm quyền thành viên ở CSDL; không có đường ghi trực tiếp vào bảng chat.
create or replace function app.chat_guard() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_permission('chat.use') then raise exception 'Bạn không có quyền dùng Trò chuyện' using errcode = '42501'; end if;
  return v_org;
end $$;
create or replace function app.chat_role(p_conv uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role from public.chat_members m where m.conversation_id = p_conv and m.user_id = auth.uid() and m.left_at is null
$$;
create or replace function app.chat_conv(p_conv uuid) returns public.chat_conversations language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  select * into c from public.chat_conversations where id = p_conv and org_id = app.current_org_id();
  if not found or app.chat_role(p_conv) is null then raise exception 'Không tìm thấy cuộc trò chuyện' using errcode = 'P0002'; end if; -- không tiết lộ sự tồn tại của kênh riêng tư
  return c;
end $$;
create or replace function app.chat_add_member(p_conv uuid, p_user uuid, p_role text default 'member') returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_level text;
begin
  select * into c from public.chat_conversations where id = p_conv;
  if not exists (select 1 from public.profiles where id = p_user and org_id = c.org_id and is_active) then raise exception 'Người dùng không hợp lệ' using errcode = '22023'; end if;
  v_level := case when c.kind in ('direct', 'group') then 'all' else 'mentions' end;
  insert into public.chat_members (org_id, conversation_id, user_id, role, visible_from_seq, last_read_seq, notify_level)
  values (c.org_id, p_conv, p_user, p_role, case when c.history_for_new then 0 else c.last_seq + 1 end, c.last_seq, v_level)
  on conflict (conversation_id, user_id) do update set left_at = null, role = case when public.chat_members.left_at is not null then excluded.role else public.chat_members.role end,
    visible_from_seq = case when public.chat_members.left_at is not null and not c.history_for_new then c.last_seq + 1 else public.chat_members.visible_from_seq end;
end $$;
revoke all on function app.chat_guard(), app.chat_role(uuid), app.chat_conv(uuid), app.chat_add_member(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.chat_open_direct(p_user uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_key text; v_id uuid;
begin
  if p_user is null or p_user = auth.uid() then raise exception 'Chọn một đồng nghiệp khác để nhắn tin' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and org_id = v_org and is_active) then raise exception 'Người dùng không hợp lệ' using errcode = '22023'; end if;
  v_key := least(auth.uid()::text, p_user::text) || ':' || greatest(auth.uid()::text, p_user::text);
  select id into v_id from public.chat_conversations where org_id = v_org and direct_key = v_key;
  if v_id is null then
    insert into public.chat_conversations (org_id, kind, visibility, direct_key, created_by) values (v_org, 'direct', 'private', v_key, auth.uid()) on conflict (org_id, direct_key) where direct_key is not null do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.chat_conversations where org_id = v_org and direct_key = v_key; end if;
    perform app.chat_add_member(v_id, auth.uid(), 'member'); perform app.chat_add_member(v_id, p_user, 'member');
  else
    perform app.chat_add_member(v_id, auth.uid(), 'member'); perform app.chat_add_member(v_id, p_user, 'member'); -- khôi phục nếu trước đó đã rời
  end if;
  return v_id;
end $$;

create or replace function public.chat_create(p_kind text, p_name text, p_description text default null, p_members uuid[] default '{}', p_visibility text default 'private') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_id uuid; u uuid; v_vis text := case when p_kind = 'group' then 'private' else coalesce(p_visibility, 'private') end;
begin
  if p_kind not in ('group', 'channel', 'announcement') then raise exception 'Loại cuộc trò chuyện không hợp lệ' using errcode = '22023'; end if;
  if v_vis not in ('public', 'private') then raise exception 'Chế độ hiển thị không hợp lệ' using errcode = '22023'; end if;
  if p_kind = 'channel' and not app.has_permission('chat.create_channel') then raise exception 'Bạn không có quyền tạo kênh' using errcode = '42501'; end if;
  if p_kind = 'announcement' and not app.has_permission('chat.announce') then raise exception 'Bạn không có quyền tạo kênh thông báo' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Cần đặt tên' using errcode = '22023'; end if;
  if coalesce(array_length(p_members, 1), 0) > 200 then raise exception 'Tối đa 200 thành viên khi tạo' using errcode = '22023'; end if;
  insert into public.chat_conversations (org_id, kind, visibility, name, description, post_policy, created_by) values (v_org, p_kind, v_vis, trim(p_name), nullif(trim(coalesce(p_description, '')), ''), case when p_kind = 'announcement' then 'admins' else 'all' end, auth.uid()) returning id into v_id;
  perform app.chat_add_member(v_id, auth.uid(), 'owner');
  for u in select distinct x from unnest(coalesce(p_members, '{}')) x where x <> auth.uid() loop perform app.chat_add_member(v_id, u, 'member'); end loop;
  perform app.write_audit(v_org, 'chat.create', 'conversation', v_id, jsonb_build_object('kind', p_kind, 'visibility', v_vis));
  return v_id;
end $$;

-- Kênh theo phòng ban / dự án: tạo một lần, đồng bộ thành viên (chỉ thêm, không xóa lịch sử); thành viên mới không tự xem lịch sử cũ.
create or replace function public.chat_ensure_link_channel(p_type text, p_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_id uuid; v_name text; u uuid;
begin
  if not app.has_permission('chat.create_channel') then raise exception 'Bạn không có quyền tạo kênh' using errcode = '42501'; end if;
  if p_type = 'department' then select 'Phòng ban: ' || name into v_name from public.departments where id = p_id and org_id = v_org;
  elsif p_type = 'project' then select 'Dự án ' || code || ' — ' || name into v_name from public.projects where id = p_id and org_id = v_org and deleted_at is null and app.can_view_project(id);
  else raise exception 'Loại liên kết không hợp lệ' using errcode = '22023'; end if;
  if v_name is null then raise exception 'Không tìm thấy đối tượng liên kết' using errcode = 'P0002'; end if;
  select id into v_id from public.chat_conversations where org_id = v_org and link_type = p_type and link_id = p_id and kind = 'channel';
  if v_id is null then
    insert into public.chat_conversations (org_id, kind, visibility, name, link_type, link_id, history_for_new, created_by) values (v_org, 'channel', 'private', v_name, p_type, p_id, false, auth.uid()) returning id into v_id;
    perform app.chat_add_member(v_id, auth.uid(), 'owner');
    perform app.write_audit(v_org, 'chat.link_channel', 'conversation', v_id, jsonb_build_object('type', p_type, 'id', p_id));
  end if;
  if not exists (select 1 from public.chat_members where conversation_id = v_id and user_id = auth.uid() and left_at is null) then raise exception 'Chỉ thành viên kênh mới đồng bộ được' using errcode = '42501'; end if;
  if p_type = 'department' then
    for u in select id from public.profiles where org_id = v_org and department_id = p_id and is_active loop
      if not exists (select 1 from public.chat_members where conversation_id = v_id and user_id = u) then perform app.chat_add_member(v_id, u, 'member'); end if; end loop;
  else
    for u in select user_id from public.project_members where project_id = p_id loop
      if not exists (select 1 from public.chat_members where conversation_id = v_id and user_id = u) and exists (select 1 from public.profiles where id = u and org_id = v_org and is_active) then perform app.chat_add_member(v_id, u, 'member'); end if; end loop;
  end if;
  return v_id;
end $$;

create or replace function public.chat_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard();
begin
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.pinned desc, t.last_at desc nulls last) from (
    select c.id, c.kind, c.visibility, case when c.kind = 'direct' then op.full_name else c.name end name, c.description, c.link_type, c.link_id, c.last_seq, c.last_message_at last_at, c.archived_at is not null archived,
      m.role, m.pinned, m.favorite, m.muted, m.notify_level, m.last_read_seq, c.post_policy,
      (select count(*) from public.chat_members x where x.conversation_id = c.id and x.left_at is null)::int member_count,
      case when c.kind = 'direct' then op.id end other_id, case when c.kind = 'direct' then op.job_title end other_title,
      (select count(*) from public.chat_messages g where g.conversation_id = c.id and g.seq > m.last_read_seq and g.seq >= m.visible_from_seq and g.sender_id is distinct from auth.uid() and g.deleted_at is null and g.thread_root is null)::int unread,
      (select count(*) from public.chat_mentions k where k.conversation_id = c.id and k.user_id = auth.uid() and k.seq > m.last_read_seq)::int mentions,
      (select jsonb_build_object('body', left(g.body, 120), 'sender', sp.full_name, 'seq', g.seq, 'kind', g.kind) from public.chat_messages g left join public.profiles sp on sp.id = g.sender_id
        where g.conversation_id = c.id and g.deleted_at is null and g.thread_root is null and g.seq >= m.visible_from_seq order by g.seq desc limit 1) last_message
    from public.chat_members m join public.chat_conversations c on c.id = m.conversation_id
    left join lateral (select p.id, p.full_name, p.job_title from public.chat_members o join public.profiles p on p.id = o.user_id where o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on c.kind = 'direct'
    where m.user_id = auth.uid() and m.left_at is null and c.org_id = v_org) t), '[]'::jsonb);
end $$;

create or replace function public.chat_unread_total() returns int language plpgsql stable security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('chat.use') then return 0; end if;
  return coalesce((select sum((select count(*) from public.chat_messages g where g.conversation_id = m.conversation_id and g.seq > m.last_read_seq and g.seq >= m.visible_from_seq and g.sender_id is distinct from auth.uid() and g.deleted_at is null and g.thread_root is null))
    from public.chat_members m where m.user_id = auth.uid() and m.left_at is null and not m.muted), 0)::int;
end $$;

create or replace function public.chat_browse() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description, 'kind', c.kind, 'members', (select count(*) from public.chat_members x where x.conversation_id = c.id and x.left_at is null)) order by c.name)
    from public.chat_conversations c where c.org_id = v_org and c.kind in ('channel', 'announcement') and c.visibility = 'public' and c.archived_at is null and not exists (select 1 from public.chat_members m where m.conversation_id = c.id and m.user_id = auth.uid() and m.left_at is null)), '[]'::jsonb);
end $$;
create or replace function public.chat_join(p_conv uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); c public.chat_conversations;
begin
  select * into c from public.chat_conversations where id = p_conv and org_id = v_org and kind in ('channel', 'announcement') and visibility = 'public' and archived_at is null;
  if not found then raise exception 'Không tìm thấy kênh công khai' using errcode = 'P0002'; end if;
  perform app.chat_add_member(p_conv, auth.uid(), case when c.kind = 'announcement' then 'readonly' else 'member' end);
end $$;
create or replace function public.chat_leave(p_conv uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations := app.chat_conv(p_conv);
begin
  if c.kind = 'direct' then raise exception 'Không rời được tin nhắn trực tiếp' using errcode = '22023'; end if;
  if app.chat_role(p_conv) = 'owner' and not exists (select 1 from public.chat_members where conversation_id = p_conv and left_at is null and user_id <> auth.uid() and role in ('owner', 'admin')) then raise exception 'Cần chuyển quyền chủ sở hữu cho người khác trước khi rời' using errcode = '22023'; end if;
  update public.chat_members set left_at = now() where conversation_id = p_conv and user_id = auth.uid();
end $$;

-- Tin nhắn: phân trang theo con trỏ seq (before = cũ hơn, after = mới hơn / đồng bộ tin bị lỡ); chỉ từ visible_from_seq của thành viên.
create or replace function public.chat_messages(p_conv uuid, p_before bigint default null, p_after bigint default null, p_limit int default 40, p_thread uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations := app.chat_conv(p_conv); m public.chat_members; v_lim int := least(greatest(coalesce(p_limit, 40), 1), 100); v_msgs jsonb; v_count int; v_min bigint;
begin
  select * into m from public.chat_members where conversation_id = p_conv and user_id = auth.uid();
  select coalesce(jsonb_agg(row_to_json(r)::jsonb order by r.seq), '[]'::jsonb), count(*), min(r.seq) into v_msgs, v_count, v_min from (
    select p.id, p.seq, p.kind, p.sender_id, sp.full_name sender_name, case when p.deleted_at is null then p.body end body, p.deleted_at is not null deleted, p.edited_at is not null edited, p.created_at,
      case when p.sender_id = auth.uid() then p.client_id end client_id, p.entity, p.thread_root,
      (select jsonb_build_object('id', r2.id, 'seq', r2.seq, 'sender_name', rp.full_name, 'body', case when r2.deleted_at is null then left(r2.body, 100) end) from public.chat_messages r2 left join public.profiles rp on rp.id = r2.sender_id where r2.id = p.reply_to) reply_to,
      (select count(*) from public.chat_messages t where t.thread_root = p.id and t.deleted_at is null)::int thread_count,
      coalesce((select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) order by x.emoji) from (select emoji, count(*) n, bool_or(user_id = auth.uid()) mine from public.chat_reactions where message_id = p.id group by emoji) x), '[]'::jsonb) reactions,
      exists (select 1 from public.chat_pins pn where pn.message_id = p.id) pinned,
      exists (select 1 from public.chat_bookmarks b where b.message_id = p.id and b.user_id = auth.uid()) bookmarked,
      exists (select 1 from public.chat_mentions k where k.message_id = p.id and k.user_id = auth.uid()) mentions_me
    from (select * from public.chat_messages g where g.conversation_id = p_conv and g.seq >= m.visible_from_seq
        and ((p_thread is null and g.thread_root is null) or (p_thread is not null and (g.thread_root = p_thread or g.id = p_thread)))
        and (p_before is null or g.seq < p_before) and (p_after is null or g.seq > p_after)
        order by case when p_after is not null then g.seq end asc, g.seq desc limit v_lim) p
    left join public.profiles sp on sp.id = p.sender_id) r;
  return jsonb_build_object('last_seq', c.last_seq, 'my_last_read', m.last_read_seq, 'has_more', v_count = v_lim, 'messages', v_msgs);
end $$;

-- Gửi tin: idempotent theo (cuộc trò chuyện, người gửi, client_id); seq tăng đơn điệu nhờ khóa hàng cuộc trò chuyện. Chỉ trả về sau khi đã ghi CSDL.
create or replace function public.chat_send(p_conv uuid, p_client_id text, p_body text, p_reply_to uuid default null, p_thread_root uuid default null, p_entity jsonb default null, p_mentions uuid[] default '{}', p_mention_all boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); c public.chat_conversations; v_role text; v_old public.chat_messages; v_seq bigint; v_id uuid; v_body text := trim(coalesce(p_body, '')); v_mem uuid[]; u uuid; r record; v_link text; v_name text;
begin
  c := app.chat_conv(p_conv); v_role := app.chat_role(p_conv);
  if p_client_id is null or length(p_client_id) not between 8 and 64 then raise exception 'Thiếu mã tin nhắn phía máy khách' using errcode = '22023'; end if;
  select * into v_old from public.chat_messages where conversation_id = p_conv and sender_id = auth.uid() and client_id = p_client_id;
  if found then return jsonb_build_object('id', v_old.id, 'seq', v_old.seq, 'duplicate', true); end if;
  if c.archived_at is not null then raise exception 'Cuộc trò chuyện đã lưu trữ' using errcode = '22023'; end if;
  if v_role = 'readonly' or (c.post_policy = 'admins' and v_role not in ('owner', 'admin', 'moderator')) then raise exception 'Bạn không có quyền đăng trong kênh này' using errcode = '42501'; end if;
  if v_body = '' then raise exception 'Tin nhắn trống' using errcode = '22023'; end if;
  if length(v_body) > 8000 then raise exception 'Tin nhắn quá dài (tối đa 8000 ký tự)' using errcode = '22023'; end if;
  if (select count(*) from public.chat_messages where sender_id = auth.uid() and created_at > now() - interval '10 seconds') >= 30 then raise exception 'Bạn gửi quá nhanh, vui lòng thử lại sau giây lát' using errcode = '54000'; end if;
  if p_entity is not null and (jsonb_typeof(p_entity) <> 'object' or length(p_entity::text) > 2000) then raise exception 'Thẻ đính kèm không hợp lệ' using errcode = '22023'; end if;
  if p_reply_to is not null and not exists (select 1 from public.chat_messages where id = p_reply_to and conversation_id = p_conv) then raise exception 'Tin được trả lời không tồn tại' using errcode = '22023'; end if;
  if p_thread_root is not null and not exists (select 1 from public.chat_messages where id = p_thread_root and conversation_id = p_conv and thread_root is null) then raise exception 'Chuỗi trả lời không hợp lệ' using errcode = '22023'; end if;
  if p_mention_all and (v_role not in ('owner', 'admin', 'moderator') or c.kind = 'direct') then raise exception 'Bạn không có quyền nhắc cả nhóm' using errcode = '42501'; end if;
  perform 1 from public.chat_conversations where id = p_conv for update;
  select * into v_old from public.chat_messages where conversation_id = p_conv and sender_id = auth.uid() and client_id = p_client_id; -- gửi trùng đồng thời
  if found then return jsonb_build_object('id', v_old.id, 'seq', v_old.seq, 'duplicate', true); end if;
  update public.chat_conversations set last_seq = last_seq + 1, last_message_at = now(), updated_at = now() where id = p_conv returning last_seq into v_seq;
  insert into public.chat_messages (org_id, conversation_id, seq, sender_id, body, body_norm, reply_to, thread_root, client_id, entity)
  values (v_org, p_conv, v_seq, auth.uid(), v_body, app.unaccent_vi(lower(v_body)), p_reply_to, p_thread_root, p_client_id, p_entity) returning id into v_id;
  update public.chat_members set last_read_seq = v_seq where conversation_id = p_conv and user_id = auth.uid() and last_read_seq = v_seq - 1;
  -- Nhắc tên: chỉ thành viên đang hoạt động của chính cuộc trò chuyện này (không nhắc chéo phạm vi)
  select coalesce(array_agg(user_id), '{}') into v_mem from public.chat_members where conversation_id = p_conv and left_at is null and user_id <> auth.uid()
    and (p_mention_all or user_id = any (coalesce(p_mentions, '{}')));
  foreach u in array v_mem loop insert into public.chat_mentions (message_id, user_id, conversation_id, seq) values (v_id, u, p_conv, v_seq) on conflict do nothing; end loop;
  -- Thông báo thông minh, không trùng: mỗi cuộc trò chuyện tối đa một thông báo chưa đọc cho mỗi loại
  v_link := '/tro-chuyen?c=' || p_conv::text;
  select full_name into v_name from public.profiles where id = auth.uid();
  v_name := coalesce(v_name, 'Ai đó');
  for r in select m.user_id, m.notify_level, m.muted, (m.user_id = any (v_mem)) mentioned from public.chat_members m where m.conversation_id = p_conv and m.left_at is null and m.user_id <> auth.uid() loop
    if r.mentioned then
      if not exists (select 1 from public.notifications where user_id = r.user_id and kind = 'chat_mention' and link = v_link and read_at is null) then
        perform app.notify_link(v_org, r.user_id, 'chat_mention', v_name || ' đã nhắc đến bạn' || coalesce(' trong ' || c.name, ''), v_link); end if;
    elsif r.notify_level = 'all' and not r.muted then
      if not exists (select 1 from public.notifications where user_id = r.user_id and kind in ('chat', 'chat_mention') and link = v_link and read_at is null) then
        perform app.notify_link(v_org, r.user_id, 'chat', 'Tin nhắn mới từ ' || v_name || coalesce(' trong ' || c.name, ''), v_link); end if;
    end if;
  end loop;
  return jsonb_build_object('id', v_id, 'seq', v_seq, 'duplicate', false);
end $$;

create or replace function app.chat_msg(p_msg uuid) returns public.chat_messages language plpgsql stable security definer set search_path = '' as $$
declare g public.chat_messages; m public.chat_members;
begin
  select * into g from public.chat_messages where id = p_msg and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy tin nhắn' using errcode = 'P0002'; end if;
  select * into m from public.chat_members where conversation_id = g.conversation_id and user_id = auth.uid() and left_at is null;
  if not found or g.seq < m.visible_from_seq then raise exception 'Không tìm thấy tin nhắn' using errcode = 'P0002'; end if;
  return g;
end $$;
revoke all on function app.chat_msg(uuid) from public, anon, authenticated;

create or replace function public.chat_edit(p_msg uuid, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages; v_body text := trim(coalesce(p_body, ''));
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg);
  if g.sender_id is distinct from auth.uid() or g.kind <> 'text' or g.deleted_at is not null then raise exception 'Chỉ sửa được tin nhắn của chính mình' using errcode = '42501'; end if;
  if v_body = '' or length(v_body) > 8000 then raise exception 'Nội dung không hợp lệ' using errcode = '22023'; end if;
  insert into public.chat_message_revisions (message_id, body, edited_by) values (g.id, g.body, auth.uid());
  update public.chat_messages set body = v_body, body_norm = app.unaccent_vi(lower(v_body)), edited_at = now() where id = g.id;
end $$;

-- Xóa mềm: người gửi, hoặc điều hành viên trở lên. Nội dung không còn trả về; vẫn giữ dấu vết "đã xóa".
create or replace function public.chat_delete(p_msg uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages; v_role text;
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg); v_role := app.chat_role(g.conversation_id);
  if g.deleted_at is not null then return; end if;
  if g.sender_id is distinct from auth.uid() and v_role not in ('owner', 'admin', 'moderator') then raise exception 'Bạn không có quyền xóa tin nhắn này' using errcode = '42501'; end if;
  update public.chat_messages set deleted_at = now(), deleted_by = auth.uid() where id = g.id;
  delete from public.chat_pins where message_id = g.id;
  delete from public.chat_mentions where message_id = g.id;
  if g.sender_id is distinct from auth.uid() then perform app.write_audit(g.org_id, 'chat.moderate_delete', 'message', g.id, jsonb_build_object('conversation', g.conversation_id)); end if; -- chỉ ghi dấu vết, không sao chép nội dung
end $$;

create or replace function public.chat_react(p_msg uuid, p_emoji text) returns boolean language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages;
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg);
  if g.deleted_at is not null or app.chat_role(g.conversation_id) = 'readonly' then raise exception 'Không thể thả cảm xúc' using errcode = '42501'; end if;
  if p_emoji is null or length(p_emoji) not between 1 and 16 then raise exception 'Biểu tượng không hợp lệ' using errcode = '22023'; end if;
  if exists (select 1 from public.chat_reactions where message_id = g.id and user_id = auth.uid() and emoji = p_emoji) then
    delete from public.chat_reactions where message_id = g.id and user_id = auth.uid() and emoji = p_emoji; return false;
  end if;
  insert into public.chat_reactions (message_id, user_id, emoji) values (g.id, auth.uid(), p_emoji); return true;
end $$;

-- Đã đọc theo con trỏ: không bao giờ lùi lại; đồng bộ giữa các thiết bị vì lưu ở CSDL.
create or replace function public.chat_mark_read(p_conv uuid, p_seq bigint default null) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv);
  update public.chat_members set last_read_seq = greatest(last_read_seq, least(coalesce(p_seq, c.last_seq), c.last_seq)) where conversation_id = p_conv and user_id = auth.uid();
end $$;
create or replace function public.chat_mark_unread(p_msg uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages;
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg);
  update public.chat_members set last_read_seq = greatest(g.seq - 1, 0) where conversation_id = g.conversation_id and user_id = auth.uid();
end $$;

create or replace function public.chat_pin(p_msg uuid, p_on boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages; v_role text;
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg); v_role := app.chat_role(g.conversation_id);
  if v_role not in ('owner', 'admin', 'moderator') and (select kind from public.chat_conversations where id = g.conversation_id) <> 'direct' then raise exception 'Chỉ quản trị kênh được ghim' using errcode = '42501'; end if;
  if g.deleted_at is not null then raise exception 'Tin nhắn đã bị xóa' using errcode = '22023'; end if;
  if p_on then insert into public.chat_pins (conversation_id, message_id, pinned_by) values (g.conversation_id, g.id, auth.uid()) on conflict do nothing;
  else delete from public.chat_pins where message_id = g.id; end if;
end $$;
create or replace function public.chat_pins(p_conv uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations; m public.chat_members;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv); select * into m from public.chat_members where conversation_id = p_conv and user_id = auth.uid();
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'seq', g.seq, 'body', left(g.body, 200), 'sender_name', sp.full_name, 'pinned_at', pn.pinned_at) order by pn.pinned_at desc)
    from public.chat_pins pn join public.chat_messages g on g.id = pn.message_id left join public.profiles sp on sp.id = g.sender_id where pn.conversation_id = p_conv and g.deleted_at is null and g.seq >= m.visible_from_seq), '[]'::jsonb);
end $$;

create or replace function public.chat_bookmark(p_msg uuid, p_on boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages;
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg);
  if p_on then insert into public.chat_bookmarks (user_id, message_id) values (auth.uid(), g.id) on conflict do nothing; else delete from public.chat_bookmarks where user_id = auth.uid() and message_id = g.id; end if;
end $$;
-- Tin đã lưu: chỉ những tin người dùng còn quyền xem (đã rời/ bị gỡ thì không còn xem được)
create or replace function public.chat_bookmarks() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.chat_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'conversation_id', g.conversation_id, 'seq', g.seq, 'body', left(g.body, 200), 'sender_name', sp.full_name, 'conversation', case when c.kind = 'direct' then null else c.name end, 'created_at', g.created_at) order by b.created_at desc)
    from public.chat_bookmarks b join public.chat_messages g on g.id = b.message_id join public.chat_conversations c on c.id = g.conversation_id
    join public.chat_members m on m.conversation_id = g.conversation_id and m.user_id = auth.uid() and m.left_at is null and g.seq >= m.visible_from_seq
    left join public.profiles sp on sp.id = g.sender_id where b.user_id = auth.uid() and g.deleted_at is null), '[]'::jsonb);
end $$;

create or replace function public.chat_set_pref(p_conv uuid, p_notify text default null, p_muted boolean default null, p_pinned boolean default null, p_favorite boolean default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.chat_guard(); perform app.chat_conv(p_conv);
  if p_notify is not null and p_notify not in ('all', 'mentions', 'none') then raise exception 'Mức thông báo không hợp lệ' using errcode = '22023'; end if;
  update public.chat_members set notify_level = coalesce(p_notify, notify_level), muted = coalesce(p_muted, muted), pinned = coalesce(p_pinned, pinned), favorite = coalesce(p_favorite, favorite) where conversation_id = p_conv and user_id = auth.uid();
end $$;

-- Thành viên & quản trị kênh
create or replace function public.chat_members(p_conv uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.chat_guard(); perform app.chat_conv(p_conv);
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', p.full_name, 'job_title', p.job_title, 'role', m.role, 'department_id', p.department_id) order by p.full_name)
    from public.chat_members m join public.profiles p on p.id = m.user_id where m.conversation_id = p_conv and m.left_at is null), '[]'::jsonb);
end $$;
create or replace function public.chat_directory() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'job_title', p.job_title, 'department', d.name) order by p.full_name)
    from public.profiles p left join public.departments d on d.id = p.department_id where p.org_id = v_org and p.is_active and p.id <> auth.uid()
      and exists (select 1 from public.user_roles r join public.role_permissions rp on rp.role = r.role and rp.permission = 'chat.use' where r.user_id = p.id)), '[]'::jsonb);
end $$;
create or replace function public.chat_member_add(p_conv uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_role text;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv); v_role := app.chat_role(p_conv);
  if c.kind = 'direct' then raise exception 'Không thêm thành viên vào tin nhắn trực tiếp' using errcode = '22023'; end if;
  if v_role not in ('owner', 'admin', 'moderator') and not (c.kind = 'group') then raise exception 'Bạn không có quyền thêm thành viên' using errcode = '42501'; end if;
  if not exists (select 1 from public.user_roles r join public.role_permissions rp on rp.role = r.role and rp.permission = 'chat.use' where r.user_id = p_user) then raise exception 'Người dùng chưa được cấp quyền Trò chuyện' using errcode = '22023'; end if;
  perform app.chat_add_member(p_conv, p_user, case when c.kind = 'announcement' then 'readonly' else 'member' end);
  perform app.write_audit(c.org_id, 'chat.member_add', 'conversation', p_conv, jsonb_build_object('user', p_user));
end $$;
create or replace function public.chat_member_remove(p_conv uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_role text; v_target text;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv); v_role := app.chat_role(p_conv);
  select role into v_target from public.chat_members where conversation_id = p_conv and user_id = p_user and left_at is null;
  if v_target is null then return; end if;
  if c.kind = 'direct' then raise exception 'Không gỡ thành viên khỏi tin nhắn trực tiếp' using errcode = '22023'; end if;
  if v_role not in ('owner', 'admin') or v_target = 'owner' or (v_target = 'admin' and v_role <> 'owner') then raise exception 'Bạn không có quyền gỡ thành viên này' using errcode = '42501'; end if;
  update public.chat_members set left_at = now() where conversation_id = p_conv and user_id = p_user; -- thu hồi quyền truy cập ngay; thông báo chưa đọc của kênh bị xóa
  delete from public.notifications where user_id = p_user and link = '/tro-chuyen?c=' || p_conv::text and read_at is null;
  perform app.write_audit(c.org_id, 'chat.member_remove', 'conversation', p_conv, jsonb_build_object('user', p_user));
end $$;
create or replace function public.chat_set_role(p_conv uuid, p_user uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv);
  if app.chat_role(p_conv) <> 'owner' then raise exception 'Chỉ chủ sở hữu đổi được vai trò' using errcode = '42501'; end if;
  if p_role not in ('owner', 'admin', 'moderator', 'member', 'guest', 'readonly') or c.kind = 'direct' then raise exception 'Vai trò không hợp lệ' using errcode = '22023'; end if;
  if p_user = auth.uid() then raise exception 'Không tự đổi vai trò của mình' using errcode = '22023'; end if;
  update public.chat_members set role = p_role where conversation_id = p_conv and user_id = p_user and left_at is null;
  if not found then raise exception 'Không tìm thấy thành viên' using errcode = 'P0002'; end if;
  if p_role = 'owner' then update public.chat_members set role = 'admin' where conversation_id = p_conv and user_id = auth.uid(); end if; -- chuyển quyền chủ sở hữu
  perform app.write_audit(c.org_id, 'chat.set_role', 'conversation', p_conv, jsonb_build_object('user', p_user, 'role', p_role));
end $$;
create or replace function public.chat_update(p_conv uuid, p_name text default null, p_description text default null, p_post_policy text default null, p_archived boolean default null) returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv);
  if app.chat_role(p_conv) not in ('owner', 'admin') or c.kind = 'direct' then raise exception 'Bạn không có quyền chỉnh sửa kênh' using errcode = '42501'; end if;
  if p_post_policy is not null and p_post_policy not in ('all', 'admins') then raise exception 'Chính sách đăng không hợp lệ' using errcode = '22023'; end if;
  update public.chat_conversations set name = coalesce(nullif(trim(p_name), ''), name), description = case when p_description is null then description else nullif(trim(p_description), '') end,
    post_policy = coalesce(p_post_policy, post_policy), archived_at = case when p_archived is null then archived_at when p_archived then coalesce(archived_at, now()) else null end, updated_at = now() where id = p_conv;
  perform app.write_audit(c.org_id, 'chat.update', 'conversation', p_conv, jsonb_build_object('archived', p_archived));
end $$;

-- Tìm kiếm: chỉ trong các cuộc trò chuyện người dùng đang là thành viên (và từ mốc được xem); khớp không phân biệt dấu, theo từng từ.
create or replace function public.chat_search(p_q text, p_conv uuid default null, p_limit int default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_terms text[]; v_lim int := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  v_terms := array(select t from unnest(string_to_array(app.unaccent_vi(lower(trim(coalesce(p_q, '')))), ' ')) t where length(t) > 0);
  if coalesce(array_length(v_terms, 1), 0) = 0 or length(p_q) > 100 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.seq desc) from (
    select g.id, g.conversation_id, g.seq, left(g.body, 200) body, sp.full_name sender_name, g.created_at, case when c.kind = 'direct' then op.full_name else c.name end conversation
    from public.chat_messages g join public.chat_members m on m.conversation_id = g.conversation_id and m.user_id = auth.uid() and m.left_at is null and g.seq >= m.visible_from_seq
    join public.chat_conversations c on c.id = g.conversation_id and c.org_id = v_org
    left join public.profiles sp on sp.id = g.sender_id
    left join lateral (select p.full_name from public.chat_members o join public.profiles p on p.id = o.user_id where o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on c.kind = 'direct'
    where g.deleted_at is null and (p_conv is null or g.conversation_id = p_conv) and not exists (select 1 from unnest(v_terms) t where position(t in g.body_norm) = 0)
    order by g.seq desc, g.created_at desc limit v_lim) x), '[]'::jsonb);
end $$;

-- Tạo công việc từ tin nhắn: dùng save_task (không sao chép dữ liệu), rồi đăng thẻ công việc đọc trực tiếp từ module Công việc.
create or replace function public.chat_task_from_message(p_msg uuid, p_title text default null, p_assignees uuid[] default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.chat_messages; v_title text; v_task uuid; v_res jsonb;
begin
  perform app.chat_guard(); g := app.chat_msg(p_msg);
  if g.deleted_at is not null then raise exception 'Tin nhắn đã bị xóa' using errcode = '22023'; end if;
  v_title := left(coalesce(nullif(trim(p_title), ''), g.body), 120);
  v_task := public.save_task(null, v_title, 'other', 'normal', null, null, left(g.body, 2000), null, null, coalesce(p_assignees, '{}'), null);
  v_res := public.chat_send(g.conversation_id, 'task-' || replace(v_task::text, '-', ''), 'Đã tạo công việc: ' || v_title, g.id, g.thread_root, jsonb_build_object('type', 'task', 'id', v_task), '{}', false);
  return jsonb_build_object('task_id', v_task, 'message', v_res);
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_open_direct(uuid)', 'chat_create(text,text,text,uuid[],text)', 'chat_ensure_link_channel(text,uuid)', 'chat_list()', 'chat_unread_total()', 'chat_browse()', 'chat_join(uuid)', 'chat_leave(uuid)',
    'chat_messages(uuid,bigint,bigint,int,uuid)', 'chat_send(uuid,text,text,uuid,uuid,jsonb,uuid[],boolean)', 'chat_edit(uuid,text)', 'chat_delete(uuid)', 'chat_react(uuid,text)', 'chat_mark_read(uuid,bigint)', 'chat_mark_unread(uuid)',
    'chat_pin(uuid,boolean)', 'chat_pins(uuid)', 'chat_bookmark(uuid,boolean)', 'chat_bookmarks()', 'chat_set_pref(uuid,text,boolean,boolean,boolean)', 'chat_members(uuid)', 'chat_directory()', 'chat_member_add(uuid,uuid)',
    'chat_member_remove(uuid,uuid)', 'chat_set_role(uuid,uuid,text)', 'chat_update(uuid,text,text,text,boolean)', 'chat_search(text,uuid,int)', 'chat_task_from_message(uuid,text,uuid[])'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
