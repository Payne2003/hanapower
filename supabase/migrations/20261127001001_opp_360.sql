-- =====================================================================
-- 1001 · Cơ hội → Sales Pipeline 360 (schema)
--   Chỉ THÊM cột / bảng (tương thích ngược). Giữ nguyên enum giai đoạn gốc `opportunity_stage` (các báo cáo / hàm cũ vẫn chạy):
--   pipeline_stages.base_stage ánh xạ mỗi giai đoạn cấu hình được về giá trị gốc; trigger giữ hai bên đồng bộ.
--   Rollback: docs/co-hoi-360.md.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Mã cơ hội + bộ đếm
-- ---------------------------------------------------------------------
alter table public.org_counters add column if not exists last_opportunity_no int not null default 0;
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
  elsif p_kind = 'opportunity' then update public.org_counters set last_opportunity_no = last_opportunity_no + 1 where org_id = p_org returning last_opportunity_no into v;
  else raise exception 'Loại mã không hợp lệ';
  end if;
  return v;
end $$;
revoke all on function app.next_no(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Quyền mới
-- ---------------------------------------------------------------------
insert into public.role_permissions (role, permission) values
  ('system_admin', 'opportunities.close'), ('manager', 'opportunities.close'), ('team_lead', 'opportunities.close'),
  ('system_admin', 'opportunities.reopen'), ('manager', 'opportunities.reopen'),
  ('system_admin', 'opportunities.view_cost'), ('manager', 'opportunities.view_cost'), ('accountant', 'opportunities.view_cost'),
  ('system_admin', 'opportunities.view_commission'), ('manager', 'opportunities.view_commission'),
  ('system_admin', 'opportunities.discount'), ('manager', 'opportunities.discount'), ('team_lead', 'opportunities.discount'),
  ('system_admin', 'opportunities.approve'), ('manager', 'opportunities.approve'),
  ('system_admin', 'opportunities.forecast_view'), ('manager', 'opportunities.forecast_view'), ('team_lead', 'opportunities.forecast_view'), ('accountant', 'opportunities.forecast_view'),
  ('system_admin', 'opportunities.forecast_adjust'), ('manager', 'opportunities.forecast_adjust'),
  ('system_admin', 'opportunities.pipeline_config'), ('manager', 'opportunities.pipeline_config'),
  ('system_admin', 'opportunities.automation'), ('manager', 'opportunities.automation'),
  ('system_admin', 'opportunities.targets'), ('manager', 'opportunities.targets')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 3. Pipeline + giai đoạn cấu hình được
-- ---------------------------------------------------------------------
create table public.sales_pipelines (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  kind text not null default 'general' check (kind in ('general', 'video', 'media', 'ads', 'tech', 'software', 'consulting', 'enterprise', 'renewal', 'upsell')),
  description text, is_default boolean not null default false, is_active boolean not null default true, position int not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), unique (org_id, name));
create unique index sales_pipelines_one_default on public.sales_pipelines(org_id) where is_default;
create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, pipeline_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 60), color text not null default '#8a8f98' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position int not null default 0, kind text not null default 'open' check (kind in ('open', 'won', 'lost', 'hold')),
  base_stage public.opportunity_stage not null, default_probability numeric(5,2) not null default 20 check (default_probability between 0 and 100),
  expected_days int check (expected_days is null or expected_days between 1 and 365),
  forecast_category public.opportunity_forecast not null default 'pipeline',
  required_fields text[] not null default '{}',        -- khóa trong: contact_id, expected_close_date, next_step, needs, budget_verified, need_verified, decision_maker, has_products, has_quote, quote_accepted
  checklist jsonb not null default '[]'::jsonb,         -- [{key,label,required}]
  entry_perm text,                                      -- quyền cần có để chuyển VÀO giai đoạn này (NULL = crm.manage)
  allowed_from uuid[],                                  -- NULL = từ mọi giai đoạn
  requires_approval boolean not null default false,     -- chặn chuyển vào khi còn phê duyệt chưa hoàn tất
  expects_quote boolean not null default false,         -- giai đoạn này đáng lẽ đã có báo giá (dùng cho điểm sức khỏe)
  playbook jsonb not null default '{}'::jsonb,          -- goal, questions[], documents[], owner_role, completion, exit_criteria, note_template, email_template, objections[], next_action
  automation text,                                      -- ghi chú liên kết quy tắc tự động (chỉ mô tả; quy tắc thật ở automation_rules)
  is_active boolean not null default true, updated_at timestamptz not null default now(),
  unique (org_id, id), unique (pipeline_id, name),
  foreign key (org_id, pipeline_id) references public.sales_pipelines(org_id, id) on delete cascade);
create index pipeline_stages_pipe_idx on public.pipeline_stages(pipeline_id, position);

-- tạo pipeline mặc định (13 giai đoạn) cho một doanh nghiệp — idempotent
create or replace function app.ensure_pipeline(p_org uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; s record;
begin
  select id into v_id from public.sales_pipelines where org_id = p_org and is_default;
  if v_id is not null then return v_id; end if;
  insert into public.sales_pipelines (org_id, name, kind, description, is_default, position) values (p_org, 'Bán hàng chung', 'general', 'Quy trình bán hàng mặc định (13 giai đoạn)', true, 0) returning id into v_id;
  for s in select * from (values
    (1,  'Cơ hội mới',            '#8a8f98', 'open', 'needs_analysis', 10, 3,  'pipeline', false, '{}'::text[]),
    (2,  'Xác định đủ điều kiện', '#2f8fb8', 'open', 'needs_analysis', 20, 5,  'pipeline', false, array['contact_id']),
    (3,  'Phân tích nhu cầu',     '#4a90c4', 'open', 'needs_analysis', 30, 7,  'pipeline', false, array['contact_id']),
    (4,  'Khảo sát yêu cầu',      '#4f5bd5', 'open', 'needs_analysis', 40, 7,  'pipeline', false, array['contact_id', 'needs']),
    (5,  'Trình bày giải pháp',   '#7a5ac8', 'open', 'presentation',   50, 7,  'pipeline', false, array['contact_id', 'needs', 'expected_close_date']),
    (6,  'Chuẩn bị báo giá',      '#9b6fd0', 'open', 'presentation',   55, 5,  'best_case', false, array['has_products', 'expected_close_date']),
    (7,  'Đã gửi báo giá',        '#c08a2a', 'open', 'presentation',   60, 10, 'best_case', true,  array['has_quote', 'expected_close_date']),
    (8,  'Thương lượng',          '#e0a22a', 'open', 'negotiation',    70, 14, 'best_case', true,  array['has_quote', 'expected_close_date', 'next_step']),
    (9,  'Chờ phê duyệt',         '#d9822b', 'open', 'negotiation',    80, 5,  'commit',    true,  array['has_quote', 'expected_close_date']),
    (10, 'Chờ ký hợp đồng',       '#0f9d6b', 'open', 'negotiation',    90, 10, 'commit',    true,  array['has_quote', 'quote_accepted', 'expected_close_date']),
    (11, 'Đã thắng',              '#0f6b3f', 'won',  'won',           100, null, 'closed',  true,  array['quote_accepted']),
    (12, 'Đã thua',               '#9b3a3a', 'lost', 'lost',            0, null, 'omitted', false, '{}'::text[]),
    (13, 'Tạm hoãn',              '#c9ccd1', 'hold', 'on_hold',        10, null, 'omitted', false, '{}'::text[])) v(pos, name, color, kind, base, prob, days, fc, eq, req) loop
    insert into public.pipeline_stages (org_id, pipeline_id, name, color, position, kind, base_stage, default_probability, expected_days, forecast_category, expects_quote, required_fields,
      entry_perm, requires_approval)
    values (p_org, v_id, s.name, s.color, s.pos, s.kind, s.base::public.opportunity_stage, s.prob, s.days, s.fc::public.opportunity_forecast, s.eq, s.req,
      case when s.kind in ('won', 'lost') then 'opportunities.close' end, s.pos in (7, 10, 11));
  end loop;
  return v_id;
end $$;
revoke all on function app.ensure_pipeline(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Cột mới của opportunities / opportunity_products / quote_items / quotes / price_book_products
-- ---------------------------------------------------------------------
alter table public.opportunities
  add column code text, add column pipeline_id uuid, add column stage_id uuid, add column stage_changed_at timestamptz not null default now(),
  add column opp_type text not null default 'new_business' check (opp_type in ('new_business', 'renewal', 'upsell', 'cross_sell', 'other')),
  add column source_id uuid, add column priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  add column next_step text, add column next_step_date date, add column closed_on date,
  add column goal text, add column problem text, add column scope text, add column duration_note text, add column commercial_terms text, add column payment_terms text, add column manager_note text,
  add column budget_amount numeric(18,2) check (budget_amount is null or budget_amount >= 0), add column budget_verified boolean not null default false, add column need_verified boolean not null default false,
  add column win_reason text, add column win_note text, add column agreed_value numeric(18,2) check (agreed_value is null or agreed_value >= 0),
  add column lost_reason_code text check (lost_reason_code is null or lost_reason_code in ('price', 'budget', 'competitor', 'requirements', 'timing', 'no_decision_maker', 'cancelled', 'no_contact', 'consulting_quality', 'other')),
  add column lost_note text, add column lost_competitor text, add column reopened_count int not null default 0, add column version int not null default 1,
  add column won_quote_id uuid,
  add foreign key (org_id, pipeline_id) references public.sales_pipelines(org_id, id) on delete restrict,
  add foreign key (org_id, stage_id) references public.pipeline_stages(org_id, id) on delete restrict,
  add foreign key (org_id, source_id) references public.lead_sources(org_id, id) on delete set null (source_id),
  add foreign key (org_id, won_quote_id) references public.quotes(org_id, id) on delete set null (won_quote_id);

alter table public.opportunity_products
  add column discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  add column unit_cost numeric(16,2) not null default 0 check (unit_cost >= 0), add column note text,
  add column is_optional boolean not null default false, add column recurring boolean not null default false, add column position int not null default 0;
alter table public.quote_items add column discount_percent numeric(5,2) not null default 0;
alter table public.quotes add column terms_snapshot jsonb, add column sent_at timestamptz, add column customer_response text, add column customer_response_at timestamptz;
alter table public.price_book_products add column min_unit_price numeric(16,2) check (min_unit_price is null or min_unit_price >= 0);

-- Quy tắc tính dòng MỘT nơi (mở rộng app.line_amounts có chiết khấu): tạm tính = round(giá × SL); chiết khấu = round(tạm tính × %ck);
-- phí = round((tạm tính − ck) × %phí); thuế = round((tạm tính − ck + phí) × %thuế); tổng = tạm tính − ck + phí + thuế. Chiết khấu 0 → trùng quy tắc cũ.
create or replace function app.line_calc(p_price numeric, p_qty numeric, p_disc numeric, p_fee numeric, p_tax numeric,
  out gross numeric, out discount numeric, out net numeric, out fee_amount numeric, out tax_amount numeric, out total numeric) returns record
language sql immutable as $$
  select g, d, g - d, f, t, g - d + f + t from (
    select g, d, f, round((g - d + f) * coalesce(p_tax, 0) / 100, 2) t from (
      select g, d, round((g - d) * coalesce(p_fee, 0) / 100, 2) f from (
        select g, round(g * coalesce(p_disc, 0) / 100, 2) d from (select round(coalesce(p_price, 0) * coalesce(p_qty, 0), 2) g) s0) s1) s2) s3
$$;
create or replace function app.opp_line_total() returns trigger language plpgsql as $$
begin
  new.total := (app.line_calc(new.unit_price, new.quantity, new.discount_percent, new.fee_percent, new.tax_percent)).total;
  return new;
end $$;
update public.opportunity_products set unit_price = unit_price;
-- Tổng giá trị cơ hội = tổng dòng KHÔNG tùy chọn (dòng tùy chọn chỉ để chào thêm)
create or replace function app.opp_sync_revenue() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_opp uuid := coalesce(new.opportunity_id, old.opportunity_id);
begin
  update public.opportunities o set expected_revenue = (select coalesce(sum(total), 0) from public.opportunity_products where opportunity_id = v_opp and not is_optional)
  where o.id = v_opp and exists (select 1 from public.opportunity_products where opportunity_id = v_opp);
  return null;
end $$;

-- ---------------------------------------------------------------------
-- 5. Lịch sử: giai đoạn, thay đổi giá trị / xác suất / ngày chốt, nhóm làm việc, đối thủ, checklist, phê duyệt, chi phí
-- ---------------------------------------------------------------------
create table public.opportunity_stage_history (
  id bigint generated always as identity primary key, org_id uuid not null, opportunity_id uuid not null,
  from_stage_id uuid, to_stage_id uuid, from_base public.opportunity_stage, to_base public.opportunity_stage,
  from_probability numeric(5,2), to_probability numeric(5,2), days_in_prev int, note text,
  changed_by uuid default auth.uid() references auth.users(id) on delete set null, changed_at timestamptz not null default now(),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade);
create index opp_stage_history_idx on public.opportunity_stage_history(opportunity_id, changed_at desc);
create table public.opportunity_changes (
  id bigint generated always as identity primary key, org_id uuid not null, opportunity_id uuid not null,
  field text not null check (field in ('expected_revenue', 'win_probability', 'expected_close_date', 'forecast', 'owner_id')),
  old_value text, new_value text, changed_by uuid default auth.uid() references auth.users(id) on delete set null, changed_at timestamptz not null default now(),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade);
create index opp_changes_idx on public.opportunity_changes(opportunity_id, field, changed_at desc);

create table public.opportunity_members (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null, user_id uuid not null,
  role text not null check (role in ('sales', 'account_manager', 'sales_manager', 'technical', 'finance', 'legal', 'project_manager', 'support')),
  responsibility text, created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), unique (opportunity_id, user_id, role),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade,
  foreign key (org_id, user_id) references public.profiles(org_id, id) on delete cascade);
create index opp_members_user_idx on public.opportunity_members(user_id);

create table public.opportunity_competitors (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null, name text not null check (length(trim(name)) between 1 and 120),
  account_id uuid, product text, verified_price numeric(16,2) check (verified_price is null or verified_price >= 0), strengths text, weaknesses text, our_advantage text,
  risk_level text not null default 'medium' check (risk_level in ('low', 'medium', 'high')), customer_feedback text, source text not null check (length(trim(source)) > 0), strategy text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), unique (opportunity_id, name),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade,
  foreign key (org_id, account_id) references public.accounts(org_id, id) on delete set null (account_id));

create table public.opportunity_checklist_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null, stage_id uuid not null, key text not null, label text not null, required boolean not null default false,
  done boolean not null default false, done_by uuid references auth.users(id) on delete set null, done_at timestamptz, note text,
  unique (org_id, id), unique (opportunity_id, stage_id, key),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade,
  foreign key (org_id, stage_id) references public.pipeline_stages(org_id, id) on delete cascade);

create table public.opportunity_approvals (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null,
  kind text not null check (kind in ('discount', 'price', 'below_min', 'low_margin', 'payment_terms', 'budget', 'contract', 'terms_change')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  level int not null default 1 check (level between 1 and 3), levels_required int not null default 1 check (levels_required between 1 and 3),
  payload jsonb not null default '{}'::jsonb, fingerprint text, reason text,
  requested_by uuid default auth.uid() references auth.users(id) on delete set null, requested_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz, comment text,
  unique (org_id, id), foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade);
create index opp_approvals_idx on public.opportunity_approvals(opportunity_id, status);

create table public.opportunity_costs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null,
  category text not null check (category in ('labor', 'production', 'outsource', 'freelancer', 'ads', 'equipment', 'contingency', 'other')),
  basis text not null default 'estimate' check (basis in ('estimate', 'actual')), amount numeric(16,2) not null check (amount >= 0), note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade);
create index opp_costs_idx on public.opportunity_costs(opportunity_id);

-- ---------------------------------------------------------------------
-- 6. Cấu hình, dự báo, chỉ tiêu, hoa hồng
-- ---------------------------------------------------------------------
create table public.opportunity_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  health_weights jsonb not null default '{"activity":20,"stage_age":10,"close_date":10,"next_step":8,"decision_maker":10,"budget":8,"need":5,"checklist":8,"quote":6,"response":5,"slip":4,"competitor":2,"approval":2,"finance":2}'::jsonb,
  health_thresholds jsonb not null default '{"healthy":80,"progressing":60,"watch":40,"risk":20}'::jsonb,
  stale_days int not null default 14 check (stale_days between 1 and 180), near_close_days int not null default 7 check (near_close_days between 1 and 60),
  discount_levels jsonb not null default '[{"above":10,"level":1},{"above":25,"level":2}]'::jsonb, min_margin_pct numeric(5,2) not null default 15 check (min_margin_pct between 0 and 100),
  big_deal_value numeric(18,2) not null default 500000000 check (big_deal_value >= 0), win_probability_in_forecast boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now());

create table public.forecast_snapshots (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, taken_on date not null, label text, kind text not null default 'manual' check (kind in ('manual', 'auto')),
  totals jsonb not null default '{}'::jsonb, taken_by uuid default auth.uid() references auth.users(id) on delete set null, taken_at timestamptz not null default now(),
  unique (org_id, id));
create unique index forecast_snapshots_day_auto on public.forecast_snapshots(org_id, taken_on) where kind = 'auto';
create table public.forecast_snapshot_lines (
  snapshot_id uuid not null references public.forecast_snapshots(id) on delete cascade, opportunity_id uuid not null, org_id uuid not null,
  value numeric(18,2) not null, probability numeric(5,2) not null, category public.opportunity_forecast not null, expected_close_date date, owner_id uuid, stage_name text, account_id uuid,
  primary key (snapshot_id, opportunity_id));
create table public.forecast_adjustments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, scope_type text not null check (scope_type in ('org', 'user', 'department')), scope_id uuid,
  period_start date not null, period_type text not null check (period_type in ('month', 'quarter', 'year')), amount numeric(18,2) not null,
  category public.opportunity_forecast not null default 'commit', reason text not null check (length(trim(reason)) >= 5),
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), unique (org_id, id));
create table public.sales_targets (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, scope_type text not null check (scope_type in ('org', 'user', 'department')), scope_id uuid,
  period_type text not null check (period_type in ('month', 'quarter', 'year')), period_start date not null, amount numeric(18,2) not null check (amount >= 0), note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id));
create unique index sales_targets_unique on public.sales_targets(org_id, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid), period_type, period_start);

create table public.commission_rules (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, name text not null check (length(trim(name)) between 1 and 80),
  kind text not null check (kind in ('rate', 'tiered', 'product', 'profit')), params jsonb not null default '{}'::jsonb,   -- rate:{pct} · tiered:[{from,pct}] · product:{category_id,pct} · profit:{pct}
  pay_condition text not null default 'contract_active' check (pay_condition in ('won', 'contract_active', 'payment_received')), is_active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), unique (org_id, id), unique (org_id, name));
create table public.commission_records (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null, user_id uuid not null, rule_id uuid, split_pct numeric(5,2) not null default 100 check (split_pct between 0 and 100),
  basis_value numeric(18,2) not null default 0, expected_amount numeric(18,2) not null default 0, eligible_amount numeric(18,2) not null default 0, paid_amount numeric(18,2) not null default 0,
  status text not null default 'expected' check (status in ('expected', 'eligible', 'approved', 'paid', 'cancelled')), note text,
  approved_by uuid references auth.users(id) on delete set null, approved_at timestamptz, paid_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (org_id, id),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade, foreign key (org_id, user_id) references public.profiles(org_id, id) on delete cascade);
create unique index commission_records_unique on public.commission_records(opportunity_id, user_id, coalesce(rule_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- tệp: mở rộng kho tệp dùng chung sang cơ hội
alter table public.crm_files drop constraint crm_files_entity_type_check, drop constraint crm_files_kind_check;
alter table public.crm_files add constraint crm_files_entity_type_check check (entity_type in ('contact', 'account', 'opportunity')),
  add constraint crm_files_kind_check check (kind in ('avatar', 'business_card', 'profile', 'meeting_minutes', 'exchange', 'approval', 'other', 'brief', 'requirement', 'script', 'proposal', 'quote', 'production_plan', 'tech_doc', 'contract', 'evidence'));
alter table public.automation_rules drop constraint automation_rules_kind_check;
alter table public.automation_rules add constraint automation_rules_kind_check check (kind in ('uncared', 'appointment_reminder', 'meeting_follow_up', 'quote_response', 'incomplete_profile', 'duplicate_suspect', 'lost_interaction',
  'periodic_care_task', 'owner_changed', 'birthday', 'job_change_verify', 'complaint_strategic',
  'opp_stale', 'opp_overdue', 'opp_near_close', 'opp_high_risk', 'opp_no_decision_maker', 'opp_no_budget', 'opp_quote_expiring', 'opp_big_deal', 'opp_won_handover', 'opp_lost_review', 'opp_renewal', 'opp_snapshot', 'opp_checklist', 'opp_auto_assign'));
alter table public.saved_views drop constraint saved_views_scope_check;
alter table public.saved_views add constraint saved_views_scope_check check (scope in ('project', 'finance', 'account', 'contact', 'opportunity'));
