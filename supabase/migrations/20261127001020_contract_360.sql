-- =====================================================================
-- 1020 · Contract 360 / CLM (schema + quy tắc)
--   • thông tin pháp lý các bên, điều khoản, dòng hợp đồng (kế thừa từ báo giá), lịch thanh toán của hợp đồng
--   • phụ lục (giá trị hiện hành = gốc + phụ lục CÓ HIỆU LỰC, mỗi phụ lục tính một lần), chữ ký có bằng chứng (không giả lập chữ ký số),
--     phê duyệt nhiều bước theo nội dung, nghĩa vụ (đồng bộ Công việc), nghiệm thu (một nơi ghi nhận — dùng chung với Đơn hàng)
--   • các trục trạng thái tách biệt: pháp lý (legal_stage) · phê duyệt · triển khai · nghiệm thu · thanh toán (suy từ dữ liệu thật)
-- Chỉ THÊM (tương thích ngược). Rollback: docs/ban-hang-360.md
-- =====================================================================

insert into public.role_permissions (role, permission) values
  ('system_admin', 'contracts.approve_finance'), ('manager', 'contracts.approve_finance'), ('accountant', 'contracts.approve_finance'),
  ('system_admin', 'contracts.approve_exec'),
  ('system_admin', 'contracts.view'), ('manager', 'contracts.view'), ('team_lead', 'contracts.view'), ('accountant', 'contracts.view')
on conflict do nothing;

-- cấu hình chuỗi phê duyệt hợp đồng + trọng số rủi ro (cùng bảng cấu hình bán hàng)
alter table public.sales_settings
  add column contract_approval jsonb not null default '[
    {"level":1,"step":"business","perm":"contracts.approve","label":"Kinh doanh","always":true},
    {"level":2,"step":"production","perm":"orders.manage","label":"Quản lý sản xuất","always":true},
    {"level":3,"step":"legal","perm":"contracts.legal","label":"Pháp chế","always":true},
    {"level":4,"step":"finance","perm":"contracts.approve_finance","label":"Tài chính","total_above":200000000,"changed_terms":true},
    {"level":5,"step":"executive","perm":"contracts.approve_exec","label":"Giám đốc / Ban giám đốc","total_above":1000000000}]'::jsonb,
  add column risk_weights jsonb not null default '{"missing_signature":25,"missing_approval":15,"obligation_overdue":15,"payment_overdue":20,"expiring":10,"not_accepted":10,"over_budget":20,"dispute":30,"margin_drop":15}'::jsonb;

-- ---------------------------------------------------------------------
-- 1. Cột mới của hợp đồng
-- ---------------------------------------------------------------------
alter table public.contracts
  add column version int not null default 1,
  add column legal_stage text not null default 'draft' check (legal_stage in ('draft', 'drafting', 'legal_review', 'negotiating', 'approval', 'pending_signature', 'signed', 'effective')),
  add column customer_legal_name text, add column customer_tax_code text, add column customer_address text, add column customer_rep_name text, add column customer_rep_title text, add column customer_authorized_by text,
  add column company_rep_title text, add column company_authorized_by text,
  add column scope_of_work text, add column acceptance_criteria text, add column payment_terms text, add column delivery_days int check (delivery_days is null or delivery_days between 1 and 3650),
  add column warranty_months int check (warranty_months is null or warranty_months between 0 and 240), add column ip_terms text, add column termination_terms text, add column confidentiality_terms text,
  add column deposit_required boolean not null default false, add column deposit_percent numeric(5,2) check (deposit_percent is null or deposit_percent between 0 and 100),
  add column revision_limit int check (revision_limit is null or revision_limit between 0 and 100), add column template_id uuid,
  add column legal_reviewed_by uuid references auth.users(id) on delete set null, add column legal_reviewed_at timestamptz, add column legal_note text,
  add column activated_at timestamptz, add column completed_at timestamptz, add column liquidated_at timestamptz, add column terminated_at timestamptz, add column termination_reason text,
  add column suspended_reason text, add column dispute_note text, add column renewal_of uuid, add column internal_note text;
alter table public.contracts add foreign key (org_id, renewal_of) references public.contracts(org_id, id) on delete set null (renewal_of);
drop index if exists public.contracts_one_open_per_opp;
create unique index contracts_one_open_per_opp on public.contracts(opportunity_id) where status in ('draft', 'pending', 'active', 'suspended', 'disputed') and deleted_at is null;

-- ---------------------------------------------------------------------
-- 2. Dòng hợp đồng · lịch thanh toán · phụ lục · chữ ký · phê duyệt · nghĩa vụ · nghiệm thu · mẫu
-- ---------------------------------------------------------------------
create table public.contract_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, position int not null default 1, product_id uuid, description text not null, unit text,
  quantity numeric(14,3) not null check (quantity > 0), unit_price numeric(16,2) not null check (unit_price >= 0), discount_percent numeric(6,3) not null default 0, fee_percent numeric(6,3) not null default 0, tax_percent numeric(6,3) not null default 0,
  amount numeric(16,2) not null default 0, unit_cost numeric(16,2) not null default 0, scope_note text, video_spec jsonb, source_quote_item_id uuid,
  unique (org_id, id), unique (contract_id, position), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
create table public.contract_payment_lines (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, position int not null default 1, label text not null check (length(trim(label)) between 1 and 120),
  percent numeric(6,3) check (percent is null or (percent > 0 and percent <= 100)), amount numeric(16,2) not null check (amount >= 0),
  trigger text not null default 'on_acceptance' check (trigger in ('on_signing', 'on_activation', 'on_milestone', 'on_delivery', 'after_acceptance', 'date', 'recurring', 'on_acceptance', 'net_days')),
  due_date date, due_days int check (due_days is null or due_days between 0 and 365), milestone_id uuid references public.project_milestones(id) on delete set null,
  status text not null default 'planned' check (status in ('planned', 'due', 'invoiced', 'paid', 'cancelled')), invoice_no text, invoiced_on date, paid_on date, paid_amount numeric(16,2) not null default 0 check (paid_amount >= 0), note text,
  unique (org_id, id), unique (contract_id, position), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
create table public.contract_amendments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, no int not null, kind text not null check (kind in ('price', 'quantity', 'duration', 'scope', 'renewal', 'other')),
  title text not null check (length(trim(title)) between 1 and 160), description text, delta_value numeric(16,2) not null default 0, item_changes jsonb, new_expiry date,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'signed', 'effective', 'rejected', 'cancelled')), effective_date date,
  requested_by uuid default auth.uid() references auth.users(id) on delete set null, approved_by uuid references auth.users(id) on delete set null, approved_at timestamptz,
  signed_on date, signed_by_name text, evidence_file_id uuid, effective_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), unique (contract_id, no), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
create table public.contract_signatures (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, amendment_id uuid, party text not null check (party in ('customer', 'company')),
  signer_name text not null check (length(trim(signer_name)) between 1 and 120), signer_title text, signed_on date not null, method text not null check (method in ('wet', 'scan', 'esign')),
  provider_ref text, evidence_file_id uuid, status text not null default 'recorded' check (status in ('recorded', 'verified', 'rejected')), verified_by uuid references auth.users(id) on delete set null, verified_at timestamptz,
  file_hash text, recorded_by uuid default auth.uid() references auth.users(id) on delete set null, recorded_at timestamptz not null default now(), note text,
  unique (org_id, id), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
create table public.contract_approvals (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, level int not null, step text not null, perm text not null, label text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')), reasons text[] not null default '{}', fingerprint text,
  requested_by uuid default auth.uid() references auth.users(id) on delete set null, requested_at timestamptz not null default now(), decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz, comment text,
  unique (org_id, id), unique (contract_id, level, requested_at), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
create table public.contract_obligations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, source_clause text, party text not null default 'company' check (party in ('customer', 'company')),
  owner_id uuid references auth.users(id) on delete set null, kind text not null check (kind in ('brief', 'resources', 'production', 'delivery', 'payment', 'acceptance', 'warranty', 'other')),
  title text not null check (length(trim(title)) between 1 and 160), description text, due_date date, priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'waived')), evidence_file_id uuid, confirmed_by uuid references auth.users(id) on delete set null, confirmed_at timestamptz, task_id uuid,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
-- Nghiệm thu: MỘT nơi ghi nhận (Đơn hàng bàn giao / nghiệm thu cũng ghi vào đây qua order_item_id) — không tính trùng cùng một sản phẩm
create table public.contract_acceptances (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, contract_id uuid not null, contract_item_id uuid, order_item_id uuid, scope text not null check (scope in ('video', 'service', 'stage', 'milestone', 'full')),
  subject text not null check (length(trim(subject)) between 1 and 200), quantity numeric(14,3) not null default 0 check (quantity >= 0), value numeric(16,2) not null default 0 check (value >= 0),
  status text not null default 'accepted' check (status in ('accepted', 'rejected', 'revision')), accepted_on date not null default current_date, confirmed_by_name text, minutes_file_id uuid, milestone_id uuid references public.project_milestones(id) on delete set null,
  note text, recorded_by uuid default auth.uid() references auth.users(id) on delete set null, recorded_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, contract_id) references public.contracts(org_id, id) on delete cascade);
create table public.contract_templates (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, kind text not null check (kind in ('video_production', 'media', 'advertising', 'technology', 'recurring', 'design', 'collaborator', 'nda', 'amendment', 'handover_minutes', 'acceptance_minutes', 'liquidation_minutes')),
  name text not null check (length(trim(name)) between 1 and 120), body text not null default '', version int not null default 1, status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approved_by uuid references auth.users(id) on delete set null, approved_at timestamptz, created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), unique (org_id, id), unique (org_id, kind, name, version));
create table public.contract_clauses (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, code text not null, title text not null, body text not null, version int not null default 1, status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approved_by uuid references auth.users(id) on delete set null, approved_at timestamptz, created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(), unique (org_id, id), unique (org_id, code, version));
alter table public.contracts add foreign key (org_id, template_id) references public.contract_templates(org_id, id) on delete set null (template_id);
do $$ declare t text; begin
  foreach t in array array['contract_items', 'contract_payment_lines', 'contract_amendments', 'contract_signatures', 'contract_approvals', 'contract_obligations', 'contract_acceptances'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = app.current_org_id() and app.can_see_contract(contract_id))', t || '_sel', t);
  end loop;
  foreach t in array array['contract_templates', 'contract_clauses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false))', t || '_sel', t);
  end loop;
end $$;
create index contract_items_idx on public.contract_items(contract_id);
create index contract_pay_idx on public.contract_payment_lines(contract_id, status);
create index contract_amend_idx on public.contract_amendments(contract_id, status);
create index contract_obl_idx on public.contract_obligations(contract_id, status, due_date);
create index contract_acc_idx on public.contract_acceptances(contract_id, status);
create index contracts_status_idx on public.contracts(org_id, status) where deleted_at is null;

-- ---------------------------------------------------------------------
-- 3. Tính toán duy nhất cho hợp đồng
-- ---------------------------------------------------------------------
-- Giá trị hiện hành = giá trị gốc + Σ phụ lục CÓ HIỆU LỰC (mỗi phụ lục một lần). Không bao giờ cộng bản nháp / chờ duyệt / đã hủy.
create or replace function app.contract_value(p_id uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select c.initial_value + coalesce((select sum(a.delta_value) from public.contract_amendments a where a.contract_id = c.id and a.status = 'effective'), 0) from public.contracts c where c.id = p_id
$$;
create or replace function app.contract_recalc(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v numeric;
begin
  v := app.contract_value(p_id);
  update public.contracts c set current_value = greatest(v, 0), expiry_date = coalesce((select max(a.new_expiry) from public.contract_amendments a where a.contract_id = c.id and a.status = 'effective' and a.new_expiry is not null), c.expiry_date)
  where c.id = p_id;
end $$;
create or replace function app.contract_fingerprint(p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select md5(coalesce((select string_agg(concat_ws('|', i.position, i.product_id, i.description, i.quantity, i.unit_price, i.discount_percent, i.fee_percent, i.tax_percent), ';' order by i.position) from public.contract_items i where i.contract_id = c.id), '')
    || '#' || coalesce((select string_agg(concat_ws('|', p.position, p.label, p.amount, p.trigger, p.due_date), ';' order by p.position) from public.contract_payment_lines p where p.contract_id = c.id), '')
    || '#' || concat_ws('|', c.initial_value, c.customer_legal_name, c.customer_tax_code, c.customer_rep_name, c.scope_of_work, c.acceptance_criteria, c.payment_terms, c.delivery_days, c.warranty_months, c.ip_terms, c.termination_terms, c.effective_date, c.expiry_date, c.deposit_required, c.deposit_percent))
  from public.contracts c where c.id = p_id
$$;
revoke all on function app.contract_value(uuid), app.contract_recalc(uuid), app.contract_fingerprint(uuid) from public, anon, authenticated;

-- Tổng giá trị đã nghiệm thu (chấp nhận) của hợp đồng — nguồn chuẩn cho KPI / chặn nghiệm thu vượt phạm vi
create or replace function app.contract_accepted_value(p_id uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(value) filter (where status = 'accepted'), 0) from public.contract_acceptances where contract_id = p_id
$$;
revoke all on function app.contract_accepted_value(uuid) from public, anon, authenticated;

-- Mốc thanh toán / thu tiền của hợp đồng (đối soát Finance): chỉ đọc các bảng tài chính hiện có, không tạo bút toán
create or replace function app.contract_finance(p_id uuid, out milestone_total numeric, out milestone_accepted numeric, out invoiced numeric, out paid numeric, out receivable numeric, out cost numeric, out budget_cost numeric, out revenue numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(m.amount), 0), coalesce(sum(m.amount) filter (where m.acceptance = 'accepted'), 0), coalesce(sum(m.amount) filter (where m.payment in ('invoiced', 'paid') or m.invoice_no is not null), 0),
    coalesce(sum(m.amount) filter (where m.payment = 'paid'), 0), coalesce(sum(m.amount) filter (where m.acceptance = 'accepted' and m.payment <> 'paid'), 0),
    coalesce((select sum(f.cost) from public.project_financials f where f.project_id in (select id from public.projects where contract_id = p_id and deleted_at is null)), 0),
    coalesce((select sum(f.budget_cost) from public.project_financials f where f.project_id in (select id from public.projects where contract_id = p_id and deleted_at is null)), 0),
    coalesce((select sum(f.revenue) from public.project_financials f where f.project_id in (select id from public.projects where contract_id = p_id and deleted_at is null)), 0)
  from public.project_milestones m where m.project_id in (select id from public.projects where contract_id = p_id and deleted_at is null)
$$;
revoke all on function app.contract_finance(uuid) from public, anon, authenticated;

-- Chữ ký / nghiệm thu / hợp đồng đã ký không bị xóa; hợp đồng đã ký không sửa nội dung trực tiếp
create or replace function app.trg_contract_lock() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.contract_amend', true), '') = '1' then return coalesce(new, old); end if; -- hệ thống / phụ lục có hiệu lực (RPC đã kiểm tra)
  if tg_table_name = 'contract_items' or tg_table_name = 'contract_payment_lines' then
    if exists (select 1 from public.contracts c where c.id = coalesce(new.contract_id, old.contract_id) and (c.legal_stage in ('signed', 'effective') or c.status not in ('draft'))) then
      raise exception 'Hợp đồng đã ký / có hiệu lực — không sửa nội dung trực tiếp, hãy lập phụ lục' using errcode = '22023';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger contract_items_lock before insert or update or delete on public.contract_items for each row execute function app.trg_contract_lock();
-- Lịch thanh toán: tài chính được cập nhật trạng thái thu tiền, KHÔNG được đổi số tiền / tỷ lệ / điều kiện / thứ tự khi hợp đồng đã ký
create or replace function app.trg_contract_pay_lock() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.contract_amend', true), '') = '1' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.amount = old.amount and new.percent is not distinct from old.percent and new.trigger = old.trigger and new.position = old.position and new.label = old.label and new.contract_id = old.contract_id then
    return new;
  end if;
  if exists (select 1 from public.contracts c where c.id = coalesce(new.contract_id, old.contract_id) and (c.legal_stage in ('signed', 'effective') or c.status not in ('draft'))) then
    raise exception 'Hợp đồng đã ký / có hiệu lực — không sửa lịch thanh toán trực tiếp, hãy lập phụ lục' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $$;
create trigger contract_pay_lock before insert or update or delete on public.contract_payment_lines for each row execute function app.trg_contract_pay_lock();

create or replace function app.trg_contract_stamp() returns trigger language plpgsql as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
create trigger contracts_zstamp before update on public.contracts for each row execute function app.trg_contract_stamp();
-- dữ liệu cũ: hợp đồng đang hiệu lực mang giai đoạn pháp lý tương ứng
update public.contracts set legal_stage = 'effective', activated_at = coalesce(activated_at, company_signed_date::timestamptz, created_at) where status = 'active';
update public.contracts set legal_stage = 'signed' where status = 'pending' and legal_stage = 'draft';
update public.contracts c set customer_legal_name = a.name, customer_tax_code = a.tax_code, customer_address = a.billing_address, customer_rep_name = a.representative
from public.opportunities o join public.accounts a on a.id = o.account_id where o.id = c.opportunity_id and c.customer_legal_name is null;
-- hợp đồng cũ chưa có dòng: sao chép từ báo giá nguồn (một lần)
insert into public.contract_items (org_id, contract_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, amount, unit_cost, source_quote_item_id)
select c.org_id, c.id, i.position, i.product_id, i.description, i.unit, i.quantity, i.unit_price, i.discount_percent, i.fee_percent, i.tax_percent, i.amount, i.unit_cost, i.id
from public.contracts c join public.quote_items i on i.quote_id = c.quote_id where not exists (select 1 from public.contract_items x where x.contract_id = c.id);

-- Dữ liệu nạp hệ thống (seed / nhập / demo): hợp đồng mới tự có thông tin pháp lý, dòng từ báo giá nguồn và giai đoạn pháp lý khớp trạng thái
create or replace function app.trg_contract_defaults() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then return null; end if;
  update public.contracts c set legal_stage = case when c.status = 'active' then 'effective' when c.status = 'pending' then 'signed' else c.legal_stage end,
    activated_at = case when c.status in ('active', 'expired', 'completed', 'liquidated', 'suspended', 'disputed', 'terminated') then coalesce(c.activated_at, c.company_signed_date::timestamptz, c.created_at) else c.activated_at end,
    customer_legal_name = coalesce(c.customer_legal_name, a.name), customer_tax_code = coalesce(c.customer_tax_code, a.tax_code), customer_address = coalesce(c.customer_address, a.billing_address), customer_rep_name = coalesce(c.customer_rep_name, a.representative)
  from public.opportunities o join public.accounts a on a.id = o.account_id where o.id = c.opportunity_id and c.id = new.id;
  insert into public.contract_items (org_id, contract_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, amount, unit_cost, source_quote_item_id)
  select new.org_id, new.id, i.position, i.product_id, i.description, i.unit, i.quantity, i.unit_price, i.discount_percent, i.fee_percent, i.tax_percent, i.amount, i.unit_cost, i.id
  from public.quote_items i where i.quote_id = new.quote_id and not exists (select 1 from public.contract_items x where x.contract_id = new.id);
  return null;
end $$;
create trigger contracts_defaults after insert on public.contracts for each row execute function app.trg_contract_defaults();
