-- =====================================================================
-- 1021 · Contract 360 (đọc): app.contract_risk · app.contract_rows (nguồn số liệu DUY NHẤT) · danh sách · KPI · chi tiết · đối soát · điều kiện kích hoạt / hoàn thành / thanh lý
-- Các trục trạng thái được suy từ dữ liệu thật: pháp lý (legal_stage) · phê duyệt · triển khai (dự án) · nghiệm thu (contract_acceptances) · thanh toán (mốc + lịch thanh toán).
-- Giá vốn / lợi nhuận chỉ khi có contracts.view_cost.
-- =====================================================================

-- Điểm rủi ro 0–100: tổng trọng số (cấu hình) của các tín hiệu có dữ liệu chứng minh; mỗi tín hiệu nêu nguyên nhân và nguồn dữ liệu
create or replace function app.contract_risk(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.contracts; v_w jsonb; v_today date := app.today(); v_sig jsonb := '[]'::jsonb; v_score int := 0; f record; v_n int; v_warn int; v_signed int;
  v_sett jsonb;
begin
  select * into c from public.contracts where id = p_id;
  if not found then return jsonb_build_object('score', 0, 'level', 'none', 'signals', '[]'::jsonb); end if;
  select coalesce((select risk_weights from public.sales_settings where org_id = c.org_id), '{"missing_signature":25,"missing_approval":15,"obligation_overdue":15,"payment_overdue":20,"expiring":10,"not_accepted":10,"over_budget":20,"dispute":30,"margin_drop":15}'::jsonb) into v_w;
  if c.status in ('cancelled', 'liquidated', 'terminated', 'completed') then return jsonb_build_object('score', 0, 'level', 'none', 'signals', '[]'::jsonb); end if;
  select * into f from app.contract_finance(p_id);
  select count(*) into v_signed from public.contract_signatures s where s.contract_id = p_id and s.amendment_id is null and s.status <> 'rejected' and s.evidence_file_id is not null;
  v_warn := 30;
  if c.status in ('draft', 'pending') and c.legal_stage in ('pending_signature', 'signed') and v_signed < 2 then
    v_sig := v_sig || jsonb_build_object('key', 'missing_signature', 'label', 'Thiếu chữ ký có bằng chứng', 'weight', (v_w ->> 'missing_signature')::int, 'source', 'contract_signatures'); end if;
  if c.status = 'active' and v_signed < 2 then v_sig := v_sig || jsonb_build_object('key', 'missing_signature', 'label', 'Đang hiệu lực nhưng chưa đủ chữ ký có bằng chứng', 'weight', (v_w ->> 'missing_signature')::int, 'source', 'contract_signatures'); end if;
  if c.status = 'draft' and c.legal_stage = 'approval' and exists (select 1 from public.contract_approvals a where a.contract_id = p_id and a.status = 'pending' and a.requested_at < now() - interval '3 days') then
    v_sig := v_sig || jsonb_build_object('key', 'missing_approval', 'label', 'Phê duyệt chờ quá 3 ngày', 'weight', (v_w ->> 'missing_approval')::int, 'source', 'contract_approvals'); end if;
  select count(*) into v_n from public.contract_obligations o where o.contract_id = p_id and o.status in ('open', 'in_progress') and o.due_date < v_today;
  if v_n > 0 then v_sig := v_sig || jsonb_build_object('key', 'obligation_overdue', 'label', v_n || ' nghĩa vụ quá hạn', 'weight', (v_w ->> 'obligation_overdue')::int, 'source', 'contract_obligations'); end if;
  select count(*) into v_n from (select 1 from public.contract_payment_lines l where l.contract_id = p_id and l.status in ('planned', 'due', 'invoiced') and l.due_date < v_today
    union all select 1 from public.project_milestones m join public.projects pj on pj.id = m.project_id where pj.contract_id = p_id and pj.deleted_at is null and m.payment <> 'paid' and m.due_date < v_today) x;
  if v_n > 0 then v_sig := v_sig || jsonb_build_object('key', 'payment_overdue', 'label', v_n || ' khoản thanh toán quá hạn', 'weight', (v_w ->> 'payment_overdue')::int, 'source', 'contract_payment_lines · project_milestones'); end if;
  if c.status = 'active' and c.expiry_date is not null and c.expiry_date between v_today and v_today + v_warn then
    v_sig := v_sig || jsonb_build_object('key', 'expiring', 'label', 'Sắp hết hạn (' || to_char(c.expiry_date, 'DD/MM/YYYY') || ')', 'weight', (v_w ->> 'expiring')::int, 'source', 'contracts.expiry_date');
    if app.contract_accepted_value(p_id) < c.current_value then v_sig := v_sig || jsonb_build_object('key', 'not_accepted', 'label', 'Sắp hết hạn nhưng chưa nghiệm thu đủ', 'weight', (v_w ->> 'not_accepted')::int, 'source', 'contract_acceptances'); end if;
  end if;
  if f.budget_cost > 0 and f.cost > f.budget_cost then v_sig := v_sig || jsonb_build_object('key', 'over_budget', 'label', 'Chi phí thực tế vượt ngân sách dự án', 'weight', (v_w ->> 'over_budget')::int, 'source', 'project_financials'); end if;
  if f.budget_cost > 0 and c.current_value > 0 and ((c.current_value - greatest(f.cost, f.budget_cost)) / c.current_value * 100) < ((c.current_value - f.budget_cost) / c.current_value * 100) - 10 then
    v_sig := v_sig || jsonb_build_object('key', 'margin_drop', 'label', 'Lợi nhuận dự kiến suy giảm hơn 10 điểm so với kế hoạch', 'weight', (v_w ->> 'margin_drop')::int, 'source', 'project_financials'); end if;
  if c.status = 'disputed' then v_sig := v_sig || jsonb_build_object('key', 'dispute', 'label', 'Đang tranh chấp', 'weight', (v_w ->> 'dispute')::int, 'source', 'contracts.status'); end if;
  select coalesce(sum((x ->> 'weight')::int), 0) into v_score from jsonb_array_elements(v_sig) x;
  v_score := least(v_score, 100);
  return jsonb_build_object('score', v_score, 'level', case when jsonb_array_length(v_sig) = 0 then 'none' when v_score >= 50 then 'high' when v_score >= 25 then 'medium' else 'low' end, 'signals', v_sig);
end $$;
revoke all on function app.contract_risk(uuid) from public, anon, authenticated;

create or replace function app.contract_rows(p_ids uuid[] default null)
returns table (id uuid, code text, status text, legal_stage text, approval_state text, delivery_state text, acceptance_state text, payment_state text, version int, quote_id uuid, quote_code text,
  opportunity_id uuid, opp_code text, opp_name text, account_id uuid, account_name text, owner_id uuid, owner_name text, dept_id uuid, dept_name text, initial_value numeric, amendment_value numeric, current_value numeric,
  accepted_value numeric, invoiced_value numeric, paid_value numeric, receivable numeric, cost numeric, budget_cost numeric, planned_profit numeric, actual_profit numeric, effective_date date, expiry_date date, days_to_expiry int,
  expiring boolean, expired boolean, risk_score int, risk_level text, obligations_open int, obligations_overdue int, amendments_count int, signatures_ok int, has_project boolean, project_id uuid, order_count int,
  created_at timestamptz, updated_at timestamptz, activated_at timestamptz, renewal_of uuid, line_count int)
language sql stable security definer set search_path = '' as $$
  with cfg as (select app.today() today, app.has_permission('contracts.view_cost') cost_ok, coalesce((select (contract_expiry_days)[array_length(contract_expiry_days, 1)] from public.sales_settings where org_id = app.current_org_id()), 90) warn)
  select c.id, c.code, c.status::text, c.legal_stage,
    case when ap.n is null or ap.n = 0 then 'none' when ap.rej > 0 then 'rejected' when ap.pend > 0 then 'pending' else 'approved' end,
    case when pj.n = 0 and (select count(*) from public.orders x where x.contract_id = c.id and x.deleted_at is null) = 0 then 'not_started' when pj.done = pj.n and pj.n > 0 then 'completed' else 'in_progress' end,
    case when coalesce(ac.v, 0) <= 0 then 'none' when ac.v >= c.current_value then 'full' else 'partial' end,
    case when coalesce(f.milestone_total, 0) = 0 and coalesce(pl.total, 0) = 0 then 'none' when pl.overdue > 0 or f.overdue_ms > 0 then 'overdue' when f.paid >= greatest(c.current_value, 0.01) or (pl.n > 0 and pl.paid_n = pl.n) then 'paid' when f.paid > 0 or pl.paid_n > 0 then 'partial' else 'unpaid' end,
    c.version, q.id, q.code, o.id, o.code, o.name, a.id, a.name, own.id, own.full_name, dp.id, dp.name,
    c.initial_value, c.current_value - c.initial_value, c.current_value, coalesce(ac.v, 0), coalesce(f.invoiced, 0), coalesce(f.paid, 0), coalesce(f.receivable, 0),
    case when cfg.cost_ok then f.cost end, case when cfg.cost_ok then f.budget_cost end,
    case when cfg.cost_ok and f.budget_cost > 0 then c.current_value - f.budget_cost end, case when cfg.cost_ok and f.has_proj then f.revenue - f.cost end,
    c.effective_date, c.expiry_date, case when c.expiry_date is not null then c.expiry_date - cfg.today end,
    (c.status = 'active' and c.expiry_date is not null and c.expiry_date >= cfg.today and c.expiry_date <= cfg.today + cfg.warn), (c.status = 'expired' or (c.status = 'active' and c.expiry_date is not null and c.expiry_date < cfg.today)),
    (rk ->> 'score')::int, rk ->> 'level', coalesce(ob.n, 0), coalesce(ob.od, 0), coalesce(am.n, 0), coalesce(sg.n, 0), pj.n > 0, pj.first_id, (select count(*)::int from public.orders x where x.contract_id = c.id and x.deleted_at is null),
    c.created_at, c.updated_at, c.activated_at, c.renewal_of, (select count(*)::int from public.contract_items i where i.contract_id = c.id)
  from public.contracts c cross join cfg
  join public.opportunities o on o.id = c.opportunity_id join public.accounts a on a.id = o.account_id
  left join public.quotes q on q.id = c.quote_id left join public.profiles own on own.id = o.owner_id left join public.departments dp on dp.id = own.department_id
  left join lateral (select count(*)::int n, count(*) filter (where x.status = 'pending')::int pend, count(*) filter (where x.status = 'rejected')::int rej from public.contract_approvals x
    where x.contract_id = c.id and x.status <> 'cancelled' and x.requested_at = (select max(y.requested_at) from public.contract_approvals y where y.contract_id = c.id and y.status <> 'cancelled')) ap on true
  left join lateral (select count(*)::int n, count(*) filter (where pr.stage in ('completed'))::int done, (array_agg(pr.id order by pr.created_at))[1] first_id from public.projects pr where pr.contract_id = c.id and pr.deleted_at is null) pj on true
  left join lateral (select sum(value) filter (where status = 'accepted') v from public.contract_acceptances x where x.contract_id = c.id) ac on true
  left join lateral (select ff.*, exists (select 1 from public.projects pr where pr.contract_id = c.id and pr.deleted_at is null) has_proj,
      (select count(*)::int from public.project_milestones m join public.projects pr on pr.id = m.project_id where pr.contract_id = c.id and pr.deleted_at is null and m.payment <> 'paid' and m.due_date < cfg.today) overdue_ms from app.contract_finance(c.id) ff) f on true
  left join lateral (select count(*)::int n, coalesce(sum(amount), 0) total, count(*) filter (where status = 'paid')::int paid_n, count(*) filter (where status in ('planned', 'due', 'invoiced') and due_date < cfg.today)::int overdue from public.contract_payment_lines x where x.contract_id = c.id and x.status <> 'cancelled') pl on true
  left join lateral (select count(*)::int n, count(*) filter (where due_date < cfg.today)::int od from public.contract_obligations x where x.contract_id = c.id and x.status in ('open', 'in_progress')) ob on true
  left join lateral (select count(*)::int n from public.contract_amendments x where x.contract_id = c.id and x.status not in ('cancelled', 'rejected')) am on true
  left join lateral (select count(*)::int n from public.contract_signatures x where x.contract_id = c.id and x.amendment_id is null and x.status <> 'rejected' and x.evidence_file_id is not null) sg on true
  cross join lateral app.contract_risk(c.id) rk
  where c.org_id = app.current_org_id() and c.deleted_at is null and app.can_crm(false) and (app.has_permission('crm.view_all') or app.can_see_opp(c.opportunity_id)) and (p_ids is null or c.id = any (p_ids))
$$;
revoke all on function app.contract_rows(uuid[]) from public, anon, authenticated;

create or replace function public.contract_list(p_q text default null, p_view text default null, p_f jsonb default '{}'::jsonb, p_mode text default 'and', p_sort text default 'created', p_dir text default 'desc',
  p_limit int default 20, p_offset int default 0, p_ids uuid[] default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_q text := nullif(trim(coalesce(p_q, '')), ''); v_like text; v_view text; v_adv text[] := '{}'; v_f jsonb := coalesce(p_f, '{}'::jsonb); v_order text; v_tmp text; v_res jsonb;
  v_lim int := least(greatest(coalesce(p_limit, 20), 1), 5000); v_off int := greatest(coalesce(p_offset, 0), 0); v_cost boolean := app.has_permission('contracts.view_cost'); v_arr text[];
  v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then ' asc nulls last' else ' desc nulls last' end;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem hợp đồng' using errcode = '42501'; end if;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(app.unaccent_vi(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_order := (case p_sort when 'code' then 'f.code' when 'account' then 'f.account_name' when 'opportunity' then 'f.opp_name' when 'owner' then 'f.owner_name' when 'status' then 'f.status' when 'value' then 'f.current_value' when 'accepted' then 'f.accepted_value'
    when 'receivable' then 'f.receivable' when 'effective' then 'f.effective_date' when 'expiry' then 'f.expiry_date' when 'risk' then 'f.risk_score' when 'profit' then (case when v_cost then 'f.planned_profit' else 'f.created_at' end) else 'f.created_at' end) || v_dir || ', f.created_at desc, f.id';
  v_view := case coalesce(p_view, '')
    when 'draft' then $c$(f.status = 'draft' and f.approval_state <> 'pending' and f.legal_stage <> 'pending_signature')$c$ when 'pending_approval' then $c$(f.status = 'draft' and f.approval_state = 'pending')$c$
    when 'pending_signature' then $c$(f.status = 'draft' and f.legal_stage = 'pending_signature')$c$ when 'pending_effective' then $c$f.status = 'pending'$c$ when 'active' then $c$f.status = 'active'$c$
    when 'expiring' then 'f.expiring' when 'expired' then 'f.expired' when 'pending_acceptance' then $c$(f.status = 'active' and f.acceptance_state <> 'full')$c$ when 'completed' then $c$f.status = 'completed'$c$ when 'liquidated' then $c$f.status = 'liquidated'$c$
    when 'at_risk' then $c$f.risk_level in ('medium', 'high')$c$ when 'mine' then format('f.owner_id = %L::uuid', auth.uid()) else 'true' end;
  if jsonb_typeof(v_f -> 'status') = 'array' and jsonb_array_length(v_f -> 'status') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'status') x where x ~ '^[a-z_]{3,20}$');
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.status = any (%L::text[])', v_arr); end if;
  end if;
  if nullif(v_f ->> 'legal_stage', '') ~ '^[a-z_]{3,20}$' then v_adv := v_adv || format('f.legal_stage = %L', v_f ->> 'legal_stage'); end if;
  if nullif(v_f ->> 'approval', '') in ('none', 'pending', 'approved', 'rejected') then v_adv := v_adv || format('f.approval_state = %L', v_f ->> 'approval'); end if;
  if nullif(v_f ->> 'delivery', '') in ('not_started', 'in_progress', 'completed') then v_adv := v_adv || format('f.delivery_state = %L', v_f ->> 'delivery'); end if;
  if nullif(v_f ->> 'acceptance', '') in ('none', 'partial', 'full') then v_adv := v_adv || format('f.acceptance_state = %L', v_f ->> 'acceptance'); end if;
  if nullif(v_f ->> 'payment', '') in ('none', 'unpaid', 'partial', 'paid', 'overdue') then v_adv := v_adv || format('f.payment_state = %L', v_f ->> 'payment'); end if;
  if nullif(v_f ->> 'risk', '') in ('none', 'low', 'medium', 'high') then v_adv := v_adv || format('f.risk_level = %L', v_f ->> 'risk'); end if;
  if nullif(v_f ->> 'owner', '') is not null then v_adv := v_adv || format('f.owner_id = %L::uuid', v_f ->> 'owner'); end if;
  if nullif(v_f ->> 'dept', '') is not null then v_adv := v_adv || format('f.dept_id = %L::uuid', v_f ->> 'dept'); end if;
  if nullif(v_f ->> 'account', '') is not null then v_adv := v_adv || format('f.account_id = %L::uuid', v_f ->> 'account'); end if;
  if nullif(v_f ->> 'value_min', '') is not null then v_adv := v_adv || format('f.current_value >= %L::numeric', v_f ->> 'value_min'); end if;
  if nullif(v_f ->> 'value_max', '') is not null then v_adv := v_adv || format('f.current_value <= %L::numeric', v_f ->> 'value_max'); end if;
  if nullif(v_f ->> 'effective_from', '') is not null then v_adv := v_adv || format('f.effective_date >= %L::date', v_f ->> 'effective_from'); end if;
  if nullif(v_f ->> 'effective_to', '') is not null then v_adv := v_adv || format('f.effective_date <= %L::date', v_f ->> 'effective_to'); end if;
  if nullif(v_f ->> 'expiry_from', '') is not null then v_adv := v_adv || format('f.expiry_date >= %L::date', v_f ->> 'expiry_from'); end if;
  if nullif(v_f ->> 'expiry_to', '') is not null then v_adv := v_adv || format('f.expiry_date <= %L::date', v_f ->> 'expiry_to'); end if;
  if nullif(v_f ->> 'created_from', '') is not null then v_adv := v_adv || format('f.created_at::date >= %L::date', v_f ->> 'created_from'); end if;
  if nullif(v_f ->> 'created_to', '') is not null then v_adv := v_adv || format('f.created_at::date <= %L::date', v_f ->> 'created_to'); end if;
  v_tmp := case when coalesce(array_length(v_adv, 1), 0) = 0 then 'true' else '(' || array_to_string(v_adv, case when lower(coalesce(p_mode, 'and')) = 'or' then ' or ' else ' and ' end) || ')' end;
  execute format($f$
    with r as materialized (select * from app.contract_rows($1)),
    f as (select f.* from r as f where (%s) and %s and ($2::text is null or app.unaccent_vi(f.code || ' ' || coalesce(f.quote_code, '') || ' ' || f.opp_name || ' ' || f.account_name || ' ' || coalesce(f.owner_name, '')) like $2))
    select jsonb_build_object('total', (select count(*) from f), 'sums', (select jsonb_build_object('value', coalesce(sum(f.current_value), 0), 'receivable', coalesce(sum(f.receivable), 0)) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(t)) from (select f.* from f order by %s limit $3 offset $4) t), '[]'::jsonb),
      'counts', (select jsonb_build_object('all', count(*), 'draft', count(*) filter (where f.status = 'draft' and f.approval_state <> 'pending' and f.legal_stage <> 'pending_signature'), 'pending_approval', count(*) filter (where f.status = 'draft' and f.approval_state = 'pending'),
        'pending_signature', count(*) filter (where f.status = 'draft' and f.legal_stage = 'pending_signature'), 'pending_effective', count(*) filter (where f.status = 'pending'), 'active', count(*) filter (where f.status = 'active'),
        'expiring', count(*) filter (where f.expiring), 'expired', count(*) filter (where f.expired), 'pending_acceptance', count(*) filter (where f.status = 'active' and f.acceptance_state <> 'full'), 'completed', count(*) filter (where f.status = 'completed'),
        'liquidated', count(*) filter (where f.status = 'liquidated'), 'at_risk', count(*) filter (where f.risk_level in ('medium', 'high')), 'mine', count(*) filter (where f.owner_id = %L::uuid)) from f))
  $f$, v_tmp, v_view, v_order, auth.uid()) into v_res using p_ids, v_like, v_lim, v_off;
  return v_res;
end $$;

create or replace function public.contract_kpis(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_from date := coalesce(p_from, date_trunc('month', app.today())::date); v_to date := coalesce(p_to, app.today()); v_cost boolean := app.has_permission('contracts.view_cost'); v_fin boolean := app.has_permission('sales.view_finance'); v_res jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem hợp đồng' using errcode = '42501'; end if;
  with r as materialized (select * from app.contract_rows(null) where status <> 'cancelled')
  select jsonb_build_object('from', v_from, 'to', v_to, 'cost_ok', v_cost, 'fin_ok', v_fin,
    'total', (select count(*) from r), 'total_value', (select coalesce(sum(current_value), 0) from r where status not in ('draft', 'terminated')),
    'new', (select count(*) from r where created_at::date between v_from and v_to), 'pending_approval', (select count(*) from r where status = 'draft' and approval_state = 'pending'),
    'pending_signature', (select count(*) from r where status = 'draft' and legal_stage = 'pending_signature'), 'pending_effective', (select count(*) from r where status = 'pending'),
    'active', (select count(*) from r where status = 'active'), 'expiring', (select count(*) from r where expiring), 'expired', (select count(*) from r where expired),
    'pending_acceptance', (select count(*) from r where status = 'active' and acceptance_state <> 'full'), 'completed', (select count(*) from r where status = 'completed'), 'liquidated', (select count(*) from r where status = 'liquidated'),
    'at_risk', (select count(*) from r where risk_level in ('medium', 'high')), 'amendment_value', (select coalesce(sum(amendment_value), 0) from r where status not in ('draft', 'terminated')),
    'accepted_value', (select coalesce(sum(accepted_value), 0) from r), 'invoiced_value', case when v_fin then (select coalesce(sum(invoiced_value), 0) from r) end, 'paid', case when v_fin then (select coalesce(sum(paid_value), 0) from r) end,
    'receivable', case when v_fin then (select coalesce(sum(receivable), 0) from r) end,
    'planned_profit', case when v_cost then (select sum(planned_profit) from r where planned_profit is not null and status in ('active', 'completed', 'expired')) end,
    'actual_profit', case when v_cost then (select sum(actual_profit) from r where actual_profit is not null) end) into v_res;
  return v_res;
end $$;

-- Điều kiện kích hoạt / hoàn thành / thanh lý (hiển thị rõ điều kiện chưa đạt)
create or replace function app.contract_checks(p_id uuid, p_step text) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare c public.contracts; v_out text[] := '{}'; v_sig int; v_cust int; v_comp int; v_req jsonb; f record; v_deposit_ok boolean; v_today date := app.today(); v_n int;
begin
  select * into c from public.contracts where id = p_id;
  if not found then return array['Không tìm thấy hợp đồng']; end if;
  select * into f from app.contract_finance(p_id);
  if p_step = 'activate' then
    if c.status not in ('draft', 'pending') then v_out := v_out || ('Hợp đồng đang ở trạng thái "' || c.status || '"')::text; end if;
    select count(*) filter (where party = 'customer'), count(*) filter (where party = 'company') into v_cust, v_comp from public.contract_signatures where contract_id = p_id and amendment_id is null and status = 'verified' and evidence_file_id is not null;
    if v_cust = 0 then v_out := v_out || 'Chưa có chữ ký khách hàng được xác minh kèm tài liệu'::text; end if;
    if v_comp = 0 then v_out := v_out || 'Chưa có chữ ký công ty được xác minh kèm tài liệu'::text; end if;
    if not exists (select 1 from public.contract_approvals a where a.contract_id = p_id and a.status = 'approved') or exists (select 1 from public.contract_approvals a where a.contract_id = p_id and a.status = 'pending') then v_out := v_out || 'Phê duyệt chưa hoàn tất'::text;
    elsif exists (select 1 from public.contract_approvals a where a.contract_id = p_id and a.status = 'approved' and a.fingerprint is distinct from app.contract_fingerprint(p_id)) then v_out := v_out || 'Nội dung đã đổi sau khi duyệt — cần duyệt lại'::text; end if;
    if c.legal_reviewed_at is null then v_out := v_out || 'Pháp chế chưa xác nhận kiểm tra'::text; end if;
    if c.effective_date is not null and c.effective_date > v_today then v_out := v_out || ('Chưa đến ngày hiệu lực (' || to_char(c.effective_date, 'DD/MM/YYYY') || ')')::text; end if;
    if nullif(trim(coalesce(c.customer_legal_name, '')), '') is null or nullif(trim(coalesce(c.customer_address, '')), '') is null or nullif(trim(coalesce(c.customer_rep_name, '')), '') is null then v_out := v_out || 'Thiếu thông tin pháp lý của khách hàng (tên pháp lý, địa chỉ, người đại diện)'::text; end if;
    if not exists (select 1 from public.contract_items where contract_id = p_id) then v_out := v_out || 'Hợp đồng chưa có dòng sản phẩm / dịch vụ'::text; end if;
    if c.deposit_required then
      select exists (select 1 from public.contract_payment_lines l where l.contract_id = p_id and l.trigger = 'on_signing' and l.status = 'paid' and l.paid_amount > 0) into v_deposit_ok;
      if not v_deposit_ok then v_out := v_out || 'Chưa ghi nhận đã nhận đặt cọc theo yêu cầu của hợp đồng'::text; end if;
    end if;
  elsif p_step = 'sign' then
    if c.legal_stage not in ('pending_signature', 'signed') then v_out := v_out || 'Hợp đồng chưa ở giai đoạn chờ ký (cần phê duyệt xong)'::text; end if;
  elsif p_step = 'complete' then
    if c.status <> 'active' then v_out := v_out || 'Chỉ hoàn thành hợp đồng đang hiệu lực'::text; end if;
    if app.contract_accepted_value(p_id) < c.current_value then v_out := v_out || 'Chưa nghiệm thu đủ giá trị hợp đồng'::text; end if;
    select count(*) into v_n from public.contract_obligations where contract_id = p_id and status in ('open', 'in_progress'); if v_n > 0 then v_out := v_out || (v_n || ' nghĩa vụ chưa hoàn thành')::text; end if;
  elsif p_step = 'liquidate' then
    if c.status not in ('completed', 'expired', 'active') then v_out := v_out || 'Chỉ thanh lý hợp đồng đã hoàn thành / hết hạn / đang hiệu lực'::text; end if;
    select count(*) into v_n from public.contract_obligations where contract_id = p_id and status in ('open', 'in_progress'); if v_n > 0 then v_out := v_out || (v_n || ' nghĩa vụ còn lại')::text; end if;
    if f.receivable > 0 then v_out := v_out || 'Còn công nợ phải thu đã nghiệm thu chưa thanh toán'::text; end if;
    if exists (select 1 from public.contract_payment_lines l where l.contract_id = p_id and l.status in ('planned', 'due', 'invoiced')) then v_out := v_out || 'Còn đợt thanh toán chưa hoàn tất'::text; end if;
    if app.contract_accepted_value(p_id) < c.current_value then v_out := v_out || 'Chưa nghiệm thu đủ giá trị hợp đồng'::text; end if;
    if c.warranty_months is not null and c.warranty_months > 0 and c.activated_at is not null and (c.activated_at::date + (c.warranty_months * 30)) > v_today then v_out := v_out || ('Còn trong thời hạn bảo hành đến ' || to_char(c.activated_at::date + (c.warranty_months * 30), 'DD/MM/YYYY'))::text; end if;
  elsif p_step = 'submit' then
    if c.status <> 'draft' then v_out := v_out || 'Chỉ gửi duyệt hợp đồng nháp'::text; end if;
    if not exists (select 1 from public.contract_items where contract_id = p_id) then v_out := v_out || 'Hợp đồng chưa có dòng sản phẩm / dịch vụ'::text; end if;
    if nullif(trim(coalesce(c.customer_legal_name, '')), '') is null or nullif(trim(coalesce(c.customer_address, '')), '') is null or nullif(trim(coalesce(c.customer_rep_name, '')), '') is null then v_out := v_out || 'Thiếu thông tin pháp lý của khách hàng'::text; end if;
    if c.effective_date is null or c.expiry_date is null then v_out := v_out || 'Chưa có ngày hiệu lực / hết hạn'::text; end if;
    if exists (select 1 from public.contract_payment_lines where contract_id = p_id and status <> 'cancelled') and (select sum(amount) from public.contract_payment_lines where contract_id = p_id and status <> 'cancelled') <> c.initial_value then
      v_out := v_out || 'Lịch thanh toán chưa khớp giá trị hợp đồng'::text; end if;
    if c.legal_reviewed_at is null and c.legal_stage in ('draft', 'drafting') then v_out := v_out || 'Chuyển pháp chế kiểm tra trước khi gửi duyệt'::text; end if;
  end if;
  return v_out;
end $$;
revoke all on function app.contract_checks(uuid, text) from public, anon, authenticated;

create or replace function app.contract_approval_default() returns jsonb language sql immutable as $$
  select '[{"level":1,"step":"business","perm":"contracts.approve","label":"Kinh doanh","always":true},{"level":2,"step":"production","perm":"orders.manage","label":"Quản lý sản xuất","always":true},{"level":3,"step":"legal","perm":"contracts.legal","label":"Pháp chế","always":true},{"level":4,"step":"finance","perm":"contracts.approve_finance","label":"Tài chính","total_above":200000000,"changed_terms":true},{"level":5,"step":"executive","perm":"contracts.approve_exec","label":"Giám đốc / Ban giám đốc","total_above":1000000000}]'::jsonb
$$;
revoke all on function app.contract_approval_default() from public, anon, authenticated;
-- Cấp phê duyệt cần thiết: bước "always" luôn cần; còn lại theo giá trị / thay đổi điều khoản so với báo giá nguồn
create or replace function app.contract_required_steps(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.contracts; q public.quotes; v_cfg jsonb; lv jsonb; v_out jsonb := '[]'::jsonb; v_reasons text[]; v_changed boolean := false;
begin
  select * into c from public.contracts where id = p_id;
  select * into q from public.quotes where id = c.quote_id;
  select coalesce((select contract_approval from public.sales_settings where org_id = c.org_id), app.contract_approval_default()) into v_cfg;
  if v_cfg is null then return v_out; end if;
  if q.id is not null then
    v_changed := c.initial_value is distinct from q.total or c.payment_terms is distinct from q.payment_terms or c.scope_of_work is distinct from q.scope_of_work or c.acceptance_criteria is distinct from q.acceptance_criteria
      or c.delivery_days is distinct from q.delivery_days;
  end if;
  for lv in select * from jsonb_array_elements(v_cfg) order by (value ->> 'level')::int loop
    v_reasons := '{}';
    if coalesce((lv ->> 'always')::boolean, false) then v_reasons := v_reasons || 'Bắt buộc theo quy trình'::text; end if;
    if lv ? 'total_above' and c.initial_value > (lv ->> 'total_above')::numeric then v_reasons := v_reasons || ('Giá trị vượt ' || to_char((lv ->> 'total_above')::numeric, 'FM999G999G999G999') || ' ₫')::text; end if;
    if coalesce((lv ->> 'changed_terms')::boolean, false) and v_changed then v_reasons := v_reasons || 'Điều khoản / giá trị khác báo giá nguồn'::text; end if;
    if array_length(v_reasons, 1) > 0 then v_out := v_out || jsonb_build_object('level', (lv ->> 'level')::int, 'step', lv ->> 'step', 'perm', lv ->> 'perm', 'label', lv ->> 'label', 'reasons', to_jsonb(v_reasons)); end if;
  end loop;
  return v_out;
end $$;
revoke all on function app.contract_required_steps(uuid) from public, anon, authenticated;

-- Chi tiết hợp đồng (Contract 360)
create or replace function public.contract_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); c public.contracts; v_cost boolean := app.has_permission('contracts.view_cost'); v_fin boolean := app.has_permission('sales.view_finance'); v_write boolean := app.can_crm(true);
  o public.opportunities; a public.accounts; v_pend public.contract_approvals; v_can_decide boolean := false; f record; v_row jsonb; v_status text;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem hợp đồng' using errcode = '42501'; end if;
  select * into c from public.contracts where id = p_id and org_id = v_org and deleted_at is null;
  if not found or not app.can_see_contract(p_id) then return null; end if;
  select * into o from public.opportunities where id = c.opportunity_id; select * into a from public.accounts where id = o.account_id; select * into f from app.contract_finance(p_id);
  select to_jsonb(r) into v_row from app.contract_rows(array[p_id]) r; v_status := c.status::text;
  select * into v_pend from public.contract_approvals where contract_id = c.id and status = 'pending' order by level limit 1;
  if v_pend.id is not null then v_can_decide := app.has_permission(v_pend.perm) and (v_pend.requested_by is distinct from auth.uid() or app.has_permission('contracts.approve_exec')); end if; -- người gửi không tự duyệt (trừ quyền giám đốc)
  return jsonb_build_object('row', v_row, 'cost_ok', v_cost, 'fin_ok', v_fin,
    'c', jsonb_build_object('stamp', c.updated_at, 'customer_legal_name', c.customer_legal_name, 'customer_tax_code', c.customer_tax_code, 'customer_address', c.customer_address, 'customer_rep_name', c.customer_rep_name, 'customer_rep_title', c.customer_rep_title,
      'customer_authorized_by', c.customer_authorized_by, 'company_rep_title', c.company_rep_title, 'company_authorized_by', c.company_authorized_by, 'company_signed_by_id', c.company_signed_by_id,
      'scope_of_work', c.scope_of_work, 'acceptance_criteria', c.acceptance_criteria, 'payment_terms', c.payment_terms, 'delivery_days', c.delivery_days, 'warranty_months', c.warranty_months, 'ip_terms', c.ip_terms, 'termination_terms', c.termination_terms,
      'confidentiality_terms', c.confidentiality_terms, 'deposit_required', c.deposit_required, 'deposit_percent', c.deposit_percent, 'revision_limit', c.revision_limit, 'note', c.note, 'internal_note', case when v_cost then c.internal_note end,
      'legal_reviewed_at', c.legal_reviewed_at, 'legal_note', c.legal_note, 'duration_months', c.duration_months, 'activated_at', c.activated_at, 'completed_at', c.completed_at, 'liquidated_at', c.liquidated_at, 'terminated_at', c.terminated_at,
      'termination_reason', c.termination_reason, 'suspended_reason', c.suspended_reason, 'dispute_note', c.dispute_note, 'renewal_of', c.renewal_of, 'template_id', c.template_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'position', i.position, 'product_id', i.product_id, 'description', i.description, 'unit', i.unit, 'quantity', i.quantity, 'unit_price', i.unit_price, 'discount_percent', i.discount_percent,
        'fee_percent', i.fee_percent, 'tax_percent', i.tax_percent, 'amount', i.amount, 'unit_cost', case when v_cost then i.unit_cost end, 'scope_note', i.scope_note, 'accepted_quantity', (select coalesce(sum(x.quantity) filter (where x.status = 'accepted'), 0) from public.contract_acceptances x where x.contract_item_id = i.id),
        'allocated_quantity', (select coalesce(sum(x.quantity), 0) from public.order_items x join public.orders ox on ox.id = x.order_id where x.contract_item_id = i.id and x.status <> 'cancelled' and ox.status <> 'cancelled' and ox.deleted_at is null)) order by i.position)
      from public.contract_items i where i.contract_id = c.id), '[]'::jsonb),
    'payment_lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'position', l.position, 'label', l.label, 'percent', l.percent, 'amount', l.amount, 'trigger', l.trigger, 'due_date', l.due_date, 'due_days', l.due_days, 'status', l.status, 'invoice_no', l.invoice_no,
        'invoiced_on', l.invoiced_on, 'paid_on', l.paid_on, 'paid_amount', l.paid_amount, 'milestone_id', l.milestone_id, 'note', l.note, 'overdue', l.status in ('planned', 'due', 'invoiced') and l.due_date < app.today()) order by l.position) from public.contract_payment_lines l where l.contract_id = c.id and l.status <> 'cancelled'), '[]'::jsonb),
    'amendments', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'no', m.no, 'kind', m.kind, 'title', m.title, 'description', m.description, 'delta_value', m.delta_value, 'new_expiry', m.new_expiry, 'status', m.status, 'effective_date', m.effective_date, 'signed_on', m.signed_on, 'signed_by_name', m.signed_by_name, 'evidence_file_id', m.evidence_file_id, 'item_changes', m.item_changes, 'created_at', m.created_at) order by m.no)
      from public.contract_amendments m where m.contract_id = c.id), '[]'::jsonb),
    'signatures', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'party', s.party, 'signer_name', s.signer_name, 'signer_title', s.signer_title, 'signed_on', s.signed_on, 'method', s.method, 'provider_ref', s.provider_ref, 'status', s.status, 'evidence_file_id', s.evidence_file_id, 'verified_at', s.verified_at,
        'verified_by', pr.full_name, 'amendment_id', s.amendment_id, 'file_hash', s.file_hash) order by s.recorded_at) from public.contract_signatures s left join public.profiles pr on pr.id = s.verified_by where s.contract_id = c.id), '[]'::jsonb),
    'approvals', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'level', x.level, 'step', x.step, 'label', x.label, 'perm', x.perm, 'status', x.status, 'reasons', x.reasons, 'requested_at', x.requested_at, 'decided_at', x.decided_at, 'decided_by', pr.full_name, 'comment', x.comment, 'fingerprint_ok', x.fingerprint is not distinct from app.contract_fingerprint(c.id)) order by x.requested_at, x.level)
      from public.contract_approvals x left join public.profiles pr on pr.id = x.decided_by where x.contract_id = c.id), '[]'::jsonb),
    'required_steps', case when v_status = 'draft' then app.contract_required_steps(c.id) else '[]'::jsonb end,
    'obligations', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'source_clause', b.source_clause, 'party', b.party, 'owner_id', b.owner_id, 'owner_name', pr.full_name, 'kind', b.kind, 'title', b.title, 'description', b.description, 'due_date', b.due_date, 'priority', b.priority, 'status', b.status,
        'evidence_file_id', b.evidence_file_id, 'confirmed_at', b.confirmed_at, 'task_id', b.task_id, 'overdue', b.status in ('open', 'in_progress') and b.due_date < app.today()) order by b.due_date nulls last, b.created_at)
      from public.contract_obligations b left join public.profiles pr on pr.id = b.owner_id where b.contract_id = c.id), '[]'::jsonb),
    'acceptances', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'contract_item_id', x.contract_item_id, 'order_item_id', x.order_item_id, 'scope', x.scope, 'subject', x.subject, 'quantity', x.quantity, 'value', x.value, 'status', x.status, 'accepted_on', x.accepted_on, 'confirmed_by_name', x.confirmed_by_name,
        'minutes_file_id', x.minutes_file_id, 'note', x.note, 'recorded_at', x.recorded_at) order by x.accepted_on desc, x.recorded_at desc) from public.contract_acceptances x where x.contract_id = c.id), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'status', x.status, 'total', x.total)) from public.orders x where x.contract_id = c.id and x.deleted_at is null), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'stage', p.stage, 'progress', p.progress, 'start_date', p.start_date, 'end_date', p.end_date)) from public.projects p where p.contract_id = c.id and p.deleted_at is null), '[]'::jsonb),
    'milestones', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'project_id', m.project_id, 'name', m.name, 'amount', m.amount, 'due_date', m.due_date, 'acceptance', m.acceptance, 'payment', m.payment, 'invoice_no', m.invoice_no, 'paid_at', m.paid_at) order by m.due_date nulls last, m.sort_order)
      from public.project_milestones m join public.projects p on p.id = m.project_id where p.contract_id = c.id and p.deleted_at is null), '[]'::jsonb),
    'finance', case when v_fin then jsonb_build_object('milestone_total', f.milestone_total, 'milestone_accepted', f.milestone_accepted, 'invoiced', f.invoiced, 'paid', f.paid, 'receivable', f.receivable, 'revenue_confirmed', f.revenue, 'cost', case when v_cost then f.cost end, 'budget_cost', case when v_cost then f.budget_cost end) end,
    'risk', app.contract_risk(c.id), 'opportunity', jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name),
    'account', jsonb_build_object('id', a.id, 'name', a.name, 'code', a.code, 'tax_code', a.tax_code, 'representative', a.representative, 'billing_address', a.billing_address),
    'quote', (select jsonb_build_object('id', q.id, 'code', q.code, 'version', q.version, 'total', q.total) from public.quotes q where q.id = c.quote_id),
    'renewals', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'status', x.status)) from public.contracts x where x.renewal_of = c.id and x.deleted_at is null), '[]'::jsonb),
    'checks', jsonb_build_object('submit', to_jsonb(app.contract_checks(c.id, 'submit')), 'activate', to_jsonb(app.contract_checks(c.id, 'activate')), 'complete', to_jsonb(app.contract_checks(c.id, 'complete')), 'liquidate', to_jsonb(app.contract_checks(c.id, 'liquidate'))),
    'can', jsonb_build_object('write', v_write and v_status in ('draft'), 'edit', v_write and v_status = 'draft' and c.legal_stage in ('draft', 'drafting', 'legal_review', 'negotiating'), 'legal', app.has_permission('contracts.legal'), 'sign', app.has_permission('contracts.sign_record') and v_status in ('draft', 'pending'),
      'sign_amend', app.has_permission('contracts.sign_record') and v_status in ('active', 'suspended'),
      'amend_effective', app.has_permission('contracts.activate') and v_status in ('active', 'suspended'),
      'activate', app.has_permission('contracts.activate') and v_status in ('draft', 'pending'), 'amend', app.has_permission('contracts.amend') and v_status in ('active', 'suspended'), 'decide', v_can_decide and v_status = 'draft', 'decide_step', v_pend.label,
      'accept', app.has_permission('orders.accept') and v_status = 'active', 'obligations', v_write and v_status in ('draft', 'pending', 'active', 'suspended'), 'terminate', app.has_permission('contracts.terminate') and v_status in ('active', 'suspended', 'disputed'),
      'files', app.has_permission('crm.files'), 'manage', v_write, 'view_cost', v_cost, 'audit', app.has_permission('crm.audit')));
end $$;

create or replace function public.contract_history(p_id uuid, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_see_contract(p_id) or not app.can_crm(false) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'by', pr.full_name, 'details', l.details) order by l.created_at desc)
    from (select * from public.audit_logs where org_id = app.current_org_id() and entity_type = 'contract' and entity_id = p_id order by created_at desc limit least(greatest(p_limit, 1), 500)) l left join public.profiles pr on pr.id = l.actor_id), '[]'::jsonb);
end $$;

-- Đối soát hợp đồng ↔ lịch thanh toán ↔ mốc dự án ↔ thu tiền (Finance): chỉ đọc, không tạo bút toán
create or replace function public.contract_reconcile(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.contracts; f record; v_lines numeric; v_items numeric; v_issues jsonb := '[]'::jsonb;
begin
  if not app.can_see_contract(p_id) or not app.has_permission('sales.view_finance') then raise exception 'Bạn không có quyền xem đối soát tài chính' using errcode = '42501'; end if;
  select * into c from public.contracts where id = p_id; select * into f from app.contract_finance(p_id);
  select coalesce(sum(amount), 0) into v_lines from public.contract_payment_lines where contract_id = p_id and status <> 'cancelled';
  select coalesce(sum(amount), 0) into v_items from public.contract_items where contract_id = p_id;
  if c.initial_value <> v_items and exists (select 1 from public.contract_items where contract_id = p_id) then v_issues := v_issues || jsonb_build_object('key', 'items_vs_value', 'text', 'Tổng dòng hợp đồng (' || v_items || ') khác giá trị gốc (' || c.initial_value || ')'); end if;
  if v_lines > 0 and v_lines <> c.current_value then v_issues := v_issues || jsonb_build_object('key', 'schedule_vs_value', 'text', 'Lịch thanh toán (' || v_lines || ') khác giá trị hiện hành (' || c.current_value || ') — cần phụ lục / cập nhật lịch'); end if;
  if f.milestone_total > 0 and f.milestone_total <> c.current_value then v_issues := v_issues || jsonb_build_object('key', 'milestones_vs_value', 'text', 'Tổng mốc dự án (' || f.milestone_total || ') khác giá trị hợp đồng (' || c.current_value || ')'); end if;
  if exists (select 1 from public.contract_payment_lines l where l.contract_id = p_id and l.status in ('invoiced', 'paid') and l.milestone_id is null) then v_issues := v_issues || jsonb_build_object('key', 'line_without_milestone', 'text', 'Có đợt thanh toán đã xuất hóa đơn / thu nhưng chưa liên kết mốc dự án'); end if;
  if app.contract_accepted_value(p_id) > c.current_value then v_issues := v_issues || jsonb_build_object('key', 'accepted_over', 'text', 'Giá trị nghiệm thu vượt giá trị hợp đồng hiện hành'); end if;
  return jsonb_build_object('issues', v_issues, 'ok', jsonb_array_length(v_issues) = 0, 'contract_value', c.current_value, 'items_total', v_items, 'schedule_total', v_lines, 'milestone_total', f.milestone_total, 'invoiced', f.invoiced, 'paid', f.paid, 'receivable', f.receivable,
    'revenue_confirmed', f.revenue, 'note', 'Doanh thu kế toán lấy từ phiếu thu đã xác nhận của Finance; công nợ = mốc đã nghiệm thu chưa thanh toán. Báo cáo không tạo / sửa bút toán.');
end $$;

-- Metric Registry: 20 KPI hợp đồng
insert into public.metric_definitions (code, domain, name, kind, definition, formula, source, period, permission, exclusions, drilldown, sort_order) values
 ('contract.total', 'contract', 'Tổng số hợp đồng', 'count', 'Số hợp đồng chưa hủy.', 'Đếm hợp đồng trừ trạng thái Đã hủy', 'contracts', 'Toàn bộ', null, 'Hợp đồng đã hủy', 'all', 1),
 ('contract.total_value', 'contract', 'Tổng giá trị hợp đồng', 'money', 'Giá trị hiện hành (gốc + phụ lục có hiệu lực) của hợp đồng đã ký trở đi.', 'Σ current_value (trừ nháp / chấm dứt)', 'contracts.current_value · contract_amendments', 'Toàn bộ', null, 'Nháp, chấm dứt, hủy. Không phải doanh thu', 'all', 2),
 ('contract.new', 'contract', 'Hợp đồng mới', 'count', 'Hợp đồng tạo trong kỳ.', 'Đếm theo ngày tạo', 'contracts.created_at', 'Kỳ chọn (mặc định tháng này)', null, '', 'all', 3),
 ('contract.pending_approval', 'contract', 'Hợp đồng chờ duyệt', 'count', 'Đang chờ một bước phê duyệt.', 'Đếm nháp có phê duyệt đang chờ', 'contract_approvals', 'Hiện tại', null, '', 'pending_approval', 4),
 ('contract.pending_signature', 'contract', 'Hợp đồng chờ ký', 'count', 'Đã duyệt, chờ ghi nhận chữ ký.', 'Đếm giai đoạn pháp lý = chờ ký', 'contracts.legal_stage', 'Hiện tại', null, '', 'pending_signature', 5),
 ('contract.pending_effective', 'contract', 'Hợp đồng chờ hiệu lực', 'count', 'Đã ký, chưa kích hoạt.', 'Đếm trạng thái = chờ hiệu lực', 'contracts.status', 'Hiện tại', null, '', 'pending_effective', 6),
 ('contract.active', 'contract', 'Hợp đồng đang hiệu lực', 'count', 'Đã kích hoạt, chưa hoàn thành / thanh lý.', 'Đếm trạng thái = đang hiệu lực', 'contracts.status', 'Hiện tại', null, '', 'active', 7),
 ('contract.expiring', 'contract', 'Hợp đồng sắp hết hạn', 'count', 'Đang hiệu lực, hết hạn trong mốc nhắc dài nhất đã cấu hình (mặc định 90 ngày).', 'Đếm 0 ≤ hạn − hôm nay ≤ mốc', 'contracts.expiry_date · sales_settings', 'Hiện tại', null, '', 'expiring', 8),
 ('contract.expired', 'contract', 'Hợp đồng hết hạn', 'count', 'Trạng thái Hết hạn hoặc quá hạn khi còn hiệu lực. Hết hạn không đồng nghĩa hoàn thành.', 'Đếm hết hạn', 'contracts.expiry_date', 'Hiện tại', null, '', 'expired', 9),
 ('contract.pending_acceptance', 'contract', 'Hợp đồng chờ nghiệm thu', 'count', 'Đang hiệu lực, chưa nghiệm thu đủ giá trị.', 'Đếm hiệu lực có Σ nghiệm thu < giá trị hiện hành', 'contract_acceptances', 'Hiện tại', null, '', 'pending_acceptance', 10),
 ('contract.completed', 'contract', 'Hợp đồng hoàn thành', 'count', 'Đã nghiệm thu đủ và hoàn tất nghĩa vụ.', 'Đếm trạng thái = hoàn thành', 'contracts.status', 'Hiện tại', null, '', 'completed', 11),
 ('contract.liquidated', 'contract', 'Hợp đồng thanh lý', 'count', 'Đã thanh lý sau khi đối soát.', 'Đếm trạng thái = thanh lý', 'contracts.status', 'Hiện tại', null, '', 'liquidated', 12),
 ('contract.at_risk', 'contract', 'Hợp đồng có rủi ro', 'count', 'Điểm rủi ro từ 25 (trung bình) trở lên; mỗi tín hiệu có nguồn dữ liệu.', 'Đếm risk_level ∈ {medium, high}', 'app.contract_risk', 'Hiện tại', null, 'Không đủ dữ liệu → không chấm', 'at_risk', 13),
 ('contract.amendment_value', 'contract', 'Giá trị phụ lục', 'money', 'Σ giá trị điều chỉnh của phụ lục CÓ HIỆU LỰC (mỗi phụ lục một lần; có thể âm).', 'Σ delta_value phụ lục hiệu lực', 'contract_amendments', 'Toàn bộ', null, 'Phụ lục nháp / chờ duyệt / hủy', 'all', 14),
 ('contract.accepted_value', 'contract', 'Giá trị đã nghiệm thu', 'money', 'Tổng giá trị nghiệm thu được chấp nhận (không tính trùng sản phẩm).', 'Σ contract_acceptances.value (accepted)', 'contract_acceptances', 'Toàn bộ', null, 'Nghiệm thu bị từ chối / yêu cầu sửa', 'all', 15),
 ('contract.invoiced_value', 'contract', 'Giá trị đã xuất hóa đơn', 'money', 'Tổng mốc dự án đã xuất hóa đơn / đã thu (theo số hóa đơn ở mốc).', 'Σ milestone.amount (invoiced hoặc paid)', 'project_milestones.invoice_no · payment', 'Toàn bộ', 'sales.view_finance', 'Chưa có thực thể hóa đơn riêng', 'all', 16),
 ('contract.paid', 'contract', 'Tiền đã thu', 'money', 'Tổng mốc đã thanh toán (đối soát với phiếu thu đã xác nhận).', 'Σ milestone.amount (paid)', 'project_milestones.payment', 'Toàn bộ', 'sales.view_finance', 'Không phải doanh thu ghi nhận', 'all', 17),
 ('contract.receivable', 'contract', 'Công nợ phải thu', 'money', 'Mốc đã nghiệm thu nhưng chưa thanh toán. Không phải “giá trị hợp đồng − tiền đã thu”.', 'Σ milestone.amount (đã nghiệm thu, chưa thanh toán)', 'project_milestones · project_financials', 'Hiện tại', 'sales.view_finance', 'Mốc chưa nghiệm thu', 'all', 18),
 ('contract.planned_profit', 'contract', 'Lợi nhuận dự kiến', 'money', 'Giá trị hiện hành − ngân sách chi phí của dự án (chỉ hợp đồng đã có ngân sách).', 'Σ (current_value − budget_cost)', 'contracts · project_budgets', 'Hiện tại', 'contracts.view_cost', 'Hợp đồng chưa có ngân sách', 'all', 19),
 ('contract.actual_profit', 'contract', 'Lợi nhuận thực tế', 'money', 'Thu đã xác nhận − chi phí đã duyệt của dự án liên kết (theo dữ liệu Finance).', 'Σ (revenue − cost) từ project_financials', 'project_financials', 'Hiện tại', 'contracts.view_cost', 'Hợp đồng chưa có dự án', 'all', 20)
on conflict (code) do nothing;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['contract_list', 'contract_kpis', 'contract_detail', 'contract_history', 'contract_reconcile']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
