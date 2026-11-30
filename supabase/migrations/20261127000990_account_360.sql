-- =====================================================================
-- 0990 · Tài khoản khách hàng → Customer 360
--   · Mở rộng accounts (mã tự động, phân khúc, vòng đời, ưu tiên, …) — chỉ THÊM cột, không xóa / đổi dữ liệu cũ.
--   · Vòng đời + lịch sử, hoạt động tương tác, người liên hệ chính, cấu hình điểm, cấu hình người dùng.
--   · Quyền mới (xem toàn bộ / chỉ khách của tôi, giao người phụ trách, xuất, lưu trữ, nhật ký, cấu hình).
--   · RPC: danh sách phân trang phía máy chủ + KPI + chi tiết + dòng thời gian + thao tác hàng loạt.
-- Rollback: xem docs/khach-hang-360.md (mọi cột / bảng mới độc lập, có thể gỡ bằng một khối DROP).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Kiểu và cột mới
-- ---------------------------------------------------------------------
create type public.account_stage as enum
  ('prospect', 'approached', 'consulting', 'quoted', 'negotiating', 'signed', 'implementing', 'caring', 'renewed', 'churned');

alter table public.org_counters add column if not exists last_account_no int not null default 0;

create or replace function app.next_no(p_org uuid, p_kind text) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  insert into public.org_counters (org_id) values (p_org) on conflict do nothing;
  if p_kind = 'project' then
    update public.org_counters set last_project_no = last_project_no + 1 where org_id = p_org returning last_project_no into v;
  elsif p_kind = 'quote' then
    update public.org_counters set last_quote_no = last_quote_no + 1 where org_id = p_org returning last_quote_no into v;
  elsif p_kind = 'contract' then
    update public.org_counters set last_contract_no = last_contract_no + 1 where org_id = p_org returning last_contract_no into v;
  elsif p_kind = 'order' then
    update public.org_counters set last_order_no = last_order_no + 1 where org_id = p_org returning last_order_no into v;
  elsif p_kind = 'account' then
    update public.org_counters set last_account_no = last_account_no + 1 where org_id = p_org returning last_account_no into v;
  else
    raise exception 'Loại mã không hợp lệ';
  end if;
  return v;
end $$;

alter table public.accounts
  add column code text,
  add column short_name text,
  add column segment text check (segment is null or segment in ('enterprise', 'sme', 'startup', 'individual', 'government', 'other')),
  add column priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  add column stage public.account_stage not null default 'prospect',
  add column stage_changed_at timestamptz not null default now(),
  add column representative text,
  add column source_id uuid,
  add column province text,
  add column credit_limit numeric(18,2) check (credit_limit is null or credit_limit >= 0),
  add column next_care_date date,
  add foreign key (org_id, source_id) references public.lead_sources(org_id, id) on delete set null (source_id);

-- Mã khách hàng cho bản ghi cũ, theo thứ tự tạo (KH0001…)
do $$
declare r record;
begin
  for r in select id, org_id from public.accounts order by created_at, id loop
    update public.accounts set code = 'KH' || lpad(app.next_no(r.org_id, 'account')::text, 4, '0') where id = r.id;
  end loop;
end $$;
alter table public.accounts alter column code set not null;
alter table public.accounts add constraint accounts_org_code_key unique (org_id, code);

create or replace function app.trg_account_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.code is null or trim(new.code) = '' then new.code := 'KH' || lpad(app.next_no(new.org_id, 'account')::text, 4, '0'); end if;
  return new;
end $$;
create trigger accounts_code before insert on public.accounts for each row execute function app.trg_account_code();

-- Giai đoạn vòng đời của bản ghi cũ suy ra từ dữ liệu thật (không bịa): ngừng hoạt động → churned; còn lại theo quan hệ cao nhất đang có
update public.accounts a set stage = case
    when not a.is_active then 'churned'::public.account_stage
    when exists (select 1 from public.projects p where p.customer_id = a.id and p.deleted_at is null and p.stage in ('planning', 'in_progress', 'acceptance')) then 'implementing'
    when exists (select 1 from public.contracts c join public.opportunities o on o.id = c.opportunity_id where o.account_id = a.id and c.deleted_at is null and c.status in ('active', 'expired')) then 'signed'
    when exists (select 1 from public.opportunities o where o.account_id = a.id and o.deleted_at is null and o.stage = 'negotiation') then 'negotiating'
    when exists (select 1 from public.quotes q join public.opportunities o on o.id = q.opportunity_id where o.account_id = a.id and q.deleted_at is null and q.status in ('sent', 'accepted', 'approved')) then 'quoted'
    when exists (select 1 from public.opportunities o where o.account_id = a.id and o.deleted_at is null) then 'consulting'
    else 'prospect'::public.account_stage end,
  stage_changed_at = coalesce(a.updated_at, a.created_at)
where a.type = 'customer';
update public.accounts set stage_changed_at = coalesce(updated_at, created_at) where type <> 'customer';

-- Người liên hệ chính / người ra quyết định
alter table public.contacts add column is_primary boolean not null default false, add column is_decision_maker boolean not null default false, add column department text;
update public.contacts c set is_primary = true
  where c.account_id is not null and c.deleted_at is null
    and c.id = (select c2.id from public.contacts c2 where c2.account_id = c.account_id and c2.deleted_at is null order by c2.created_at, c2.id limit 1);
create unique index contacts_one_primary on public.contacts(account_id) where is_primary and deleted_at is null;

-- Chỉ mục cho truy vấn thực tế
create index if not exists accounts_org_stage_idx on public.accounts(org_id, stage) where deleted_at is null;
create index if not exists accounts_org_owner_idx on public.accounts(org_id, owner_id) where deleted_at is null;
create index if not exists accounts_org_created_idx on public.accounts(org_id, created_at desc) where deleted_at is null;
create index if not exists accounts_tax_idx on public.accounts(org_id, lower(tax_code)) where tax_code is not null and deleted_at is null;
create index if not exists contacts_account_idx on public.contacts(account_id) where deleted_at is null;
create index if not exists opportunities_account_idx on public.opportunities(account_id) where deleted_at is null;
create index if not exists projects_customer_idx on public.projects(customer_id) where deleted_at is null;
create index if not exists tasks_related_idx on public.tasks(related_type, related_id) where deleted_at is null;
create index if not exists project_milestones_project_idx on public.project_milestones(project_id);
create index if not exists incomes_project_idx on public.incomes(project_id);

-- ---------------------------------------------------------------------
-- 2. Lịch sử vòng đời, hoạt động tương tác, cấu hình điểm, cấu hình người dùng, góc nhìn dùng chung
-- ---------------------------------------------------------------------
create table public.account_stage_history (
  id bigint generated always as identity primary key,
  org_id uuid not null, account_id uuid not null,
  from_stage public.account_stage, to_stage public.account_stage not null,
  changed_by uuid default auth.uid() references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(), note text,
  foreign key (org_id, account_id) references public.accounts(org_id, id) on delete cascade
);
create index account_stage_history_idx on public.account_stage_history(account_id, changed_at desc);

create table public.account_activities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, account_id uuid not null, contact_id uuid,
  kind text not null check (kind in ('call', 'email', 'meeting', 'care', 'complaint', 'other')),
  summary text not null check (length(trim(summary)) between 1 and 2000),
  occurred_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (org_id, account_id) references public.accounts(org_id, id) on delete cascade,
  foreign key (org_id, contact_id) references public.contacts(org_id, id) on delete set null (contact_id)
);
create index account_activities_idx on public.account_activities(account_id, occurred_at desc);

create table public.account_score_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  weights jsonb not null default '{"revenue":20,"frequency":10,"payment":20,"debt":15,"interaction":15,"contract":10,"renewal":10}'::jsonb,
  thresholds jsonb not null default '{"vip":85,"strategic":75,"high_potential":65,"normal":45,"needs_care":30}'::jsonb,
  revenue_target numeric(18,2) not null default 500000000 check (revenue_target > 0),
  contract_target numeric(18,2) not null default 1000000000 check (contract_target > 0),
  stale_days int not null default 30 check (stale_days between 1 and 365),
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now()
);

create table public.user_prefs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_.-]{1,40}$'),
  value jsonb not null check (pg_column_size(value) <= 4000),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Góc nhìn lưu cho Tài khoản (cá nhân hoặc dùng chung)
alter table public.saved_views drop constraint if exists saved_views_scope_check;
alter table public.saved_views add constraint saved_views_scope_check check (scope in ('project', 'finance', 'account'));
alter table public.saved_views add column shared boolean not null default false;
drop policy if exists saved_views_select on public.saved_views;
create policy saved_views_select on public.saved_views for select to authenticated
  using (user_id = auth.uid() or (shared and org_id = app.current_org_id()));

do $$ declare t text; begin
  foreach t in array array['account_stage_history', 'account_activities', 'account_score_settings', 'user_prefs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Quyền mới + phạm vi dữ liệu
-- ---------------------------------------------------------------------
insert into public.role_permissions (role, permission) values
  ('system_admin', 'crm.view_all'), ('system_admin', 'crm.assign'), ('system_admin', 'crm.export'), ('system_admin', 'crm.archive'), ('system_admin', 'crm.audit'), ('system_admin', 'crm.settings'),
  ('manager', 'crm.view_all'), ('manager', 'crm.assign'), ('manager', 'crm.export'), ('manager', 'crm.archive'), ('manager', 'crm.audit'), ('manager', 'crm.settings'),
  ('team_lead', 'crm.view_all'), ('team_lead', 'crm.assign'), ('team_lead', 'crm.export'),
  ('accountant', 'crm.view_all'), ('accountant', 'crm.export')
on conflict do nothing;

-- Người có crm.view nhưng KHÔNG có crm.view_all chỉ thấy khách hàng mình phụ trách (và dữ liệu con của khách đó).
create or replace function app.can_see_account(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_crm(false) and exists (
    select 1 from public.accounts a where a.id = p_account and a.org_id = app.current_org_id()
      and (app.has_permission('crm.view_all') or a.owner_id = auth.uid()))
$$;

drop policy accounts_sel on public.accounts;
create policy accounts_sel on public.accounts for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false) and ((select app.has_permission('crm.view_all')) or owner_id = auth.uid()));
drop policy contacts_sel on public.contacts;
create policy contacts_sel on public.contacts for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false)
         and (account_id is null or (select app.has_permission('crm.view_all')) or exists (select 1 from public.accounts a where a.id = contacts.account_id)));
drop policy opportunities_sel on public.opportunities;
create policy opportunities_sel on public.opportunities for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false)
         and ((select app.has_permission('crm.view_all')) or exists (select 1 from public.accounts a where a.id = opportunities.account_id)));
drop policy quotes_sel on public.quotes;
create policy quotes_sel on public.quotes for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false)
         and ((select app.has_permission('crm.view_all')) or exists (select 1 from public.opportunities o where o.id = quotes.opportunity_id)));
drop policy contracts_sel on public.contracts;
create policy contracts_sel on public.contracts for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false)
         and ((select app.has_permission('crm.view_all')) or exists (select 1 from public.opportunities o where o.id = contracts.opportunity_id)));

create policy account_activities_sel on public.account_activities for select to authenticated
  using (org_id = app.current_org_id() and app.can_see_account(account_id));
create policy account_stage_history_sel on public.account_stage_history for select to authenticated
  using (org_id = app.current_org_id() and app.can_see_account(account_id));
create policy account_score_settings_sel on public.account_score_settings for select to authenticated
  using (org_id = app.current_org_id() and app.can_crm(false));
create policy user_prefs_sel on public.user_prefs for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 4. Nhật ký + lịch sử vòng đời tự động (mọi đường ghi: biểu mẫu, nhập Excel, RPC)
-- ---------------------------------------------------------------------
create or replace function app.trg_account_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_diff jsonb := '{}'::jsonb; k text; v_act text;
begin
  if tg_op = 'INSERT' then
    perform app.write_audit(new.org_id, 'account.create', 'account', new.id, jsonb_build_object('code', new.code, 'name', new.name));
    insert into public.account_stage_history (org_id, account_id, from_stage, to_stage) values (new.org_id, new.id, null, new.stage);
    return new;
  end if;
  v_old := to_jsonb(old); v_new := to_jsonb(new);
  for k in select jsonb_object_keys(v_new) loop
    if k not in ('updated_at', 'stage_changed_at') and v_old -> k is distinct from v_new -> k then
      v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
    end if;
  end loop;
  if new.stage is distinct from old.stage then
    new.stage_changed_at := now();
    insert into public.account_stage_history (org_id, account_id, from_stage, to_stage) values (new.org_id, new.id, old.stage, new.stage);
  end if;
  if v_diff = '{}'::jsonb then return new; end if;
  v_act := case when v_diff ? 'deleted_at' then (case when new.deleted_at is null then 'account.restore' else 'account.archive' end)
                when v_diff ? 'owner_id' then 'account.owner_change' when v_diff ? 'stage' then 'account.stage_change' else 'account.update' end;
  perform app.write_audit(new.org_id, v_act, 'account', new.id, jsonb_build_object('changes', v_diff));
  return new;
end $$;
create trigger accounts_audit_ins after insert on public.accounts for each row execute function app.trg_account_audit();
create trigger accounts_audit_upd before update on public.accounts for each row execute function app.trg_account_audit();
