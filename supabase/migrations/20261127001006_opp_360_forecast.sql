-- =====================================================================
-- 1006 · Cơ hội 360: dự báo doanh thu (Forecast Category, snapshot, điều chỉnh), chỉ tiêu, hoa hồng, chuyển dự án, tệp cơ hội
-- Dự báo: Cơ sở = Closed Won + Weighted Pipeline (trừ Omitted) · Thận trọng = Closed Won + giá trị đầy đủ nhóm Commit · Lạc quan = Closed Won + Commit + Best Case + Pipeline (giá trị đầy đủ)
-- "Closed Won" là kết quả bán hàng, KHÔNG phải doanh thu kế toán; tiền đã thu lấy từ phiếu thu đã xác nhận của dự án gắn cơ hội.
-- =====================================================================
create or replace function app.period_bounds(p_type text, p_start date, out d1 date, out d2 date) returns record
language plpgsql stable set search_path = '' as $$
begin
  if p_type not in ('month', 'quarter', 'year') then raise exception 'Kỳ không hợp lệ' using errcode = '22023'; end if;
  d1 := date_trunc(p_type, coalesce(p_start, app.today()))::date;
  d2 := (d1 + case p_type when 'month' then interval '1 month' when 'quarter' then interval '3 months' else interval '1 year' end)::date;
end $$;

-- Trung tâm dự báo: nhóm theo owner / dept / stage / category (nhóm sản phẩm) / industry / source / none
create or replace function public.forecast_view(p_period text default 'month', p_start date default null, p_group text default 'owner') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); b record; v_res jsonb; v_group text := case when p_group in ('owner', 'dept', 'stage', 'industry', 'source', 'none') then p_group else 'owner' end; v_target numeric;
  v_closed numeric; v_remain numeric; v_qual numeric; v_adj numeric;
begin
  if v_org is null or not app.has_permission('opportunities.forecast_view') then raise exception 'Bạn không có quyền xem dự báo' using errcode = '42501'; end if;
  select * into b from app.period_bounds(p_period, p_start);
  with r as materialized (select r.*, coalesce(o.agreed_value, r.value) won_value from app.opportunity_rows(false, null) r join public.opportunities o on o.id = r.id),
  s as (select r.*, case when r.stage_kind = 'won' and r.closed_on >= b.d1 and r.closed_on < b.d2 then 'closed'
                          when r.stage_kind = 'open' and r.forecast <> 'omitted' and r.expected_close_date >= b.d1 and r.expected_close_date < b.d2 then r.forecast else null end bucket from r),
  g as (select case v_group when 'owner' then coalesce(s.owner_id::text, '') when 'dept' then coalesce(s.dept_id::text, '') when 'stage' then s.stage_id::text when 'industry' then coalesce(s.industry_id::text, '') when 'source' then coalesce(s.source_id::text, '') else 'all' end gk,
      case v_group when 'owner' then coalesce(s.owner_name, 'Chưa giao') when 'dept' then coalesce(s.dept_name, 'Chưa có phòng ban') when 'stage' then s.stage_name when 'industry' then coalesce(s.industry_name, 'Chưa phân loại')
        when 'source' then coalesce(s.source_name, 'Chưa rõ nguồn') else 'Toàn doanh nghiệp' end label, s.*
    from s where s.bucket is not null)
  select jsonb_build_object('from', b.d1, 'to', (b.d2 - 1), 'period', p_period, 'group', v_group,
    'rows', coalesce((select jsonb_agg(to_jsonb(t) order by t.closed desc, t.base desc) from (
      select g.gk key, g.label, count(*)::int n, coalesce(sum(g.value) filter (where g.bucket = 'pipeline'), 0) pipeline, coalesce(sum(g.value) filter (where g.bucket = 'best_case'), 0) best_case,
        coalesce(sum(g.value) filter (where g.bucket = 'commit'), 0) commit, coalesce(sum(g.won_value) filter (where g.bucket = 'closed'), 0) closed,
        coalesce(sum(g.weighted) filter (where g.bucket <> 'closed'), 0) weighted,
        coalesce(sum(g.won_value) filter (where g.bucket = 'closed'), 0) + coalesce(sum(g.weighted) filter (where g.bucket <> 'closed'), 0) base,
        coalesce(sum(g.won_value) filter (where g.bucket = 'closed'), 0) + coalesce(sum(g.value) filter (where g.bucket = 'commit'), 0) conservative,
        coalesce(sum(g.won_value) filter (where g.bucket = 'closed'), 0) + coalesce(sum(g.value) filter (where g.bucket <> 'closed'), 0) optimistic,
        coalesce(sum(c.cv) filter (where g.bucket = 'closed'), 0) contract_value, coalesce(sum(c.paid) filter (where g.bucket = 'closed'), 0) collected
      from g left join lateral (select coalesce(sum(ct.current_value) filter (where ct.status in ('active', 'expired')), 0) cv,
          (select coalesce(sum(i.amount), 0) from public.incomes i join public.projects pj on pj.id = i.project_id where pj.opportunity_id = g.id and i.status = 'confirmed') paid
        from public.contracts ct where ct.opportunity_id = g.id and ct.deleted_at is null) c on true group by 1, 2) t), '[]'::jsonb))
  into v_res;
  select coalesce((select amount from public.sales_targets where org_id = v_org and scope_type = 'org' and period_type = p_period and period_start = b.d1),
    (select nullif(sum(amount), 0) from public.sales_targets where org_id = v_org and scope_type = 'user' and period_type = p_period and period_start = b.d1)) into v_target;
  select coalesce(sum(coalesce(o.agreed_value, r.value)), 0) into v_closed from app.opportunity_rows(false, null) r join public.opportunities o on o.id = r.id where r.stage_kind = 'won' and r.closed_on >= b.d1 and r.closed_on < b.d2;
  select coalesce(sum(r.value), 0) into v_qual from app.opportunity_rows(false, null) r where r.stage_kind = 'open' and r.forecast <> 'omitted' and r.probability > 0 and r.expected_close_date >= b.d1 and r.expected_close_date < b.d2;
  select coalesce(sum(amount), 0) into v_adj from public.forecast_adjustments where org_id = v_org and period_type = p_period and period_start = b.d1 and scope_type = 'org';
  v_remain := v_target - v_closed;
  return v_res || jsonb_build_object('target', v_target, 'closed', v_closed, 'gap', case when v_target is not null then greatest(v_target - v_closed, 0) end,
    'coverage', case when v_remain > 0 then round(v_qual / v_remain, 2) end, 'qualified_pipeline', v_qual, 'adjustment', v_adj,
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'scope_type', a.scope_type, 'scope_id', a.scope_id, 'amount', a.amount, 'category', a.category, 'reason', a.reason, 'by', pr.full_name, 'at', a.created_at) order by a.created_at desc)
        from public.forecast_adjustments a left join public.profiles pr on pr.id = a.created_by where a.org_id = v_org and a.period_type = p_period and a.period_start = b.d1), '[]'::jsonb),
    'can_adjust', app.has_permission('opportunities.forecast_adjust'),
    'note', 'Closed Won là kết quả bán hàng, chưa phải doanh thu kế toán. Doanh thu đã ghi nhận chưa có nghiệp vụ riêng nên không hiển thị.');
end $$;

create or replace function app.take_snapshot(p_org uuid, p_kind text, p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_kind = 'auto' and exists (select 1 from public.forecast_snapshots where org_id = p_org and taken_on = app.today() and kind = 'auto') then return null; end if;
  insert into public.forecast_snapshots (org_id, taken_on, label, kind, totals) values (p_org, app.today(), left(nullif(trim(coalesce(p_label, '')), ''), 80), p_kind, '{}'::jsonb) returning id into v_id;
  insert into public.forecast_snapshot_lines (snapshot_id, org_id, opportunity_id, value, probability, category, expected_close_date, owner_id, stage_name, account_id)
    select v_id, p_org, r.id, r.value, r.probability, r.forecast::public.opportunity_forecast, r.expected_close_date, r.owner_id, r.stage_name, r.account_id
    from app.opportunity_rows(false, null) r where r.stage_kind in ('open', 'hold');
  update public.forecast_snapshots s set totals = (select jsonb_build_object('count', count(*), 'open_value', coalesce(sum(l.value), 0), 'weighted', coalesce(sum(l.value * l.probability / 100), 0),
      'commit', coalesce(sum(l.value) filter (where l.category = 'commit'), 0), 'best_case', coalesce(sum(l.value) filter (where l.category = 'best_case'), 0), 'pipeline', coalesce(sum(l.value) filter (where l.category = 'pipeline'), 0))
    from public.forecast_snapshot_lines l where l.snapshot_id = v_id) where s.id = v_id;
  return v_id;
end $$;
revoke all on function app.take_snapshot(uuid, text, text) from public, anon, authenticated;
create or replace function public.take_forecast_snapshot(p_label text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid;
begin
  if v_org is null or not app.has_permission('opportunities.forecast_adjust') then raise exception 'Bạn không có quyền chụp snapshot dự báo' using errcode = '42501'; end if;
  v_id := app.take_snapshot(v_org, 'manual', p_label);
  perform app.write_audit(v_org, 'opportunity.forecast_snapshot', 'forecast_snapshot', v_id, jsonb_build_object('label', p_label));
  return v_id;
end $$;
-- So sánh snapshot với hiện tại (hoặc với snapshot khác): cơ hội mới, đã thắng / thua, dời ngày chốt, đổi giá trị
create or replace function public.forecast_compare(p_a uuid, p_b uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_permission('opportunities.forecast_view') then raise exception 'Bạn không có quyền xem dự báo' using errcode = '42501'; end if;
  if not exists (select 1 from public.forecast_snapshots where id = p_a and org_id = v_org) then raise exception 'Không tìm thấy snapshot' using errcode = 'P0002'; end if;
  return (with a as (select l.* from public.forecast_snapshot_lines l where l.snapshot_id = p_a and app.can_see_opp(l.opportunity_id)),
    b as (select r.id opportunity_id, r.value, r.probability, r.forecast::public.opportunity_forecast category, r.expected_close_date, r.stage_kind from app.opportunity_rows(false, null) r where p_b is null and r.stage_kind in ('open', 'hold')
          union all select l.opportunity_id, l.value, l.probability, l.category, l.expected_close_date, 'open' from public.forecast_snapshot_lines l where l.snapshot_id = p_b and app.can_see_opp(l.opportunity_id))
    select jsonb_build_object(
      'a', (select to_jsonb(s) from public.forecast_snapshots s where s.id = p_a), 'b', (select to_jsonb(s) from public.forecast_snapshots s where s.id = p_b),
      'added', coalesce((select jsonb_agg(jsonb_build_object('id', b.opportunity_id, 'code', o.code, 'name', o.name, 'value', b.value)) from b join public.opportunities o on o.id = b.opportunity_id where not exists (select 1 from a where a.opportunity_id = b.opportunity_id)), '[]'::jsonb),
      'removed', coalesce((select jsonb_agg(jsonb_build_object('id', a.opportunity_id, 'code', o.code, 'name', o.name, 'value', a.value, 'now', (select r.stage_kind from app.opportunity_rows(false, array[a.opportunity_id]) r)))
          from a join public.opportunities o on o.id = a.opportunity_id where not exists (select 1 from b where b.opportunity_id = a.opportunity_id)), '[]'::jsonb),
      'slipped', coalesce((select jsonb_agg(jsonb_build_object('id', a.opportunity_id, 'code', o.code, 'name', o.name, 'from', a.expected_close_date, 'to', b.expected_close_date, 'value', b.value))
          from a join b on b.opportunity_id = a.opportunity_id join public.opportunities o on o.id = a.opportunity_id where a.expected_close_date is distinct from b.expected_close_date and b.expected_close_date > a.expected_close_date), '[]'::jsonb),
      'changed', coalesce((select jsonb_agg(jsonb_build_object('id', a.opportunity_id, 'code', o.code, 'name', o.name, 'value_from', a.value, 'value_to', b.value, 'prob_from', a.probability, 'prob_to', b.probability, 'cat_from', a.category, 'cat_to', b.category))
          from a join b on b.opportunity_id = a.opportunity_id join public.opportunities o on o.id = a.opportunity_id where a.value <> b.value or a.probability <> b.probability or a.category <> b.category), '[]'::jsonb),
      'weighted_a', (select coalesce(sum(a.value * a.probability / 100), 0) from a), 'weighted_b', (select coalesce(sum(b.value * b.probability / 100), 0) from b)));
end $$;

create or replace function public.save_forecast_adjustment(p_scope_type text, p_scope_id uuid, p_period text, p_start date, p_amount numeric, p_category text, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid; b record;
begin
  if v_org is null or not app.has_permission('opportunities.forecast_adjust') then raise exception 'Bạn không có quyền điều chỉnh dự báo' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null or length(trim(p_reason)) < 5 then raise exception 'Bắt buộc ghi lý do điều chỉnh (tối thiểu 5 ký tự)' using errcode = '22023'; end if;
  if p_scope_type not in ('org', 'user', 'department') then raise exception 'Phạm vi không hợp lệ' using errcode = '22023'; end if;
  if p_amount is null then raise exception 'Nhập số tiền điều chỉnh' using errcode = '22023'; end if;
  select * into b from app.period_bounds(p_period, p_start);
  insert into public.forecast_adjustments (org_id, scope_type, scope_id, period_start, period_type, amount, category, reason) values (v_org, p_scope_type, p_scope_id, b.d1, p_period, p_amount, coalesce(nullif(p_category, '')::public.opportunity_forecast, 'commit'), trim(p_reason)) returning id into v_id;
  perform app.write_audit(v_org, 'opportunity.forecast_adjust', 'forecast_adjustment', v_id, jsonb_build_object('amount', p_amount, 'period', p_period, 'start', b.d1, 'reason', trim(p_reason)));
  return v_id;
end $$;

create or replace function public.save_sales_target(p_scope_type text, p_scope_id uuid, p_period text, p_start date, p_amount numeric, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid; b record;
begin
  if v_org is null or not app.has_permission('opportunities.targets') then raise exception 'Bạn không có quyền đặt chỉ tiêu' using errcode = '42501'; end if;
  if p_scope_type not in ('org', 'user', 'department') then raise exception 'Phạm vi không hợp lệ' using errcode = '22023'; end if;
  if p_scope_type <> 'org' and p_scope_id is null then raise exception 'Chọn nhân viên / phòng ban' using errcode = '22023'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Chỉ tiêu không hợp lệ' using errcode = '22023'; end if;
  if p_scope_type = 'user' and not exists (select 1 from public.profiles where id = p_scope_id and org_id = v_org) then raise exception 'Nhân viên không hợp lệ' using errcode = '22023'; end if;
  if p_scope_type = 'department' and not exists (select 1 from public.departments where id = p_scope_id and org_id = v_org) then raise exception 'Phòng ban không hợp lệ' using errcode = '22023'; end if;
  select * into b from app.period_bounds(p_period, p_start);
  insert into public.sales_targets (org_id, scope_type, scope_id, period_type, period_start, amount, note) values (v_org, p_scope_type, p_scope_id, p_period, b.d1, p_amount, nullif(trim(coalesce(p_note, '')), ''))
  on conflict (org_id, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid), period_type, period_start) do update set amount = excluded.amount, note = excluded.note, updated_at = now() returning id into v_id;
  perform app.write_audit(v_org, 'opportunity.target', 'sales_target', v_id, jsonb_build_object('scope', p_scope_type, 'amount', p_amount, 'period', p_period, 'start', b.d1));
  return v_id;
end $$;
create or replace function public.delete_sales_target(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('opportunities.targets') then raise exception 'Bạn không có quyền đặt chỉ tiêu' using errcode = '42501'; end if;
  delete from public.sales_targets where id = p_id and org_id = app.current_org_id();
end $$;

-- ---------------------------------------------------------------------
-- Hoa hồng: quy tắc, bản ghi dự kiến / đủ điều kiện / đã duyệt / đã chi (không tự tạo nghĩa vụ lương hay bút toán kế toán)
-- ---------------------------------------------------------------------
create or replace function public.save_commission_rule(p_id uuid, p_name text, p_kind text, p_params jsonb, p_pay_condition text default 'contract_active', p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid := p_id; t jsonb;
begin
  if v_org is null or not app.has_permission('opportunities.view_commission') or not app.has_permission('opportunities.approve') then raise exception 'Bạn không có quyền cấu hình hoa hồng' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên quy tắc' using errcode = '22023'; end if;
  if p_kind not in ('rate', 'tiered', 'product', 'profit') then raise exception 'Loại quy tắc không hợp lệ' using errcode = '22023'; end if;
  if p_pay_condition not in ('won', 'contract_active', 'payment_received') then raise exception 'Điều kiện thanh toán không hợp lệ' using errcode = '22023'; end if;
  if p_kind in ('rate', 'profit', 'product') and (coalesce((p_params ->> 'pct')::numeric, -1) < 0 or (p_params ->> 'pct')::numeric > 100) then raise exception 'Tỷ lệ hoa hồng phải từ 0 đến 100%%' using errcode = '22023'; end if;
  if p_kind = 'product' and nullif(p_params ->> 'category_id', '') is null then raise exception 'Chọn nhóm sản phẩm áp dụng' using errcode = '22023'; end if;
  if p_kind = 'tiered' then
    if jsonb_typeof(p_params -> 'tiers') <> 'array' or jsonb_array_length(p_params -> 'tiers') = 0 then raise exception 'Cần ít nhất một bậc hoa hồng' using errcode = '22023'; end if;
    for t in select * from jsonb_array_elements(p_params -> 'tiers') loop
      if coalesce((t ->> 'from')::numeric, -1) < 0 or coalesce((t ->> 'pct')::numeric, -1) < 0 or (t ->> 'pct')::numeric > 100 then raise exception 'Bậc hoa hồng không hợp lệ' using errcode = '22023'; end if;
    end loop;
  end if;
  if p_id is null then insert into public.commission_rules (org_id, name, kind, params, pay_condition, is_active) values (v_org, trim(p_name), p_kind, p_params, p_pay_condition, coalesce(p_active, true)) returning id into v_id;
  else update public.commission_rules set name = trim(p_name), kind = p_kind, params = p_params, pay_condition = p_pay_condition, is_active = coalesce(p_active, true) where id = p_id and org_id = v_org; end if;
  perform app.write_audit(v_org, 'opportunity.commission_rule', 'commission_rule', v_id, jsonb_build_object('name', p_name, 'kind', p_kind));
  return v_id;
end $$;

-- Tính hoa hồng cho cơ hội đã thắng (idempotent: chỉ cập nhật bản ghi còn ở trạng thái dự kiến / đủ điều kiện)
create or replace function public.generate_commissions(p_opp uuid, p_splits jsonb default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); o public.opportunities; r record; sp record; v_basis numeric; v_amt numeric; v_n int := 0; v_total numeric := 0; v_paid numeric; v_agreed numeric; v_cv numeric; v_sum numeric;
  v_ytd numeric; v_pct numeric; t jsonb; v_status text; v_elig numeric; v_profit numeric; v_splits jsonb;
begin
  if v_org is null or not app.has_permission('opportunities.view_commission') then raise exception 'Bạn không có quyền xem / tính hoa hồng' using errcode = '42501'; end if;
  select * into o from public.opportunities where id = p_opp and org_id = v_org and deleted_at is null;
  if not found or not app.can_see_opp(p_opp) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.pipeline_stages where id = o.stage_id and kind = 'won') then raise exception 'Chỉ tính hoa hồng cho cơ hội đã thắng' using errcode = '22023'; end if;
  v_splits := coalesce(p_splits, jsonb_build_array(jsonb_build_object('user', o.owner_id, 'pct', 100)));
  select coalesce(sum((x ->> 'pct')::numeric), 0) into v_sum from jsonb_array_elements(v_splits) x;
  if v_sum <> 100 then raise exception 'Tổng tỷ lệ chia hoa hồng phải bằng 100%%' using errcode = '22023'; end if;
  v_agreed := coalesce(o.agreed_value, o.expected_revenue);
  select coalesce(sum(a.net + a.fee_amount), 0) - coalesce(sum(l.unit_cost * l.quantity), 0) into v_profit from public.opportunity_products l cross join lateral app.line_calc(l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent) a where l.opportunity_id = p_opp and not l.is_optional;
  v_profit := v_profit - coalesce((select sum(amount) from public.opportunity_costs where opportunity_id = p_opp and basis = 'estimate'), 0);
  select coalesce(sum(ct.current_value) filter (where ct.status = 'active'), 0) into v_cv from public.contracts ct where ct.opportunity_id = p_opp and ct.deleted_at is null;
  select coalesce(sum(i.amount), 0) into v_paid from public.incomes i join public.projects pj on pj.id = i.project_id where pj.opportunity_id = p_opp and i.status = 'confirmed';
  for r in select * from public.commission_rules where org_id = v_org and is_active loop
    for sp in select (x ->> 'user')::uuid u, (x ->> 'pct')::numeric pct from jsonb_array_elements(v_splits) x loop
      if sp.u is null then continue; end if;
      v_basis := case r.kind when 'profit' then greatest(v_profit, 0) when 'product' then
          coalesce((select sum(a.net + a.fee_amount) from public.opportunity_products l join public.products pr on pr.id = l.product_id cross join lateral app.line_calc(l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent) a
            where l.opportunity_id = p_opp and not l.is_optional and pr.category_id = (r.params ->> 'category_id')::uuid), 0) else v_agreed end;
      if r.kind = 'tiered' then
        select coalesce(sum(coalesce(w.agreed_value, w.expected_revenue)), 0) into v_ytd from public.opportunities w join public.pipeline_stages ws on ws.id = w.stage_id and ws.kind = 'won'
          where w.org_id = v_org and w.owner_id = sp.u and w.deleted_at is null and w.closed_on >= date_trunc('year', o.closed_on) and w.closed_on <= o.closed_on;
        v_pct := 0; for t in select * from jsonb_array_elements(r.params -> 'tiers') order by (value ->> 'from')::numeric loop if v_ytd >= (t ->> 'from')::numeric then v_pct := (t ->> 'pct')::numeric; end if; end loop;
      else v_pct := coalesce((r.params ->> 'pct')::numeric, 0); end if;
      v_amt := round(v_basis * v_pct / 100 * sp.pct / 100, 2);
      v_status := case r.pay_condition when 'won' then 'eligible' when 'contract_active' then case when v_cv > 0 then 'eligible' else 'expected' end else case when v_paid > 0 then 'eligible' else 'expected' end end;
      v_elig := case v_status when 'eligible' then (case r.pay_condition when 'payment_received' then round(v_amt * least(1, v_paid / nullif(v_agreed, 0)), 2) else v_amt end) else 0 end;
      insert into public.commission_records (org_id, opportunity_id, user_id, rule_id, split_pct, basis_value, expected_amount, eligible_amount, status)
      values (v_org, p_opp, sp.u, r.id, sp.pct, v_basis, v_amt, v_elig, v_status)
      on conflict (opportunity_id, user_id, coalesce(rule_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set split_pct = excluded.split_pct, basis_value = excluded.basis_value, expected_amount = excluded.expected_amount,
        eligible_amount = excluded.eligible_amount, status = excluded.status, updated_at = now() where public.commission_records.status in ('expected', 'eligible');
      v_n := v_n + 1;
    end loop;
  end loop;
  perform app.write_audit(v_org, 'opportunity.commission_generate', 'opportunity', p_opp, jsonb_build_object('records', v_n));
  return v_n;
end $$;

create or replace function public.set_commission_status(p_id uuid, p_status text, p_paid numeric default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); c public.commission_records;
begin
  if v_org is null or not (app.has_permission('opportunities.view_commission') and app.has_permission('opportunities.approve')) then raise exception 'Bạn không có quyền duyệt / quyết toán hoa hồng' using errcode = '42501'; end if;
  select * into c from public.commission_records where id = p_id and org_id = v_org for update;
  if not found then raise exception 'Không tìm thấy hoa hồng' using errcode = 'P0002'; end if;
  if (c.status, p_status) not in (('eligible', 'approved'), ('approved', 'paid'), ('expected', 'cancelled'), ('eligible', 'cancelled'), ('approved', 'cancelled')) then raise exception 'Không chuyển hoa hồng từ "%" sang "%" được', c.status, p_status using errcode = '22023'; end if;
  if p_status = 'paid' and (coalesce(p_paid, c.eligible_amount) <= 0 or coalesce(p_paid, c.eligible_amount) > c.eligible_amount) then raise exception 'Số tiền chi trả không hợp lệ (không vượt quá hoa hồng đủ điều kiện)' using errcode = '22023'; end if;
  update public.commission_records set status = p_status, approved_by = case when p_status = 'approved' then auth.uid() else approved_by end, approved_at = case when p_status = 'approved' then now() else approved_at end,
    paid_amount = case when p_status = 'paid' then coalesce(p_paid, eligible_amount) else paid_amount end, paid_at = case when p_status = 'paid' then now() else paid_at end,
    note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note), updated_at = now() where id = p_id;
  perform app.write_audit(v_org, 'opportunity.commission_status', 'opportunity', c.opportunity_id, jsonb_build_object('from', c.status, 'to', p_status, 'amount', coalesce(p_paid, c.eligible_amount)));
end $$;

create or replace function public.commission_list(p_status text default null, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_all boolean := app.has_permission('opportunities.view_commission');
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  return jsonb_build_object('all', v_all, 'rows', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (
    select c.id, c.status, c.expected_amount, c.eligible_amount, c.paid_amount, c.split_pct, c.basis_value, c.created_at, o.code, o.name opp, pr.full_name user_name, ru.name rule
    from public.commission_records c join public.opportunities o on o.id = c.opportunity_id join public.profiles pr on pr.id = c.user_id left join public.commission_rules ru on ru.id = c.rule_id
    where c.org_id = v_org and (v_all or c.user_id = auth.uid()) and (p_status is null or c.status = p_status) order by c.created_at desc limit least(coalesce(p_limit, 100), 500)) t), '[]'::jsonb),
    'totals', (select jsonb_build_object('expected', coalesce(sum(c.expected_amount) filter (where c.status in ('expected', 'eligible', 'approved')), 0), 'eligible', coalesce(sum(c.eligible_amount) filter (where c.status in ('eligible', 'approved')), 0), 'paid', coalesce(sum(c.paid_amount), 0))
      from public.commission_records c where c.org_id = v_org and (v_all or c.user_id = auth.uid())));
end $$;

-- ---------------------------------------------------------------------
-- Cơ hội → dự án: xem trước, xác nhận, idempotent (một hợp đồng chỉ tạo một dự án)
-- ---------------------------------------------------------------------
create unique index if not exists projects_one_per_contract on public.projects(contract_id) where contract_id is not null and deleted_at is null;
create or replace function public.opportunity_project_preview(p_opp uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); o public.opportunities; c public.contracts; v_block text[] := '{}'; v_proj uuid; pl public.sales_pipelines;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  select * into o from public.opportunities where id = p_opp and org_id = v_org and deleted_at is null;
  if not found or not app.can_see_opp(p_opp) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  select * into pl from public.sales_pipelines where id = o.pipeline_id;
  select * into c from public.contracts where opportunity_id = p_opp and status = 'active' and deleted_at is null order by created_at desc limit 1;
  if c.id is null then v_block := v_block || 'Cơ hội chưa có hợp đồng đang hiệu lực — thắng cơ hội không đồng nghĩa đã được cấp ngân sách dự án'::text; end if;
  select id into v_proj from public.projects where contract_id = c.id and deleted_at is null;
  if v_proj is not null then v_block := v_block || 'Hợp đồng này đã có dự án'::text; end if;
  if not app.has_permission('projects.create') then v_block := v_block || 'Bạn không có quyền tạo dự án'::text; end if;
  return jsonb_build_object('can_create', coalesce(array_length(v_block, 1), 0) = 0, 'blockers', to_jsonb(v_block), 'existing_project', v_proj,
    'contract', case when c.id is null then null else jsonb_build_object('id', c.id, 'code', c.code, 'value', c.current_value, 'effective', c.effective_date, 'expiry', c.expiry_date) end,
    'suggested', jsonb_build_object('name', o.name, 'customer_id', o.account_id, 'contact_id', o.contact_id, 'start', c.effective_date, 'end', c.expiry_date, 'budget', c.current_value, 'scope', o.scope, 'manager_id', coalesce(
        (select m.user_id from public.opportunity_members m where m.opportunity_id = p_opp and m.role = 'project_manager' limit 1), o.owner_id),
      'members', coalesce((select jsonb_agg(distinct m.user_id) from public.opportunity_members m where m.opportunity_id = p_opp), '[]'::jsonb),
      'milestones', coalesce((select jsonb_agg(jsonb_build_object('name', 'Nghiệm thu & thanh toán', 'amount', c.current_value, 'due_date', c.expiry_date))), '[]'::jsonb),
      'tasks', case when pl.kind in ('video', 'media') then jsonb_build_array('Nghiên cứu', 'Viết kịch bản', 'Sản xuất', 'Dựng video', 'Thiết kế thumbnail', 'Kiểm tra chất lượng', 'Khách hàng phê duyệt', 'Chỉnh sửa', 'Bàn giao', 'Nghiệm thu') else '[]'::jsonb end,
      'template', case when pl.kind in ('video', 'media') then 'video' else 'standard' end));
end $$;

create or replace function public.convert_opportunity_to_project(p_opp uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); o public.opportunities; c public.contracts; v_proj uuid; v_mgr uuid; v_task text; v_sum numeric; m jsonb; v_t uuid; v_n int := 0; v_name text;
begin
  if v_org is null or not app.has_permission('projects.create') then raise exception 'Bạn không có quyền tạo dự án' using errcode = '42501'; end if;
  select * into o from public.opportunities where id = p_opp and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_opp(p_opp) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  select * into c from public.contracts where opportunity_id = p_opp and status = 'active' and deleted_at is null order by created_at desc limit 1;
  if c.id is null then raise exception 'Cơ hội chưa có hợp đồng đang hiệu lực — không tạo dự án' using errcode = '22023'; end if;
  select id into v_proj from public.projects where contract_id = c.id and deleted_at is null;
  if v_proj is not null then return jsonb_build_object('project_id', v_proj, 'already', true); end if;   -- chống tạo trùng khi xử lý lại cùng một sự kiện
  v_mgr := coalesce(nullif(p ->> 'manager_id', '')::uuid, o.owner_id);
  v_proj := public.create_project_from_contract(c.id, v_mgr);
  v_name := nullif(trim(coalesce(p ->> 'name', '')), '');
  if v_name is not null or nullif(p ->> 'start', '') is not null or nullif(p ->> 'end', '') is not null then
    update public.projects set name = coalesce(v_name, name), start_date = coalesce(nullif(p ->> 'start', '')::date, start_date), end_date = coalesce(nullif(p ->> 'end', '')::date, end_date),
      description = coalesce(nullif(trim(coalesce(p ->> 'description', '')), ''), o.scope, description) where id = v_proj;
  end if;
  if jsonb_typeof(p -> 'milestones') = 'array' and jsonb_array_length(p -> 'milestones') > 0 then
    select coalesce(sum((x ->> 'amount')::numeric), 0) into v_sum from jsonb_array_elements(p -> 'milestones') x;
    if v_sum <> c.current_value then raise exception 'Tổng các mốc thanh toán (%) phải bằng giá trị hợp đồng (%)', v_sum, c.current_value using errcode = '22023'; end if;
    delete from public.project_milestones where project_id = v_proj;
    insert into public.project_milestones (org_id, project_id, name, amount, due_date, sort_order)
      select v_org, v_proj, trim(x ->> 'name'), (x ->> 'amount')::numeric, nullif(x ->> 'due_date', '')::date, row_number() over ()::int from jsonb_array_elements(p -> 'milestones') x;
  end if;
  if jsonb_typeof(p -> 'tasks') = 'array' then
    for v_task in select jsonb_array_elements_text(p -> 'tasks') loop
      if nullif(trim(v_task), '') is null then continue; end if;
      insert into public.tasks (org_id, title, related_type, related_id, content) values (v_org, trim(v_task), 'project', v_proj, 'Tạo từ mẫu khi chuyển cơ hội ' || o.code) returning id into v_t;
      insert into public.task_assignees (org_id, task_id, user_id) values (v_org, v_t, v_mgr) on conflict do nothing; v_n := v_n + 1;
    end loop;
  end if;
  if o.contact_id is not null then insert into public.project_contacts (org_id, project_id, contact_id, role) values (v_org, v_proj, o.contact_id, 'Đầu mối phía khách') on conflict do nothing; end if;
  perform app.write_audit(v_org, 'opportunity.project_created', 'opportunity', p_opp, jsonb_build_object('project', v_proj, 'contract', c.code, 'tasks', v_n));
  return jsonb_build_object('project_id', v_proj, 'already', false, 'tasks', v_n);
end $$;

-- ---------------------------------------------------------------------
-- Tệp của cơ hội (mở rộng kho tệp dùng chung)
-- ---------------------------------------------------------------------
create or replace function public.add_crm_file(p_type text, p_entity uuid, p_kind text, p_name text, p_mime text, p_content_base64 text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_bin bytea; v_id uuid; v_name text := left(regexp_replace(trim(coalesce(p_name, '')), E'[/\\\\\r\n]', '_', 'g'), 160); v_prev public.crm_files; v_ver int := 1;
begin
  if p_type not in ('contact', 'account', 'opportunity') then raise exception 'Loại đối tượng không hợp lệ' using errcode = '22023'; end if;
  if p_kind not in ('avatar', 'business_card', 'profile', 'meeting_minutes', 'exchange', 'approval', 'other', 'brief', 'requirement', 'script', 'proposal', 'quote', 'production_plan', 'tech_doc', 'contract', 'evidence') then raise exception 'Loại tệp không hợp lệ' using errcode = '22023'; end if;
  if p_type = 'contact' and not app.can_see_contact(p_entity) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  if p_type = 'account' and not app.can_see_account(p_entity) then raise exception 'Không tìm thấy khách hàng' using errcode = 'P0002'; end if;
  if p_type = 'opportunity' and not app.can_see_opp(p_entity) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  if p_kind <> 'avatar' and not app.has_permission('crm.files') then raise exception 'Bạn không có quyền tải tài liệu lên' using errcode = '42501'; end if;
  if p_kind in ('avatar', 'business_card') and p_type <> 'contact' then raise exception 'Chỉ liên hệ có ảnh đại diện / danh thiếp' using errcode = '22023'; end if;
  if v_name = '' then raise exception 'Thiếu tên tệp' using errcode = '22023'; end if;
  begin v_bin := decode(coalesce(p_content_base64, ''), 'base64'); exception when others then raise exception 'Nội dung tệp không hợp lệ' using errcode = '22023'; end;
  if length(v_bin) = 0 then raise exception 'Tệp rỗng' using errcode = '22023'; end if;
  if length(v_bin) > 10485760 then raise exception 'Tệp tối đa 10 MB' using errcode = '22023'; end if;
  if p_kind in ('avatar', 'business_card') and length(v_bin) > 2097152 then raise exception 'Ảnh tối đa 2 MB' using errcode = '22023'; end if;
  select * into v_prev from public.crm_files where entity_type = p_type and entity_id = p_entity and kind = p_kind and name = v_name and deleted_at is null order by version desc limit 1;
  if found then v_ver := v_prev.version + 1; end if;
  insert into public.crm_files (org_id, entity_type, entity_id, kind, name, mime, size_bytes, version, replaces_file_id) values (v_org, p_type, p_entity, p_kind, v_name, coalesce(nullif(p_mime, ''), 'application/octet-stream'), length(v_bin), v_ver, v_prev.id) returning id into v_id;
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
  if (f.entity_type = 'contact' and not app.can_see_contact(f.entity_id)) or (f.entity_type = 'account' and not app.can_see_account(f.entity_id)) or (f.entity_type = 'opportunity' and not app.can_see_opp(f.entity_id)) then raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  if f.kind <> 'avatar' and not app.has_permission('crm.files') then raise exception 'Bạn không có quyền xóa tài liệu' using errcode = '42501'; end if;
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
  if (f.entity_type = 'contact' and not app.can_see_contact(f.entity_id)) or (f.entity_type = 'account' and not app.can_see_account(f.entity_id)) or (f.entity_type = 'opportunity' and not app.can_see_opp(f.entity_id)) or not app.has_permission('crm.files') then return; end if;
  perform app.write_audit(f.org_id, f.entity_type || '.file_download', f.entity_type, f.entity_id, jsonb_build_object('name', f.name, 'version', f.version));
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['forecast_view', 'take_forecast_snapshot', 'forecast_compare', 'save_forecast_adjustment', 'save_sales_target', 'delete_sales_target',
    'save_commission_rule', 'generate_commissions', 'set_commission_status', 'commission_list', 'opportunity_project_preview', 'convert_opportunity_to_project', 'add_crm_file', 'delete_crm_file', 'log_crm_file_download']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
