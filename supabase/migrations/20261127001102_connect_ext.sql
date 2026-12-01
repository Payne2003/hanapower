-- HANA Connect — mở rộng: tệp & ghi âm, thăm dò, thẻ bản ghi, hiện diện / đang gõ / đã xem, quản trị, lưu giữ & xuất dữ liệu (CHỈ THÊM).
create table public.chat_files (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, conversation_id uuid not null, uploader_id uuid references auth.users(id) on delete set null,
  name text not null check (length(name) between 1 and 160), mime text not null, size int not null check (size between 1 and 8388608), content bytea not null, created_at timestamptz not null default now(),
  foreign key (org_id, conversation_id) references public.chat_conversations(org_id, id) on delete cascade);
create index chat_files_conv_idx on public.chat_files(conversation_id, created_at desc);

create table public.chat_polls (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, conversation_id uuid not null, message_id uuid references public.chat_messages(id) on delete cascade, created_by uuid references auth.users(id) on delete set null,
  question text not null check (length(trim(question)) between 1 and 300), multiple boolean not null default false, closed_at timestamptz, created_at timestamptz not null default now(),
  foreign key (org_id, conversation_id) references public.chat_conversations(org_id, id) on delete cascade);
create table public.chat_poll_options (id uuid primary key default gen_random_uuid(), poll_id uuid not null references public.chat_polls(id) on delete cascade, label text not null check (length(trim(label)) between 1 and 120), position int not null);
create table public.chat_poll_votes (poll_id uuid not null references public.chat_polls(id) on delete cascade, option_id uuid not null references public.chat_poll_options(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), primary key (option_id, user_id));
create index chat_poll_votes_poll_idx on public.chat_poll_votes(poll_id, user_id);

-- Hiện diện: một dòng cho mỗi người, KHÔNG lưu lịch sử (không phải công cụ theo dõi nhân viên); người dùng có thể ẩn.
create table public.chat_presence (user_id uuid primary key references auth.users(id) on delete cascade, org_id uuid not null, last_seen timestamptz not null default now(), hide_online boolean not null default false, hide_receipts boolean not null default false);
create table public.chat_typing (conversation_id uuid not null references public.chat_conversations(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, until timestamptz not null, primary key (conversation_id, user_id));
create table public.chat_settings (org_id uuid primary key references public.organizations(id) on delete cascade, retention_days int check (retention_days is null or retention_days between 30 and 3650), allow_export boolean not null default true, updated_at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['chat_files', 'chat_polls', 'chat_poll_options', 'chat_poll_votes', 'chat_presence', 'chat_typing', 'chat_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create or replace function app.chat_can_post(p_conv uuid) returns public.chat_conversations language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations := app.chat_conv(p_conv); v_role text := app.chat_role(p_conv);
begin
  if c.archived_at is not null then raise exception 'Cuộc trò chuyện đã lưu trữ' using errcode = '22023'; end if;
  if v_role = 'readonly' or (c.post_policy = 'admins' and v_role not in ('owner', 'admin', 'moderator')) then raise exception 'Bạn không có quyền đăng trong kênh này' using errcode = '42501'; end if;
  return c;
end $$;
create or replace function app.chat_admin() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('chat.admin') then raise exception 'Chỉ quản trị Trò chuyện' using errcode = '42501'; end if;
  return app.current_org_id();
end $$;
revoke all on function app.chat_can_post(uuid), app.chat_admin() from public, anon, authenticated;

-- Tệp & ghi âm: kiểm tra MIME/kích thước/đầu tệp; tải xuống chỉ qua RPC kiểm quyền.
create or replace function public.chat_add_file(p_conv uuid, p_name text, p_mime text, p_b64 text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); c public.chat_conversations; v_bin bytea; v_id uuid; v_name text := left(regexp_replace(trim(coalesce(p_name, '')), E'[/\\\\\r\n]', '_', 'g'), 160); v_mime text := lower(split_part(coalesce(p_mime, ''), ';', 1));
begin
  c := app.chat_can_post(p_conv);
  if v_name = '' then raise exception 'Thiếu tên tệp' using errcode = '22023'; end if;
  if v_mime not in ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation') then
    raise exception 'Định dạng tệp không được hỗ trợ' using errcode = '22023'; end if;
  begin v_bin := decode(coalesce(p_b64, ''), 'base64'); exception when others then raise exception 'Nội dung tệp không hợp lệ' using errcode = '22023'; end;
  if length(v_bin) = 0 or length(v_bin) > 8388608 then raise exception 'Tệp phải từ 1 byte đến 8 MB' using errcode = '22023'; end if;
  if (v_mime = 'application/pdf' and substring(v_bin from 1 for 4) <> '\x25504446') or (v_mime = 'image/png' and substring(v_bin from 1 for 4) <> '\x89504e47') or (v_mime = 'image/jpeg' and substring(v_bin from 1 for 2) <> '\xffd8') then
    raise exception 'Nội dung tệp không khớp định dạng' using errcode = '22023'; end if;
  if (select coalesce(sum(size), 0) from public.chat_files where uploader_id = auth.uid() and created_at > now() - interval '1 hour') + length(v_bin) > 104857600 then raise exception 'Đã vượt hạn mức tải lên (100 MB/giờ)' using errcode = '54000'; end if;
  insert into public.chat_files (org_id, conversation_id, uploader_id, name, mime, size, content) values (v_org, p_conv, auth.uid(), v_name, v_mime, length(v_bin), v_bin) returning id into v_id;
  return jsonb_build_object('id', v_id, 'name', v_name, 'mime', v_mime, 'size', length(v_bin));
end $$;
create or replace function public.chat_get_file(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.chat_files; m public.chat_members;
begin
  perform app.chat_guard();
  select * into f from public.chat_files where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  select * into m from public.chat_members where conversation_id = f.conversation_id and user_id = auth.uid() and left_at is null;
  if not found or not (f.uploader_id = auth.uid() or exists (select 1 from public.chat_messages g where g.conversation_id = f.conversation_id and g.entity->>'id' = f.id::text and g.deleted_at is null and g.seq >= m.visible_from_seq)) then
    raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  return jsonb_build_object('name', f.name, 'mime', f.mime, 'size', f.size, 'b64', encode(f.content, 'base64'));
end $$;

-- Kiểm tra & chuẩn hóa thẻ đính kèm: chỉ nhận các kiểu đã biết, dựng lại từ dữ liệu thật (không tin dữ liệu máy khách).
create or replace function app.chat_entity(p_conv uuid, p_entity jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t text := p_entity->>'type'; v_id uuid; f public.chat_files; v_kind text := p_entity->>'kind';
begin
  if p_entity is null then return null; end if;
  begin v_id := (p_entity->>'id')::uuid; exception when others then raise exception 'Thẻ đính kèm không hợp lệ' using errcode = '22023'; end;
  if t = 'task' then
    if not exists (select 1 from public.tasks where id = v_id and org_id = app.current_org_id()) then raise exception 'Công việc không tồn tại' using errcode = '22023'; end if;
    return jsonb_build_object('type', 'task', 'id', v_id);
  elsif t = 'file' then
    select * into f from public.chat_files where id = v_id and conversation_id = p_conv and uploader_id = auth.uid();
    if not found then raise exception 'Tệp không hợp lệ' using errcode = '22023'; end if;
    return jsonb_build_object('type', 'file', 'id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size);
  elsif t = 'poll' then
    if not exists (select 1 from public.chat_polls where id = v_id and conversation_id = p_conv and created_by = auth.uid() and message_id is null) then raise exception 'Thăm dò không hợp lệ' using errcode = '22023'; end if;
    return jsonb_build_object('type', 'poll', 'id', v_id);
  elsif t = 'record' then
    if v_kind not in ('video', 'opportunity', 'account', 'quote', 'contract', 'order') then raise exception 'Loại bản ghi không hợp lệ' using errcode = '22023'; end if;
    return jsonb_build_object('type', 'record', 'kind', v_kind, 'id', v_id);
  end if;
  raise exception 'Loại thẻ không được hỗ trợ' using errcode = '22023';
end $$;
revoke all on function app.chat_entity(uuid, jsonb) from public, anon, authenticated;

-- Gửi tin (bản mở rộng): chuẩn hóa thẻ, gắn thăm dò vào tin, xóa trạng thái "đang gõ".
create or replace function public.chat_send(p_conv uuid, p_client_id text, p_body text, p_reply_to uuid default null, p_thread_root uuid default null, p_entity jsonb default null, p_mentions uuid[] default '{}', p_mention_all boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); c public.chat_conversations; v_role text; v_old public.chat_messages; v_seq bigint; v_id uuid; v_body text := trim(coalesce(p_body, '')); v_mem uuid[]; u uuid; r record; v_link text; v_name text; v_entity jsonb;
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

-- Thăm dò ý kiến (bỏ phiếu ẩn danh: chỉ trả số phiếu và lựa chọn của chính mình)
create or replace function public.chat_poll_create(p_conv uuid, p_question text, p_options text[], p_multiple boolean default false, p_client_id text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_poll uuid; o text; i int := 0; v_opts text[] := array(select trim(x) from unnest(coalesce(p_options, '{}')) x where length(trim(x)) > 0);
begin
  perform app.chat_can_post(p_conv);
  if coalesce(array_length(v_opts, 1), 0) not between 2 and 10 then raise exception 'Thăm dò cần từ 2 đến 10 lựa chọn' using errcode = '22023'; end if;
  insert into public.chat_polls (org_id, conversation_id, created_by, question, multiple) values (v_org, p_conv, auth.uid(), trim(coalesce(p_question, '')), coalesce(p_multiple, false)) returning id into v_poll;
  foreach o in array v_opts loop i := i + 1; insert into public.chat_poll_options (poll_id, label, position) values (v_poll, left(o, 120), i); end loop;
  return jsonb_build_object('poll_id', v_poll, 'message', public.chat_send(p_conv, coalesce(p_client_id, 'poll-' || replace(v_poll::text, '-', '')), '📊 ' || trim(p_question), null, null, jsonb_build_object('type', 'poll', 'id', v_poll), '{}', false));
end $$;
create or replace function app.chat_poll(p_poll uuid) returns public.chat_polls language plpgsql stable security definer set search_path = '' as $$
declare p public.chat_polls;
begin
  select * into p from public.chat_polls where id = p_poll and org_id = app.current_org_id();
  if not found or app.chat_role(p.conversation_id) is null then raise exception 'Không tìm thấy thăm dò' using errcode = 'P0002'; end if;
  return p;
end $$;
revoke all on function app.chat_poll(uuid) from public, anon, authenticated;
create or replace function public.chat_poll_get(p_poll uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.chat_polls;
begin
  perform app.chat_guard(); p := app.chat_poll(p_poll);
  return jsonb_build_object('id', p.id, 'question', p.question, 'multiple', p.multiple, 'closed', p.closed_at is not null, 'mine_owner', p.created_by = auth.uid(),
    'voters', (select count(distinct user_id) from public.chat_poll_votes where poll_id = p.id),
    'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'votes', (select count(*) from public.chat_poll_votes v where v.option_id = o.id), 'mine', exists (select 1 from public.chat_poll_votes v where v.option_id = o.id and v.user_id = auth.uid())) order by o.position)
      from public.chat_poll_options o where o.poll_id = p.id));
end $$;
create or replace function public.chat_poll_vote(p_poll uuid, p_option uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.chat_polls;
begin
  perform app.chat_guard(); p := app.chat_poll(p_poll);
  if p.closed_at is not null then raise exception 'Thăm dò đã đóng' using errcode = '22023'; end if;
  if app.chat_role(p.conversation_id) = 'readonly' then raise exception 'Bạn không có quyền bình chọn' using errcode = '42501'; end if;
  if not exists (select 1 from public.chat_poll_options where id = p_option and poll_id = p.id) then raise exception 'Lựa chọn không hợp lệ' using errcode = '22023'; end if;
  if exists (select 1 from public.chat_poll_votes where option_id = p_option and user_id = auth.uid()) then delete from public.chat_poll_votes where option_id = p_option and user_id = auth.uid(); return; end if;
  if not p.multiple then delete from public.chat_poll_votes where poll_id = p.id and user_id = auth.uid(); end if;
  insert into public.chat_poll_votes (poll_id, option_id, user_id) values (p.id, p_option, auth.uid());
end $$;
create or replace function public.chat_poll_close(p_poll uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.chat_polls;
begin
  perform app.chat_guard(); p := app.chat_poll(p_poll);
  if p.created_by <> auth.uid() and app.chat_role(p.conversation_id) not in ('owner', 'admin', 'moderator') then raise exception 'Chỉ người tạo hoặc điều hành viên đóng được thăm dò' using errcode = '42501'; end if;
  update public.chat_polls set closed_at = coalesce(closed_at, now()) where id = p.id;
end $$;

-- Thẻ bản ghi (video / CRM / báo giá / hợp đồng / đơn hàng): SECURITY INVOKER → đọc theo quyền (RLS) của người xem, không sao chép dữ liệu.
create or replace function public.chat_card(p_kind text, p_id uuid) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare r jsonb;
begin
  if p_kind = 'video' then select jsonb_build_object('title', code || ' — ' || title, 'status', stage::text, 'href', '/video/' || id) into r from public.videos where id = p_id;
  elsif p_kind = 'opportunity' then select jsonb_build_object('title', code || ' — ' || name, 'status', stage::text, 'href', '/co-hoi/' || id) into r from public.opportunities where id = p_id and deleted_at is null;
  elsif p_kind = 'account' then select jsonb_build_object('title', code || ' — ' || name, 'status', stage::text, 'href', '/tai-khoan/' || id) into r from public.accounts where id = p_id and deleted_at is null;
  elsif p_kind = 'quote' then select jsonb_build_object('title', code, 'status', status::text, 'href', '/bao-gia/' || id, 'approval', status::text = 'pending_approval') into r from public.quotes where id = p_id and deleted_at is null;
  elsif p_kind = 'contract' then select jsonb_build_object('title', code, 'status', status::text, 'href', '/hop-dong/' || id) into r from public.contracts where id = p_id and deleted_at is null;
  elsif p_kind = 'order' then select jsonb_build_object('title', code, 'status', status::text, 'href', '/don-hang/' || id) into r from public.orders where id = p_id and deleted_at is null;
  else raise exception 'Loại bản ghi không hợp lệ' using errcode = '22023'; end if;
  return r;
end $$;
create or replace function public.chat_share_record(p_conv uuid, p_kind text, p_id uuid, p_note text default null, p_client_id text default null) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v jsonb := public.chat_card(p_kind, p_id);
begin
  if v is null then raise exception 'Không tìm thấy bản ghi hoặc bạn không có quyền xem' using errcode = 'P0002'; end if;
  return public.chat_send(p_conv, coalesce(p_client_id, 'rec-' || replace(gen_random_uuid()::text, '-', '')), coalesce(nullif(trim(p_note), ''), v->>'title'), null, null, jsonb_build_object('type', 'record', 'kind', p_kind, 'id', p_id), '{}', false);
end $$;

-- Hiện diện, đang gõ, đã xem
create or replace function public.chat_heartbeat(p_conv uuid default null, p_typing boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard();
begin
  insert into public.chat_presence (user_id, org_id, last_seen) values (auth.uid(), v_org, now()) on conflict (user_id) do update set last_seen = now();
  if p_conv is not null and p_typing and app.chat_role(p_conv) is not null then
    insert into public.chat_typing (conversation_id, user_id, until) values (p_conv, auth.uid(), now() + interval '6 seconds') on conflict (conversation_id, user_id) do update set until = excluded.until;
  end if;
end $$;
create or replace function public.chat_set_privacy(p_hide_online boolean default null, p_hide_receipts boolean default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard();
begin
  insert into public.chat_presence (user_id, org_id, hide_online, hide_receipts) values (auth.uid(), v_org, coalesce(p_hide_online, false), coalesce(p_hide_receipts, false))
  on conflict (user_id) do update set hide_online = coalesce(p_hide_online, public.chat_presence.hide_online), hide_receipts = coalesce(p_hide_receipts, public.chat_presence.hide_receipts);
  return (select jsonb_build_object('hide_online', hide_online, 'hide_receipts', hide_receipts) from public.chat_presence where user_id = auth.uid());
end $$;
create or replace function public.chat_status(p_conv uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations := app.chat_conv(p_conv); v_n int;
begin
  perform app.chat_guard();
  select count(*) into v_n from public.chat_members where conversation_id = p_conv and left_at is null;
  return jsonb_build_object(
    'me', (select jsonb_build_object('hide_online', hide_online, 'hide_receipts', hide_receipts) from public.chat_presence where user_id = auth.uid()),
    'online', coalesce((select jsonb_agg(m.user_id) from public.chat_members m join public.chat_presence p on p.user_id = m.user_id where m.conversation_id = p_conv and m.left_at is null and not p.hide_online and p.last_seen > now() - interval '45 seconds'), '[]'::jsonb),
    'typing', coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'name', pr.full_name)) from public.chat_typing t join public.profiles pr on pr.id = t.user_id where t.conversation_id = p_conv and t.until > now() and t.user_id <> auth.uid()), '[]'::jsonb),
    'receipts', case when v_n <= 30 then coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', pr.full_name, 'last_read_seq', m.last_read_seq)) from public.chat_members m join public.profiles pr on pr.id = m.user_id
        left join public.chat_presence p on p.user_id = m.user_id where m.conversation_id = p_conv and m.left_at is null and m.user_id <> auth.uid() and coalesce(not p.hide_receipts, true)), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- Quản trị (chat.admin): chỉ số liệu & siêu dữ liệu kênh — KHÔNG đọc nội dung riêng tư.
create or replace function public.chat_admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin();
begin
  return jsonb_build_object(
    'conversations', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.chat_conversations where org_id = v_org and archived_at is null group by kind) x),
    'archived', (select count(*) from public.chat_conversations where org_id = v_org and archived_at is not null),
    'messages', (select count(*) from public.chat_messages where org_id = v_org and deleted_at is null),
    'messages_24h', (select count(*) from public.chat_messages where org_id = v_org and created_at > now() - interval '24 hours'),
    'files', (select count(*) from public.chat_files where org_id = v_org), 'file_bytes', (select coalesce(sum(size), 0) from public.chat_files where org_id = v_org),
    'online_now', (select count(*) from public.chat_presence where org_id = v_org and not hide_online and last_seen > now() - interval '45 seconds'));
end $$;
create or replace function public.chat_admin_channels() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'visibility', c.visibility, 'archived', c.archived_at is not null, 'members', (select count(*) from public.chat_members m where m.conversation_id = c.id and m.left_at is null),
      'owner', (select p.full_name from public.chat_members m join public.profiles p on p.id = m.user_id where m.conversation_id = c.id and m.role = 'owner' and m.left_at is null limit 1), 'last_at', c.last_message_at) order by c.last_message_at desc nulls last)
    from public.chat_conversations c where c.org_id = v_org and c.kind <> 'direct'), '[]'::jsonb);
end $$;
create or replace function public.chat_admin_archive(p_conv uuid, p_archived boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin();
begin
  update public.chat_conversations set archived_at = case when p_archived then coalesce(archived_at, now()) else null end, updated_at = now() where id = p_conv and org_id = v_org and kind <> 'direct';
  if not found then raise exception 'Không tìm thấy kênh' using errcode = 'P0002'; end if;
  perform app.write_audit(v_org, 'chat.admin_archive', 'conversation', p_conv, jsonb_build_object('archived', p_archived));
end $$;
create or replace function public.chat_admin_settings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin();
begin
  return coalesce((select jsonb_build_object('retention_days', retention_days, 'allow_export', allow_export) from public.chat_settings where org_id = v_org), jsonb_build_object('retention_days', null, 'allow_export', true));
end $$;
create or replace function public.chat_admin_save_settings(p_retention_days int, p_allow_export boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin();
begin
  insert into public.chat_settings (org_id, retention_days, allow_export) values (v_org, p_retention_days, coalesce(p_allow_export, true))
  on conflict (org_id) do update set retention_days = excluded.retention_days, allow_export = excluded.allow_export, updated_at = now();
  perform app.write_audit(v_org, 'chat.settings', 'organization', v_org, jsonb_build_object('retention_days', p_retention_days, 'allow_export', p_allow_export));
end $$;
-- Dọn theo chính sách lưu giữ: xóa nội dung tin quá hạn và tệp liên quan (chạy thủ công bởi quản trị; chưa có tác vụ định kỳ). Nhật ký chỉ ghi số lượng.
create or replace function public.chat_admin_purge() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin(); v_days int; v_msgs int; v_files int;
begin
  select retention_days into v_days from public.chat_settings where org_id = v_org;
  if v_days is null then raise exception 'Chưa đặt chính sách lưu giữ' using errcode = '22023'; end if;
  with d as (update public.chat_messages set body = '[Đã xóa theo chính sách lưu giữ]', body_norm = '', entity = null, deleted_at = coalesce(deleted_at, now())
    where org_id = v_org and created_at < now() - make_interval(days => v_days) and not (deleted_at is not null and body = '[Đã xóa theo chính sách lưu giữ]') returning id)
  select count(*) into v_msgs from d;
  delete from public.chat_message_revisions r using public.chat_messages g where r.message_id = g.id and g.org_id = v_org and g.created_at < now() - make_interval(days => v_days);
  with f as (delete from public.chat_files where org_id = v_org and created_at < now() - make_interval(days => v_days) returning id) select count(*) into v_files from f;
  perform app.write_audit(v_org, 'chat.purge', 'organization', v_org, jsonb_build_object('retention_days', v_days, 'messages', v_msgs, 'files', v_files));
  return jsonb_build_object('messages', v_msgs, 'files', v_files);
end $$;
create or replace function public.chat_admin_audit(p_limit int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'action', a.action, 'actor', p.full_name, 'details', a.details) order by a.created_at desc)
    from (select * from public.audit_logs where org_id = v_org and action like 'chat.%' order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) a left join public.profiles p on p.id = a.actor_id), '[]'::jsonb);
end $$;

-- Xuất dữ liệu: thành viên xuất phần cuộc trò chuyện mình được xem (nếu tổ chức cho phép). Nhật ký chỉ ghi số lượng, không chép nội dung.
create or replace function public.chat_export(p_conv uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; m public.chat_members; v_ok boolean; v jsonb; v_n int;
begin
  perform app.chat_guard(); c := app.chat_conv(p_conv); select * into m from public.chat_members where conversation_id = p_conv and user_id = auth.uid();
  select coalesce((select allow_export from public.chat_settings where org_id = c.org_id), true) into v_ok;
  if not v_ok then raise exception 'Tổ chức không cho phép xuất dữ liệu trò chuyện' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('seq', g.seq, 'at', g.created_at, 'sender', sp.full_name, 'body', case when g.deleted_at is null then g.body end, 'deleted', g.deleted_at is not null, 'edited', g.edited_at is not null, 'attachment', g.entity->>'type') order by g.seq), '[]'::jsonb), count(*)
    into v, v_n from (select * from public.chat_messages where conversation_id = p_conv and seq >= m.visible_from_seq order by seq limit 50000) g left join public.profiles sp on sp.id = g.sender_id;
  perform app.write_audit(c.org_id, 'chat.export', 'conversation', p_conv, jsonb_build_object('messages', v_n));
  return jsonb_build_object('conversation', case when c.kind = 'direct' then 'Tin nhắn trực tiếp' else c.name end, 'kind', c.kind, 'exported_at', now(), 'exported_by', (select full_name from public.profiles where id = auth.uid()), 'messages', v);
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_add_file(uuid,text,text,text)', 'chat_get_file(uuid)', 'chat_send(uuid,text,text,uuid,uuid,jsonb,uuid[],boolean)', 'chat_poll_create(uuid,text,text[],boolean,text)', 'chat_poll_get(uuid)', 'chat_poll_vote(uuid,uuid)', 'chat_poll_close(uuid)',
    'chat_card(text,uuid)', 'chat_share_record(uuid,text,uuid,text,text)', 'chat_heartbeat(uuid,boolean)', 'chat_set_privacy(boolean,boolean)', 'chat_status(uuid)', 'chat_admin_overview()', 'chat_admin_channels()', 'chat_admin_archive(uuid,boolean)',
    'chat_admin_settings()', 'chat_admin_save_settings(int,boolean)', 'chat_admin_purge()', 'chat_admin_audit(int)', 'chat_export(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Chỉ mục cho khóa ngoại (xóa cuộc trò chuyện/tin nhắn lớn không bị quét toàn bảng).
create index chat_messages_reply_idx on public.chat_messages(reply_to) where reply_to is not null;
create index chat_pins_message_idx on public.chat_pins(message_id);
create index chat_bookmarks_message_idx on public.chat_bookmarks(message_id);
create index chat_revisions_message_idx on public.chat_message_revisions(message_id);
create index chat_polls_message_idx on public.chat_polls(message_id) where message_id is not null;
create index chat_poll_options_poll_idx on public.chat_poll_options(poll_id);

-- Hiệu năng khi lịch sử lớn: đếm chưa đọc có trần 100 (hiển thị "99+"), tìm kiếm dùng chỉ mục GIN (khớp tiền tố từ).
create or replace function public.chat_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard();
begin
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.pinned desc, t.last_at desc nulls last) from (
    select c.id, c.kind, c.visibility, case when c.kind = 'direct' then op.full_name else c.name end name, c.description, c.link_type, c.link_id, c.last_seq, c.last_message_at last_at, c.archived_at is not null archived,
      m.role, m.pinned, m.favorite, m.muted, m.notify_level, m.last_read_seq, c.post_policy,
      (select count(*) from public.chat_members x where x.conversation_id = c.id and x.left_at is null)::int member_count,
      case when c.kind = 'direct' then op.id end other_id, case when c.kind = 'direct' then op.job_title end other_title,
      (select count(*) from (select 1 from public.chat_messages g where g.conversation_id = c.id and g.seq > greatest(m.last_read_seq, m.visible_from_seq - 1) and g.sender_id is distinct from auth.uid() and g.deleted_at is null and g.thread_root is null limit 100) q)::int unread,
      (select count(*) from (select 1 from public.chat_mentions k where k.conversation_id = c.id and k.user_id = auth.uid() and k.seq > m.last_read_seq limit 100) q)::int mentions,
      (select jsonb_build_object('body', left(g.body, 120), 'sender', sp.full_name, 'seq', g.seq, 'kind', g.kind) from public.chat_messages g left join public.profiles sp on sp.id = g.sender_id
        where g.conversation_id = c.id and g.deleted_at is null and g.thread_root is null and g.seq >= m.visible_from_seq order by g.seq desc limit 1) last_message
    from public.chat_members m join public.chat_conversations c on c.id = m.conversation_id
    left join lateral (select p.id, p.full_name, p.job_title from public.chat_members o join public.profiles p on p.id = o.user_id where o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on c.kind = 'direct'
    where m.user_id = auth.uid() and m.left_at is null and c.org_id = v_org) t), '[]'::jsonb);
end $$;
create or replace function public.chat_unread_total() returns int language plpgsql stable security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('chat.use') then return 0; end if;
  return coalesce((select sum((select count(*) from (select 1 from public.chat_messages g where g.conversation_id = m.conversation_id and g.seq > greatest(m.last_read_seq, m.visible_from_seq - 1) and g.sender_id is distinct from auth.uid() and g.deleted_at is null and g.thread_root is null limit 100) q))
    from public.chat_members m where m.user_id = auth.uid() and m.left_at is null and not m.muted), 0)::int;
end $$;
create or replace function public.chat_search(p_q text, p_conv uuid default null, p_limit int default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.chat_guard(); v_q text; v_lim int := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  -- Khớp theo tiền tố từ, không phân biệt dấu (dùng chỉ mục GIN); mỗi từ khóa phải xuất hiện.
  v_q := array_to_string(array(select t || ':*' from (select regexp_replace(x, '[^a-z0-9]', '', 'g') t from unnest(string_to_array(app.unaccent_vi(lower(trim(coalesce(p_q, '')))), ' ')) x) y where length(t) > 0), ' & ');
  if v_q = '' or length(p_q) > 100 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.seq desc) from (
    select g.id, g.conversation_id, g.seq, left(g.body, 200) body, sp.full_name sender_name, g.created_at, case when c.kind = 'direct' then op.full_name else c.name end conversation
    from public.chat_messages g join public.chat_members m on m.conversation_id = g.conversation_id and m.user_id = auth.uid() and m.left_at is null and g.seq >= m.visible_from_seq
    join public.chat_conversations c on c.id = g.conversation_id and c.org_id = v_org
    left join public.profiles sp on sp.id = g.sender_id
    left join lateral (select p.full_name from public.chat_members o join public.profiles p on p.id = o.user_id where o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on c.kind = 'direct'
    where g.deleted_at is null and (p_conv is null or g.conversation_id = p_conv) and to_tsvector('simple', g.body_norm) @@ to_tsquery('simple', v_q)
    order by g.created_at desc, g.seq desc limit v_lim) x), '[]'::jsonb);
end $$;

-- Phân trang dùng chỉ mục (conversation_id, seq) theo cả hai chiều (không sắp xếp lại toàn bộ lịch sử).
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
    from ((select * from public.chat_messages g where p_after is null and g.conversation_id = p_conv and g.seq >= m.visible_from_seq
        and ((p_thread is null and g.thread_root is null) or (p_thread is not null and (g.thread_root = p_thread or g.id = p_thread)))
        and (p_before is null or g.seq < p_before) order by g.seq desc limit v_lim)
      union all
      (select * from public.chat_messages g where p_after is not null and g.conversation_id = p_conv and g.seq >= m.visible_from_seq
        and ((p_thread is null and g.thread_root is null) or (p_thread is not null and (g.thread_root = p_thread or g.id = p_thread)))
        and g.seq > p_after order by g.seq asc limit v_lim)) p
    left join public.profiles sp on sp.id = p.sender_id) r;
  return jsonb_build_object('last_seq', c.last_seq, 'my_last_read', m.last_read_seq, 'has_more', v_count = v_lim, 'messages', v_msgs);
end $$;
