-- =====================================================================
-- 0995 · Liên hệ → Contact 360 (schema)
--   Chỉ THÊM cột / bảng (tương thích ngược). Dùng lại accounts, opportunities, quotes, contracts, orders, projects, tasks, crm_notes,
--   account_activities (nay dùng chung cho liên hệ), audit_logs, saved_views, user_prefs, notifications.
--   Rollback: docs/lien-he-360.md.
-- =====================================================================
create extension if not exists unaccent with schema extensions;

-- Chuẩn hóa dùng cho tìm kiếm không dấu / phát hiện trùng
create or replace function app.unaccent_vi(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, replace(replace(coalesce(p, ''), 'đ', 'd'), 'Đ', 'D')))
$$;
create or replace function app.norm_name(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(trim(app.unaccent_vi(p)), '\s+', ' ', 'g')
$$;
-- Số điện thoại về dạng nội địa chỉ chữ số: +84 901 234 567 → 0901234567
create or replace function app.norm_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select case when d = '' then '' when d ~ '^84[0-9]{9,10}$' then '0' || substr(d, 3) else d end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') d) x
$$;
grant execute on function app.unaccent_vi(text), app.norm_name(text), app.norm_phone(text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Cột mới của contacts
-- ---------------------------------------------------------------------
create type public.contact_status as enum
  ('new', 'verified', 'approaching', 'interacting', 'caring', 'active', 'paused', 'lost_contact', 'moved', 'invalid', 'archived');

alter table public.org_counters add column if not exists last_contact_no int not null default 0, add column if not exists last_ticket_no int not null default 0;
create or replace function app.next_no(p_org uuid, p_kind text) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  insert into public.org_counters (org_id) values (p_org) on conflict do nothing;
  if p_kind = 'project' then update public.org_counters set last_project_no = last_project_no + 1 where org_id = p_org returning last_project_no into v;
  elsif p_kind = 'quote' then update public.org_counters set last_quote_no = last_quote_no + 1 where org_id = p_org returning last_quote_no into v;
  elsif p_kind = 'contract' then update public.org_counters set last_contract_no = last_contract_no + 1 where org_id = p_org returning last_contract_no into v;
  elsif p_kind = 'order' then update public.org_counters set last_order_no = last_order_no + 1 where org_id = p_org returning last_order_no into v;
  elsif p_kind = 'account' then update public.org_counters set last_account_no = last_account_no + 1 where org_id = p_org returning last_account_no into v;
  elsif p_kind = 'contact' then update public.org_counters set last_contact_no = last_contact_no + 1 where org_id = p_org returning last_contact_no into v;
  elsif p_kind = 'ticket' then update public.org_counters set last_ticket_no = last_ticket_no + 1 where org_id = p_org returning last_ticket_no into v;
  else raise exception 'Loại mã không hợp lệ';
  end if;
  return v;
end $$;
revoke all on function app.next_no(uuid, text) from public, anon, authenticated;

alter table public.contacts
  add column code text, add column nickname text,
  add column preferred_channel text check (preferred_channel is null or preferred_channel in ('phone', 'email', 'zalo', 'meeting', 'other')),
  add column work_address text, add column province text,
  add column management_level text check (management_level is null or management_level in ('executive', 'director', 'manager', 'lead', 'staff', 'other')),
  add column source_id uuid,
  add column influence text not null default 'unknown' check (influence in ('unknown', 'low', 'medium', 'high')),
  add column influence_verified boolean not null default false, add column influence_source text,
  add column status public.contact_status not null default 'new', add column status_changed_at timestamptz not null default now(),
  add column priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  add column next_care_date date,
  add column consent_status text not null default 'unknown' check (consent_status in ('unknown', 'opted_in', 'opted_out')),
  add column consent_at timestamptz, add column consent_source text,
  add column do_not_contact boolean not null default false,
  add column avatar_file_id uuid, add column card_file_id uuid,
  add column merged_into_id uuid,
  add foreign key (org_id, source_id) references public.lead_sources(org_id, id) on delete set null (source_id),
  add foreign key (org_id, merged_into_id) references public.contacts(org_id, id) on delete set null (merged_into_id);

do $$ declare r record; begin
  for r in select id, org_id from public.contacts order by created_at, id loop
    update public.contacts set code = 'LH' || lpad(app.next_no(r.org_id, 'contact')::text, 4, '0') where id = r.id;
  end loop;
end $$;
alter table public.contacts alter column code set not null;
alter table public.contacts add constraint contacts_org_code_key unique (org_id, code);

create or replace function app.trg_contact_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.code is null or trim(new.code) = '' then new.code := 'LH' || lpad(app.next_no(new.org_id, 'contact')::text, 4, '0'); end if;
  return new;
end $$;
create trigger contacts_code before insert on public.contacts for each row execute function app.trg_contact_code();

-- Trạng thái bản ghi cũ suy từ dữ liệu thật: có cơ hội liên quan → "Đang tương tác", còn lại "Mới tạo"
update public.contacts c set status = 'interacting', status_changed_at = coalesce(c.updated_at, c.created_at)
  where exists (select 1 from public.opportunities o where o.contact_id = c.id and o.deleted_at is null);
update public.contacts set status_changed_at = coalesce(updated_at, created_at) where status = 'new';

create index if not exists contacts_org_status_idx on public.contacts(org_id, status) where deleted_at is null;
create index if not exists contacts_org_owner_idx on public.contacts(org_id, owner_id) where deleted_at is null;
create index if not exists contacts_org_created_idx on public.contacts(org_id, created_at desc) where deleted_at is null;
create index if not exists contacts_emails_idx on public.contacts using gin (emails) where deleted_at is null;
create index if not exists contacts_name_idx on public.contacts(org_id, (app.norm_name(first_name || ' ' || last_name))) where deleted_at is null;

-- ---------------------------------------------------------------------
-- 2. Nhãn, hồ sơ công ty (lịch sử), quan hệ, Buying Committee, tài liệu liên quan, dự án
-- ---------------------------------------------------------------------
create table public.contact_labels (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40), color text not null default '#0f6b3f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(), unique (org_id, id), unique (org_id, name));
create table public.contact_label_links (
  org_id uuid not null, contact_id uuid not null, label_id uuid not null, created_at timestamptz not null default now(),
  primary key (contact_id, label_id),
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete cascade,
  foreign key (org_id, label_id) references public.contact_labels(org_id, id) on delete cascade);

-- Một người nhiều quan hệ doanh nghiệp: giữ lịch sử, không nhân bản hồ sơ. contacts.account_id = công ty hiện tại chính.
create table public.contact_affiliations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contact_id uuid not null, account_id uuid not null,
  job_title text, department text, manager_contact_id uuid, started_on date, ended_on date, is_current boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), check (ended_on is null or started_on is null or ended_on >= started_on),
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete cascade,
  foreign key (org_id, account_id) references public.accounts(org_id, id) on delete cascade,
  foreign key (org_id, manager_contact_id) references public.contacts(org_id, id) on delete set null (manager_contact_id));
create unique index contact_affiliations_one_current on public.contact_affiliations(contact_id, account_id) where is_current;
create index contact_affiliations_account_idx on public.contact_affiliations(account_id);
insert into public.contact_affiliations (org_id, contact_id, account_id, job_title, department, started_on, is_current)
  select org_id, id, account_id, job_title, department, created_at::date, true from public.contacts where account_id is not null and deleted_at is null;

-- Sơ đồ quan hệ: chỉ ghi nhận quan hệ do người dùng khai báo; có cờ "đã xác minh" và nguồn — không suy diễn từ chức danh
create table public.contact_relationships (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, from_contact_id uuid not null, to_contact_id uuid not null,
  kind text not null check (kind in ('reports_to', 'referred_by', 'influences', 'works_with', 'assistant_of')),
  verified boolean not null default false, source text, note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), unique (from_contact_id, to_contact_id, kind), check (from_contact_id <> to_contact_id),
  foreign key (org_id, from_contact_id) references public.contacts(org_id, id) on delete cascade,
  foreign key (org_id, to_contact_id) references public.contacts(org_id, id) on delete cascade);
create index contact_relationships_to_idx on public.contact_relationships(to_contact_id);

create table public.opportunity_contacts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null, contact_id uuid not null,
  role text not null check (role in ('decision_maker', 'economic_buyer', 'champion', 'influencer', 'technical_buyer', 'end_user', 'procurement', 'legal', 'gatekeeper', 'unknown')),
  influence text not null default 'unknown' check (influence in ('unknown', 'low', 'medium', 'high')),
  verified boolean not null default false, verification_source text, note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), unique (opportunity_id, contact_id, role),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade,
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete cascade);
create index opportunity_contacts_contact_idx on public.opportunity_contacts(contact_id);
create table public.opportunity_contact_history (
  id bigint generated always as identity primary key, org_id uuid not null, opportunity_id uuid not null, contact_id uuid not null,
  role text not null, action text not null check (action in ('added', 'updated', 'removed')), details jsonb not null default '{}'::jsonb,
  changed_by uuid default auth.uid() references auth.users(id) on delete set null, changed_at timestamptz not null default now());
create index opportunity_contact_history_idx on public.opportunity_contact_history(contact_id, changed_at desc);

-- Vai trò trên báo giá / hợp đồng / đơn hàng — chỉ những người được gán rõ ràng, không tự gán theo công ty
create table public.document_contacts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, doc_type text not null check (doc_type in ('quote', 'contract', 'order')), doc_id uuid not null, contact_id uuid not null,
  role text not null check (role in ('quote_recipient', 'confirmer', 'signer', 'approver', 'handover_receiver', 'payment_owner')),
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), unique (doc_type, doc_id, contact_id, role),
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete cascade);
create index document_contacts_contact_idx on public.document_contacts(contact_id);
create table public.project_contacts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, project_id uuid not null, contact_id uuid not null, role text not null default 'participant' check (length(trim(role)) between 1 and 60), note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), unique (project_id, contact_id),
  foreign key (org_id, project_id) references public.projects(org_id, id) on delete cascade,
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete cascade);
create index project_contacts_contact_idx on public.project_contacts(contact_id);

-- ---------------------------------------------------------------------
-- 3. Tương tác dùng chung (account_activities) + lịch sử trạng thái + hỗ trợ khách hàng + tệp
-- ---------------------------------------------------------------------
alter table public.account_activities alter column account_id drop not null;
alter table public.account_activities
  add column opportunity_id uuid, add column direction text check (direction is null or direction in ('inbound', 'outbound')),
  add column result text check (result is null or result in ('responded', 'no_answer', 'positive', 'neutral', 'negative', 'follow_up')),
  add column follow_up_date date, add column file_id uuid,
  add foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete set null (opportunity_id),
  add constraint account_activities_target check (account_id is not null or contact_id is not null);
alter table public.account_activities drop constraint if exists account_activities_kind_check;
alter table public.account_activities add constraint account_activities_kind_check check (kind in ('call', 'email', 'meeting', 'care', 'complaint', 'other', 'message', 'appointment', 'feedback'));
create index if not exists account_activities_contact_idx on public.account_activities(contact_id, occurred_at desc) where contact_id is not null;

create table public.contact_status_history (
  id bigint generated always as identity primary key, org_id uuid not null, contact_id uuid not null,
  from_status public.contact_status, to_status public.contact_status not null, note text,
  changed_by uuid default auth.uid() references auth.users(id) on delete set null, changed_at timestamptz not null default now(),
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete cascade);
create index contact_status_history_idx on public.contact_status_history(contact_id, changed_at desc);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, code text not null,
  account_id uuid, contact_id uuid, kind text not null default 'support' check (kind in ('support', 'complaint', 'feedback')),
  subject text not null check (length(trim(subject)) between 1 and 200), description text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  assignee_id uuid, due_at timestamptz, first_response_at timestamptz, resolved_at timestamptz, resolution text,
  satisfaction smallint check (satisfaction is null or satisfaction between 1 and 5), next_care_date date,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  unique (org_id, id), unique (org_id, code), check (account_id is not null or contact_id is not null),
  foreign key (org_id, account_id) references public.accounts(org_id, id) on delete set null (account_id),
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete set null (contact_id),
  foreign key (org_id, assignee_id) references public.profiles(org_id, id) on delete set null (assignee_id));
create index support_tickets_contact_idx on public.support_tickets(contact_id) where deleted_at is null;
create index support_tickets_account_idx on public.support_tickets(account_id) where deleted_at is null;
create trigger support_tickets_touch before update on public.support_tickets for each row execute function app.touch_updated_at();
create or replace function app.trg_ticket_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin if new.code is null or trim(new.code) = '' then new.code := 'TK' || lpad(app.next_no(new.org_id, 'ticket')::text, 4, '0'); end if; return new; end $$;
create trigger support_tickets_code before insert on public.support_tickets for each row execute function app.trg_ticket_code();

-- Kho tệp dùng chung cho liên hệ / tài khoản (nội dung lưu trong CSDL, không có đường dẫn công khai; mọi tải xuống đều qua kiểm tra quyền)
create table public.crm_files (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  entity_type text not null check (entity_type in ('contact', 'account')), entity_id uuid not null,
  kind text not null default 'other' check (kind in ('avatar', 'business_card', 'profile', 'meeting_minutes', 'exchange', 'approval', 'other')),
  name text not null check (length(trim(name)) between 1 and 160), mime text not null,
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  version int not null default 1, replaces_file_id uuid references public.crm_files(id) on delete set null,
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(), created_at timestamptz not null default now(), deleted_at timestamptz,
  unique (org_id, id));
create index crm_files_entity_idx on public.crm_files(entity_type, entity_id) where deleted_at is null;
create table public.crm_file_blobs (file_id uuid primary key references public.crm_files(id) on delete cascade, content bytea not null);
alter table public.contacts add foreign key (avatar_file_id) references public.crm_files(id) on delete set null (avatar_file_id),
  add foreign key (card_file_id) references public.crm_files(id) on delete set null (card_file_id);

-- ---------------------------------------------------------------------
-- 4. Trùng lặp, gộp, chấm điểm, automation, nhập dữ liệu
-- ---------------------------------------------------------------------
create table public.contact_dup_decisions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contact_a uuid not null, contact_b uuid not null,
  decision text not null check (decision in ('not_duplicate', 'keep_both')), note text,
  decided_by uuid default auth.uid() references auth.users(id) on delete set null, decided_at timestamptz not null default now(),
  unique (org_id, id), unique (contact_a, contact_b), check (contact_a < contact_b),
  foreign key (org_id, contact_a) references public.contacts(org_id, id) on delete cascade,
  foreign key (org_id, contact_b) references public.contacts(org_id, id) on delete cascade);
create table public.contact_merges (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, kept_id uuid not null, merged_id uuid not null,
  picks jsonb not null default '{}'::jsonb, moved jsonb not null default '{}'::jsonb, removed_rows jsonb not null default '{}'::jsonb,
  kept_before jsonb not null, merged_before jsonb not null,
  merged_by uuid default auth.uid() references auth.users(id) on delete set null, merged_at timestamptz not null default now(),
  restored_at timestamptz, restored_by uuid references auth.users(id) on delete set null,
  foreign key (org_id, kept_id) references public.contacts(org_id, id) on delete cascade,
  foreign key (org_id, merged_id) references public.contacts(org_id, id) on delete cascade);

create table public.contact_score_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  weights jsonb not null default '{"frequency":25,"recency":20,"response":15,"satisfaction":10,"project":10,"opportunity":10,"completeness":10}'::jsonb,
  influence_weights jsonb not null default '{"role":60,"influence":40}'::jsonb,
  thresholds jsonb not null default '{"inf_high":70,"eng_high":60,"eng_low":30}'::jsonb,
  stale_days int not null default 30 check (stale_days between 1 and 365), lost_days int not null default 90 check (lost_days between 7 and 730),
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now());

create table public.automation_rules (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('uncared', 'appointment_reminder', 'meeting_follow_up', 'quote_response', 'incomplete_profile', 'duplicate_suspect', 'lost_interaction',
    'periodic_care_task', 'owner_changed', 'birthday', 'job_change_verify', 'complaint_strategic')),
  enabled boolean not null default false, params jsonb not null default '{}'::jsonb, recipients text not null default 'owner' check (recipients in ('owner', 'managers', 'both')),
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now(), unique (org_id, kind));
create table public.automation_runs (
  id bigint generated always as identity primary key, org_id uuid not null, rule_kind text not null, entity_type text not null, entity_id uuid,
  dedup_key text not null, status text not null default 'ok' check (status in ('ok', 'error', 'skipped')), message text, attempts int not null default 1,
  created_at timestamptz not null default now(), unique (org_id, rule_kind, dedup_key));
create table public.automation_state (org_id uuid primary key references public.organizations(id) on delete cascade, last_run_at timestamptz not null default now());

create table public.import_runs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade, kind text not null, file_name text,
  total int not null default 0, inserted int not null default 0, updated int not null default 0, skipped int not null default 0, errors int not null default 0, detail jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now());

alter table public.saved_views drop constraint if exists saved_views_scope_check;
alter table public.saved_views add constraint saved_views_scope_check check (scope in ('project', 'finance', 'account', 'contact'));

-- ---------------------------------------------------------------------
-- 5. Quyền + phạm vi dữ liệu (RLS)
-- ---------------------------------------------------------------------
insert into public.role_permissions (role, permission) values
  ('system_admin', 'crm.files'), ('system_admin', 'contacts.view_pii'), ('system_admin', 'contacts.merge'), ('system_admin', 'contacts.automation'),
  ('manager', 'crm.files'), ('manager', 'contacts.view_pii'), ('manager', 'contacts.merge'), ('manager', 'contacts.automation'),
  ('team_lead', 'crm.files')
on conflict do nothing;

create or replace function app.can_see_contact(p_contact uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_crm(false) and exists (
    select 1 from public.contacts c where c.id = p_contact and c.org_id = app.current_org_id()
      and (app.has_permission('crm.view_all') or c.owner_id = auth.uid() or (c.account_id is not null and app.can_see_account(c.account_id))))
$$;
create or replace function app.can_see_doc(p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_crm(false) and case p_type
    when 'quote' then exists (select 1 from public.quotes q join public.opportunities o on o.id = q.opportunity_id where q.id = p_id and q.org_id = app.current_org_id() and (app.has_permission('crm.view_all') or app.can_see_account(o.account_id)))
    when 'contract' then exists (select 1 from public.contracts c join public.opportunities o on o.id = c.opportunity_id where c.id = p_id and c.org_id = app.current_org_id() and (app.has_permission('crm.view_all') or app.can_see_account(o.account_id)))
    when 'order' then exists (select 1 from public.orders x join public.contracts c on c.id = x.contract_id join public.opportunities o on o.id = c.opportunity_id where x.id = p_id and x.org_id = app.current_org_id() and (app.has_permission('crm.view_all') or app.can_see_account(o.account_id)))
    else false end
$$;

drop policy contacts_sel on public.contacts;
create policy contacts_sel on public.contacts for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false)
         and ((select app.has_permission('crm.view_all')) or owner_id = auth.uid() or (account_id is not null and exists (select 1 from public.accounts a where a.id = contacts.account_id))));

drop policy account_activities_sel on public.account_activities;
create policy account_activities_sel on public.account_activities for select to authenticated
  using (org_id = app.current_org_id() and ((account_id is not null and app.can_see_account(account_id)) or (contact_id is not null and app.can_see_contact(contact_id))));

do $$ declare t text; begin
  foreach t in array array['contact_labels', 'contact_label_links', 'contact_affiliations', 'contact_relationships', 'opportunity_contacts', 'opportunity_contact_history', 'document_contacts', 'project_contacts',
    'contact_status_history', 'support_tickets', 'crm_files', 'crm_file_blobs', 'contact_dup_decisions', 'contact_merges', 'contact_score_settings', 'automation_rules', 'automation_runs', 'automation_state', 'import_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
create policy contact_labels_sel on public.contact_labels for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false));
create policy contact_label_links_sel on public.contact_label_links for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id));
create policy contact_affiliations_sel on public.contact_affiliations for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id));
create policy contact_relationships_sel on public.contact_relationships for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(from_contact_id) and app.can_see_contact(to_contact_id));
create policy opportunity_contacts_sel on public.opportunity_contacts for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id));
create policy opportunity_contact_history_sel on public.opportunity_contact_history for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id));
create policy document_contacts_sel on public.document_contacts for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id) and app.can_see_doc(doc_type, doc_id));
create policy project_contacts_sel on public.project_contacts for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id));
create policy contact_status_history_sel on public.contact_status_history for select to authenticated using (org_id = app.current_org_id() and app.can_see_contact(contact_id));
create policy support_tickets_sel on public.support_tickets for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and ((contact_id is not null and app.can_see_contact(contact_id)) or (account_id is not null and app.can_see_account(account_id))));
create policy crm_files_sel on public.crm_files for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and ((entity_type = 'contact' and app.can_see_contact(entity_id)) or (entity_type = 'account' and app.can_see_account(entity_id)))
         and (kind = 'avatar' or app.has_permission('crm.files')));
create policy crm_file_blobs_sel on public.crm_file_blobs for select to authenticated using (exists (select 1 from public.crm_files f where f.id = file_id));
create policy contact_dup_decisions_sel on public.contact_dup_decisions for select to authenticated using (org_id = app.current_org_id() and app.has_permission('contacts.merge'));
create policy contact_merges_sel on public.contact_merges for select to authenticated using (org_id = app.current_org_id() and app.has_permission('contacts.merge'));
create policy contact_score_settings_sel on public.contact_score_settings for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false));
create policy automation_rules_sel on public.automation_rules for select to authenticated using (org_id = app.current_org_id() and app.has_permission('contacts.automation'));
create policy automation_runs_sel on public.automation_runs for select to authenticated using (org_id = app.current_org_id() and app.has_permission('contacts.automation'));
create policy import_runs_sel on public.import_runs for select to authenticated using (org_id = app.current_org_id() and app.can_crm(true));

-- ---------------------------------------------------------------------
-- 6. Nhật ký + lịch sử trạng thái tự động cho contacts
-- ---------------------------------------------------------------------
create or replace function app.trg_contact_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_diff jsonb := '{}'::jsonb; k text; v_act text;
begin
  if tg_op = 'INSERT' then
    perform app.write_audit(new.org_id, 'contact.create', 'contact', new.id, jsonb_build_object('code', new.code, 'name', trim(new.first_name || ' ' || new.last_name)));
    insert into public.contact_status_history (org_id, contact_id, from_status, to_status) values (new.org_id, new.id, null, new.status);
    return new;
  end if;
  v_old := to_jsonb(old); v_new := to_jsonb(new);
  for k in select jsonb_object_keys(v_new) loop
    if k not in ('updated_at', 'status_changed_at') and v_old -> k is distinct from v_new -> k then
      v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
    end if;
  end loop;
  if new.status is distinct from old.status then
    new.status_changed_at := now();
    insert into public.contact_status_history (org_id, contact_id, from_status, to_status) values (new.org_id, new.id, old.status, new.status);
  end if;
  if v_diff = '{}'::jsonb then return new; end if;
  v_act := case when v_diff ? 'merged_into_id' and new.merged_into_id is not null then 'contact.merge'
                when v_diff ? 'deleted_at' then (case when new.deleted_at is null then 'contact.restore' else 'contact.archive' end)
                when v_diff ? 'owner_id' then 'contact.owner_change' when v_diff ? 'account_id' then 'contact.company_change'
                when v_diff ? 'job_title' then 'contact.title_change' when v_diff ? 'status' then 'contact.status_change' else 'contact.update' end;
  perform app.write_audit(new.org_id, v_act, 'contact', new.id, jsonb_build_object('changes', v_diff));
  return new;
end $$;
create trigger contacts_audit_ins after insert on public.contacts for each row execute function app.trg_contact_audit();
create trigger contacts_audit_upd before update on public.contacts for each row execute function app.trg_contact_audit();

revoke all on function app.can_see_contact(uuid), app.can_see_doc(text, uuid), app.trg_contact_audit(), app.trg_contact_code(), app.trg_ticket_code() from public, anon;
grant execute on function app.can_see_contact(uuid), app.can_see_doc(text, uuid) to authenticated, service_role;
revoke execute on function app.trg_contact_audit(), app.trg_contact_code(), app.trg_ticket_code() from authenticated;
