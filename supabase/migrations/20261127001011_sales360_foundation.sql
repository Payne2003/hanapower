-- =====================================================================
-- 1011 · Enterprise Sales 360 — nền tảng dùng chung
--   • quyền mới cho báo giá / hợp đồng / đơn hàng / báo cáo bán hàng
--   • sales_settings: ngưỡng phê duyệt nhiều cấp, cảnh báo hạn… (một nơi cấu hình)
--   • metric_definitions: Metric Registry — định nghĩa KPI dùng chung (tên, công thức, nguồn, quyền, làm tròn, xử lý thiếu dữ liệu / mẫu số 0)
--   • app.can_see_quote / contract / order + mở rộng kho tệp CRM (crm_files) cho báo giá, hợp đồng, đơn hàng
-- Chỉ THÊM; rollback: docs/ban-hang-360.md
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Quyền
-- ---------------------------------------------------------------------
insert into public.role_permissions (role, permission) values
  -- Báo giá
  ('system_admin', 'quotes.view_cost'), ('manager', 'quotes.view_cost'), ('accountant', 'quotes.view_cost'),
  ('system_admin', 'quotes.approve_l1'), ('manager', 'quotes.approve_l1'), ('team_lead', 'quotes.approve_l1'),
  ('system_admin', 'quotes.approve_l2'), ('manager', 'quotes.approve_l2'),
  ('system_admin', 'quotes.approve_finance'), ('manager', 'quotes.approve_finance'), ('accountant', 'quotes.approve_finance'),
  ('system_admin', 'quotes.approve_exec'),
  ('system_admin', 'quotes.revoke'), ('manager', 'quotes.revoke'),
  -- Hợp đồng
  ('system_admin', 'contracts.legal'), ('manager', 'contracts.legal'),
  ('system_admin', 'contracts.sign_record'), ('manager', 'contracts.sign_record'), ('team_lead', 'contracts.sign_record'),
  ('system_admin', 'contracts.activate'), ('manager', 'contracts.activate'),
  ('system_admin', 'contracts.amend'), ('manager', 'contracts.amend'),
  ('system_admin', 'contracts.approve'), ('manager', 'contracts.approve'), ('accountant', 'contracts.approve'),
  ('system_admin', 'contracts.view_cost'), ('manager', 'contracts.view_cost'), ('accountant', 'contracts.view_cost'),
  ('system_admin', 'contracts.config'), ('manager', 'contracts.config'),
  ('system_admin', 'contracts.terminate'), ('manager', 'contracts.terminate'),
  -- Đơn hàng
  ('system_admin', 'orders.manage'), ('manager', 'orders.manage'), ('team_lead', 'orders.manage'),
  ('system_admin', 'orders.assign'), ('manager', 'orders.assign'), ('team_lead', 'orders.assign'),
  ('system_admin', 'orders.qc'), ('manager', 'orders.qc'), ('team_lead', 'orders.qc'),
  ('system_admin', 'orders.accept'), ('manager', 'orders.accept'),
  ('system_admin', 'orders.view_cost'), ('manager', 'orders.view_cost'), ('accountant', 'orders.view_cost'),
  ('system_admin', 'orders.config'), ('manager', 'orders.config'),
  -- Báo cáo bán hàng / BI
  ('system_admin', 'sales.view_bi'), ('manager', 'sales.view_bi'), ('team_lead', 'sales.view_bi'), ('accountant', 'sales.view_bi'),
  ('system_admin', 'sales.view_finance'), ('manager', 'sales.view_finance'), ('accountant', 'sales.view_finance'),
  ('system_admin', 'sales.report_builder'), ('manager', 'sales.report_builder'),
  ('system_admin', 'sales.config'), ('manager', 'sales.config')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. Cấu hình chung (một dòng / doanh nghiệp)
-- ---------------------------------------------------------------------
create table public.sales_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  -- Phê duyệt báo giá nhiều cấp: mỗi cấp có quyền duyệt và điều kiện kích hoạt (OR giữa các điều kiện của cấp)
  quote_approval jsonb not null default '[
    {"level":1,"perm":"quotes.approve_l1","label":"Trưởng nhóm kinh doanh","always":true},
    {"level":2,"perm":"quotes.approve_l2","label":"Trưởng phòng kinh doanh / Quản lý sản xuất","discount_above":20,"margin_below":15,"total_above":500000000,"revisions_above":2},
    {"level":3,"perm":"quotes.approve_finance","label":"Phòng tài chính","margin_below":10,"special_payment":true},
    {"level":4,"perm":"quotes.approve_exec","label":"Giám đốc / Ban giám đốc","total_above":2000000000,"discount_above":35}
  ]'::jsonb,
  standard_free_revisions int not null default 2 check (standard_free_revisions between 0 and 50),
  quote_expiry_warn_days int not null default 7 check (quote_expiry_warn_days between 1 and 90),
  contract_expiry_days int[] not null default '{7,30,60,90}',
  deposit_percent_default numeric(5,2) not null default 30 check (deposit_percent_default between 0 and 100),
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now());
alter table public.sales_settings enable row level security;
revoke all on public.sales_settings from anon, authenticated; grant select on public.sales_settings to authenticated; grant all on public.sales_settings to service_role;
create policy sales_settings_sel on public.sales_settings for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false));

create or replace function app.sales_cfg(p_org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'quote_approval', coalesce((select quote_approval from public.sales_settings where org_id = p_org),
      '[{"level":1,"perm":"quotes.approve_l1","label":"Trưởng nhóm kinh doanh","always":true},{"level":2,"perm":"quotes.approve_l2","label":"Trưởng phòng kinh doanh / Quản lý sản xuất","discount_above":20,"margin_below":15,"total_above":500000000,"revisions_above":2},{"level":3,"perm":"quotes.approve_finance","label":"Phòng tài chính","margin_below":10,"special_payment":true},{"level":4,"perm":"quotes.approve_exec","label":"Giám đốc / Ban giám đốc","total_above":2000000000,"discount_above":35}]'::jsonb),
    'free_revisions', coalesce((select standard_free_revisions from public.sales_settings where org_id = p_org), 2),
    'quote_expiry_warn_days', coalesce((select quote_expiry_warn_days from public.sales_settings where org_id = p_org), 7),
    'contract_expiry_days', coalesce((select to_jsonb(contract_expiry_days) from public.sales_settings where org_id = p_org), '[7,30,60,90]'::jsonb),
    'deposit_percent_default', coalesce((select deposit_percent_default from public.sales_settings where org_id = p_org), 30))
$$;
revoke all on function app.sales_cfg(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Metric Registry — một định nghĩa cho mỗi KPI (giao diện đọc công thức / nguồn / quyền từ đây)
-- ---------------------------------------------------------------------
create table public.metric_definitions (
  code text primary key, domain text not null check (domain in ('quote', 'contract', 'order', 'sales', 'finance', 'production')),
  name text not null, kind text not null check (kind in ('count', 'money', 'pct', 'days', 'hours', 'ratio')),
  definition text not null, formula text not null, source text not null, scope text not null default 'Phạm vi bạn được xem', period text not null default 'Kỳ chọn',
  permission text, rounding text not null default 'Số nguyên (tiền) / 1 chữ số thập phân (tỷ lệ)', missing_rule text not null default 'Thiếu dữ liệu → “Chưa có dữ liệu”, không tính 0',
  zero_rule text not null default 'Mẫu số = 0 → không tính (không chia cho 0)', exclusions text not null default '', drilldown text, sort_order int not null default 0);
alter table public.metric_definitions enable row level security;
revoke all on public.metric_definitions from anon, authenticated; grant select on public.metric_definitions to authenticated; grant all on public.metric_definitions to service_role;
create policy metric_definitions_sel on public.metric_definitions for select to authenticated using (true);

-- ---------------------------------------------------------------------
-- 4. Quyền xem theo bản ghi: báo giá / hợp đồng / đơn hàng đi theo cơ hội (cùng phạm vi với danh sách)
-- ---------------------------------------------------------------------
create or replace function app.can_see_quote(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.quotes q where q.id = p_id and q.org_id = app.current_org_id() and q.deleted_at is null and app.can_crm(false)
    and (app.has_permission('crm.view_all') or app.can_see_opp(q.opportunity_id)))
$$;
create or replace function app.can_see_contract(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contracts c where c.id = p_id and c.org_id = app.current_org_id() and c.deleted_at is null and app.can_crm(false)
    and (app.has_permission('crm.view_all') or app.can_see_opp(c.opportunity_id)))
$$;
create or replace function app.can_see_order(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.id = p_id and o.org_id = app.current_org_id() and o.deleted_at is null and app.can_crm(false)
    and (app.has_permission('crm.view_all') or app.can_see_contract(o.contract_id)))
$$;
revoke all on function app.can_see_quote(uuid), app.can_see_contract(uuid), app.can_see_order(uuid) from public, anon;
grant execute on function app.can_see_quote(uuid), app.can_see_contract(uuid), app.can_see_order(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Kho tệp CRM dùng chung: thêm đối tượng báo giá / hợp đồng / đơn hàng và loại tệp
-- ---------------------------------------------------------------------
alter table public.crm_files drop constraint crm_files_entity_type_check, drop constraint crm_files_kind_check;
alter table public.crm_files add constraint crm_files_entity_type_check check (entity_type in ('contact', 'account', 'opportunity', 'quote', 'contract', 'order'));
alter table public.crm_files add constraint crm_files_kind_check check (kind in ('avatar', 'business_card', 'profile', 'meeting_minutes', 'exchange', 'approval', 'other', 'brief', 'requirement', 'script', 'proposal', 'quote', 'production_plan',
  'tech_doc', 'contract', 'evidence', 'quote_pdf', 'acceptance_evidence', 'signed_copy', 'scan', 'amendment', 'legal_review', 'handover', 'acceptance_minutes', 'qc_report', 'delivery_proof', 'invoice_doc', 'liquidation'));

create or replace function app.can_see_file_entity(p_type text, p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case p_type when 'contact' then app.can_see_contact(p_id) when 'account' then app.can_see_account(p_id) when 'opportunity' then app.can_see_opp(p_id)
    when 'quote' then app.can_see_quote(p_id) when 'contract' then app.can_see_contract(p_id) when 'order' then app.can_see_order(p_id) else false end
$$;
revoke all on function app.can_see_file_entity(text, uuid) from public, anon;
grant execute on function app.can_see_file_entity(text, uuid) to authenticated, service_role;

drop policy crm_files_sel on public.crm_files;
create policy crm_files_sel on public.crm_files for select to authenticated using (org_id = app.current_org_id() and deleted_at is null and app.can_see_file_entity(entity_type, entity_id) and (kind = 'avatar' or app.has_permission('crm.files')));

create or replace function public.add_crm_file(p_type text, p_entity uuid, p_kind text, p_name text, p_mime text, p_content_base64 text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_bin bytea; v_id uuid; v_name text := left(regexp_replace(trim(coalesce(p_name, '')), E'[/\\\\\r\n]', '_', 'g'), 160); v_prev public.crm_files; v_ver int := 1;
begin
  if p_type not in ('contact', 'account', 'opportunity', 'quote', 'contract', 'order') then raise exception 'Loại đối tượng không hợp lệ' using errcode = '22023'; end if;
  if p_kind not in ('avatar', 'business_card', 'profile', 'meeting_minutes', 'exchange', 'approval', 'other', 'brief', 'requirement', 'script', 'proposal', 'quote', 'production_plan', 'tech_doc', 'contract', 'evidence',
    'quote_pdf', 'acceptance_evidence', 'signed_copy', 'scan', 'amendment', 'legal_review', 'handover', 'acceptance_minutes', 'qc_report', 'delivery_proof', 'invoice_doc', 'liquidation') then raise exception 'Loại tệp không hợp lệ' using errcode = '22023'; end if;
  if not app.can_see_file_entity(p_type, p_entity) then
    raise exception 'Không tìm thấy %', (case p_type when 'contact' then 'liên hệ' when 'account' then 'khách hàng' when 'opportunity' then 'cơ hội' when 'quote' then 'báo giá' when 'contract' then 'hợp đồng' else 'đơn hàng' end) using errcode = 'P0002';
  end if;
  if p_kind <> 'avatar' and not app.has_permission('crm.files') then raise exception 'Bạn không có quyền tải tài liệu lên' using errcode = '42501'; end if;
  if p_kind in ('avatar', 'business_card') and p_type <> 'contact' then raise exception 'Chỉ liên hệ có ảnh đại diện / danh thiếp' using errcode = '22023'; end if;
  if v_name = '' then raise exception 'Thiếu tên tệp' using errcode = '22023'; end if;
  begin v_bin := decode(coalesce(p_content_base64, ''), 'base64'); exception when others then raise exception 'Nội dung tệp không hợp lệ' using errcode = '22023'; end;
  if length(v_bin) = 0 then raise exception 'Tệp rỗng' using errcode = '22023'; end if;
  if length(v_bin) > 10485760 then raise exception 'Tệp tối đa 10 MB' using errcode = '22023'; end if;
  if p_kind in ('avatar', 'business_card') and length(v_bin) > 2097152 then raise exception 'Ảnh tối đa 2 MB' using errcode = '22023'; end if;
  select * into v_prev from public.crm_files where entity_type = p_type and entity_id = p_entity and kind = p_kind and name = v_name and deleted_at is null order by version desc limit 1;
  if found then v_ver := v_prev.version + 1; end if;
  insert into public.crm_files (org_id, entity_type, entity_id, kind, name, mime, size_bytes, version, replaces_file_id) values (v_org, p_type, p_entity, p_kind, v_name, coalesce(nullif(p_mime, ''), 'application/octet-stream'), length(v_bin), v_ver, v_prev.id)
  returning id into v_id;
  insert into public.crm_file_blobs (file_id, content) values (v_id, v_bin);
  if p_kind = 'avatar' then update public.contacts set avatar_file_id = v_id where id = p_entity; end if;
  if p_kind = 'business_card' then update public.contacts set card_file_id = v_id where id = p_entity; end if;
  perform app.write_audit(v_org, p_type || '.file_add', p_type, p_entity, jsonb_build_object('name', v_name, 'kind', p_kind, 'version', v_ver, 'size', length(v_bin)));
  return v_id;
end $$;

create or replace function public.delete_crm_file(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); f public.crm_files;
begin
  select * into f from public.crm_files where id = p_id and org_id = v_org and deleted_at is null;
  if not found then raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  if not app.can_see_file_entity(f.entity_type, f.entity_id) then raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  if f.kind <> 'avatar' and not app.has_permission('crm.files') then raise exception 'Bạn không có quyền xóa tài liệu' using errcode = '42501'; end if;
  if f.entity_type = 'contract' and f.kind in ('signed_copy', 'scan') and exists (select 1 from public.contracts c where c.id = f.entity_id and c.status in ('active', 'completed', 'liquidated')) then
    raise exception 'Không xóa tài liệu đã ký của hợp đồng đã có hiệu lực' using errcode = '22023'; end if;
  update public.crm_files set deleted_at = now() where id = p_id;
  if f.entity_type = 'contact' then update public.contacts set avatar_file_id = null where avatar_file_id = p_id; update public.contacts set card_file_id = null where card_file_id = p_id; end if;
  perform app.write_audit(v_org, f.entity_type || '.file_delete', f.entity_type, f.entity_id, jsonb_build_object('name', f.name, 'kind', f.kind, 'version', f.version));
end $$;

create or replace function public.log_crm_file_download(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.crm_files;
begin
  select * into f from public.crm_files where id = p_id and deleted_at is null;
  if not found or f.kind = 'avatar' then return; end if;
  if not app.can_see_file_entity(f.entity_type, f.entity_id) or not app.has_permission('crm.files') then return; end if;
  perform app.write_audit(f.org_id, f.entity_type || '.file_download', f.entity_type, f.entity_id, jsonb_build_object('name', f.name, 'version', f.version));
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['add_crm_file', 'delete_crm_file', 'log_crm_file_download']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
