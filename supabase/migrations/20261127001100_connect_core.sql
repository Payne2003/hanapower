-- =====================================================================
-- HANA Connect — nền tảng nhắn tin (CHỈ THÊM). Tin nhắn lưu CSDL trước khi báo thành công; Realtime chỉ là gợi ý (đổi last_seq), dữ liệu luôn lấy lại theo con trỏ seq.
-- Dùng lại: profiles / departments / projects / project_members / tasks / notifications. Không tạo lại thảo luận video (video_comments giữ nguyên).
-- =====================================================================
insert into public.role_permissions (role, permission) values
  ('system_admin', 'chat.use'), ('manager', 'chat.use'), ('team_lead', 'chat.use'), ('content', 'chat.use'), ('editor', 'chat.use'), ('accountant', 'chat.use'), ('hr', 'chat.use'),
  ('system_admin', 'chat.create_channel'), ('manager', 'chat.create_channel'), ('team_lead', 'chat.create_channel'),
  ('system_admin', 'chat.announce'), ('manager', 'chat.announce'),
  ('system_admin', 'chat.admin')
on conflict do nothing;

create table public.chat_conversations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('direct', 'group', 'channel', 'announcement')),
  visibility text not null default 'private' check (visibility in ('public', 'private')),
  name text check (name is null or length(trim(name)) between 1 and 80), description text check (description is null or length(description) <= 500),
  direct_key text, link_type text check (link_type is null or link_type in ('department', 'project', 'video', 'account', 'opportunity')), link_id uuid,
  post_policy text not null default 'all' check (post_policy in ('all', 'admins')), history_for_new boolean not null default true,
  created_by uuid references auth.users(id) on delete set null, last_seq bigint not null default 0, last_message_at timestamptz, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), check (kind <> 'direct' or visibility = 'private'));
create unique index chat_direct_key_idx on public.chat_conversations(org_id, direct_key) where direct_key is not null;
create unique index chat_link_idx on public.chat_conversations(org_id, link_type, link_id) where link_type is not null and kind = 'channel';

create table public.chat_members (
  org_id uuid not null, conversation_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'moderator', 'member', 'guest', 'readonly')),
  joined_at timestamptz not null default now(), left_at timestamptz, visible_from_seq bigint not null default 0, last_read_seq bigint not null default 0,
  notify_level text not null default 'all' check (notify_level in ('all', 'mentions', 'none')), muted boolean not null default false, pinned boolean not null default false, favorite boolean not null default false,
  primary key (conversation_id, user_id), foreign key (org_id, conversation_id) references public.chat_conversations(org_id, id) on delete cascade);
create index chat_members_user_idx on public.chat_members(user_id) where left_at is null;

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, conversation_id uuid not null, seq bigint not null,
  sender_id uuid references auth.users(id) on delete set null, kind text not null default 'text' check (kind in ('text', 'system')),
  body text not null check (length(trim(body)) > 0 and length(body) <= 8000), body_norm text not null,
  reply_to uuid references public.chat_messages(id) on delete set null, thread_root uuid references public.chat_messages(id) on delete set null,
  client_id text check (client_id is null or length(client_id) between 8 and 64), entity jsonb,
  edited_at timestamptz, deleted_at timestamptz, deleted_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (conversation_id, seq), foreign key (org_id, conversation_id) references public.chat_conversations(org_id, id) on delete cascade);
create unique index chat_messages_idem_idx on public.chat_messages(conversation_id, sender_id, client_id) where client_id is not null;
create index chat_messages_thread_idx on public.chat_messages(thread_root, seq) where thread_root is not null;
create index chat_messages_search_idx on public.chat_messages using gin (to_tsvector('simple', body_norm)) where deleted_at is null;

create table public.chat_message_revisions (id bigint generated always as identity primary key, message_id uuid not null references public.chat_messages(id) on delete cascade, body text not null, edited_by uuid, edited_at timestamptz not null default now());
create table public.chat_reactions (message_id uuid not null references public.chat_messages(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, emoji text not null check (length(emoji) between 1 and 16), created_at timestamptz not null default now(), primary key (message_id, user_id, emoji));
create table public.chat_mentions (message_id uuid not null references public.chat_messages(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, conversation_id uuid not null, seq bigint not null, primary key (message_id, user_id));
create index chat_mentions_user_idx on public.chat_mentions(user_id, conversation_id, seq);
create table public.chat_pins (conversation_id uuid not null, message_id uuid not null references public.chat_messages(id) on delete cascade, pinned_by uuid references auth.users(id) on delete set null, pinned_at timestamptz not null default now(), primary key (conversation_id, message_id));
create table public.chat_bookmarks (user_id uuid not null references auth.users(id) on delete cascade, message_id uuid not null references public.chat_messages(id) on delete cascade, note text check (note is null or length(note) <= 500), created_at timestamptz not null default now(), primary key (user_id, message_id));

-- Ghi chỉ qua RPC; chỉ hội thoại được đọc trực tiếp (RLS theo thành viên) để Realtime gợi ý cập nhật mà không lộ nội dung.
do $$ declare t text; begin
  foreach t in array array['chat_conversations', 'chat_members', 'chat_messages', 'chat_message_revisions', 'chat_reactions', 'chat_mentions', 'chat_pins', 'chat_bookmarks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
create or replace function app.chat_is_member(p_conv uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_members m where m.conversation_id = p_conv and m.user_id = auth.uid() and m.left_at is null)
$$;
revoke all on function app.chat_is_member(uuid) from public, anon;
grant execute on function app.chat_is_member(uuid) to authenticated;
grant select (id, org_id, kind, last_seq, last_message_at, updated_at) on public.chat_conversations to authenticated;
create policy chat_conv_sel on public.chat_conversations for select to authenticated using (org_id = app.current_org_id() and app.chat_is_member(id));
do $$ begin if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then alter publication supabase_realtime add table public.chat_conversations; end if; end $$;
