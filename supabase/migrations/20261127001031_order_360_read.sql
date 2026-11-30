-- =====================================================================
-- Order 360 — đọc: hàng chung (một nơi tính KPI / danh sách / chi tiết), danh sách, KPI, chi tiết, nhân lực, lịch sử, Metric Registry
-- =====================================================================
-- Trạng thái đơn hàng được SUY RA từ trạng thái các dòng (không tự ý đặt tay) khi đang trong chuỗi thực hiện; chỉ "xác nhận / tạm dừng / hoàn thành / hủy" do người có quyền thao tác.
create or replace function app.order_derive(p_id uuid) returns public.order_status
language plpgsql stable security definer set search_path = '' as $$
declare o public.orders; n int; n_acc int; n_del int; n_rev int; n_review int; n_qc int; n_prod int; v_ok boolean;
begin
  select * into o from public.orders where id = p_id;
  if not found then return null; end if;
  select count(*), count(*) filter (where status = 'accepted'), count(*) filter (where status = 'delivered'), count(*) filter (where status = 'revision'), count(*) filter (where status = 'review'),
    count(*) filter (where status = 'qc'), count(*) filter (where status = 'in_production') into n, n_acc, n_del, n_rev, n_review, n_qc, n_prod
  from public.order_items where order_id = p_id and status <> 'cancelled';
  if n = 0 then return o.status; end if;
  if n_acc = n then return 'accepted'; end if;
  if n_acc + n_del = n then return 'delivered'; end if;
  if n_rev > 0 then return 'revision'; end if;
  if n_acc + n_del > 0 then return 'partial_delivery'; end if;
  if n_review > 0 then return 'customer_review'; end if;
  if n_qc > 0 and n_prod = 0 then return 'quality_check'; end if;
  if n_qc + n_prod > 0 then return 'in_production'; end if;
  select exists (select 1 from public.order_wbs where order_id = p_id) and not exists (select 1 from public.order_items where order_id = p_id and status <> 'cancelled' and owner_id is null) into v_ok;
  return case when v_ok then 'ready' else 'active' end;
end $$;
revoke all on function app.order_derive(uuid) from public, anon, authenticated;

create or replace function app.order_rows(p_ids uuid[] default null)
returns table (id uuid, code text, status text, contract_id uuid, contract_code text, contract_value numeric, opportunity_id uuid, opp_name text, account_id uuid, account_name text, owner_id uuid, owner_name text, lead_id uuid, lead_name text,
  dept_id uuid, dept_name text, priority text, start_date date, due_date date, days_to_due int, overdue boolean, due_soon boolean, total numeric, accepted_value numeric, remaining_value numeric, delivered_pct numeric, accepted_pct numeric,
  progress numeric, item_count int, accepted_items int, delivered_items int, open_revisions int, qc_pending int, wbs_total int, wbs_done int, video_count int, project_id uuid, project_code text,
  planned_cost numeric, cost numeric, planned_profit numeric, actual_profit numeric, created_at timestamptz, confirmed_at timestamptz, completed_at timestamptz, hold_reason text, legacy boolean)
language sql stable security definer set search_path = '' as $$
  with cfg as (select app.today() today, app.has_permission('orders.view_cost') cost_ok)
  select o.id, o.code, o.status::text, c.id, c.code, c.current_value, op.id, op.name, a.id, a.name, o.owner_id, own.full_name, o.production_lead_id, ld.full_name, dp.id, dp.name, o.priority, o.start_date, o.due_date,
    case when o.due_date is not null then o.due_date - cfg.today end,
    (o.due_date is not null and o.due_date < cfg.today and o.status not in ('accepted', 'completed', 'cancelled', 'draft')),
    (o.due_date is not null and o.due_date >= cfg.today and o.due_date <= cfg.today + 7 and o.status not in ('accepted', 'completed', 'cancelled', 'draft')),
    o.total, coalesce(ac.v, 0), greatest(o.total - coalesce(ac.v, 0), 0),
    case when it.qty > 0 then round(coalesce(dl.q, 0) / it.qty * 100, 1) end, case when it.qty > 0 then round(coalesce(ac.q, 0) / it.qty * 100, 1) end,
    case when w.total > 0 then round(w.done / w.total * 100, 1) end, it.n, it.n_acc, it.n_del, coalesce(rv.n, 0), coalesce(qc.n, 0), w.cnt, w.cnt_done, vd.n, pj.id, pj.code,
    case when cfg.cost_ok and not it.all_legacy then it.planned_cost end, case when cfg.cost_ok and vd.n > 0 then ex.cost end,
    case when cfg.cost_ok and not it.all_legacy then it.net_revenue - it.planned_cost end,
    case when cfg.cost_ok and vd.n > 0 then ac.net - coalesce(ex.cost, 0) end,
    o.created_at, o.confirmed_at, o.completed_at, o.hold_reason, it.all_legacy
  from public.orders o cross join cfg
  join public.contracts c on c.id = o.contract_id join public.opportunities op on op.id = c.opportunity_id join public.accounts a on a.id = op.account_id
  left join public.profiles own on own.id = o.owner_id left join public.profiles ld on ld.id = o.production_lead_id left join public.departments dp on dp.id = own.department_id
  left join public.projects pj on pj.id = coalesce(o.project_id, (select p2.id from public.projects p2 where p2.contract_id = c.id and p2.deleted_at is null order by p2.created_at limit 1))
  cross join lateral (select count(*) filter (where i.status <> 'cancelled')::int n, count(*) filter (where i.status = 'accepted')::int n_acc, count(*) filter (where i.status in ('delivered', 'accepted'))::int n_del,
      coalesce(sum(i.quantity) filter (where i.status <> 'cancelled'), 0) qty, coalesce(bool_and(i.legacy) filter (where i.status <> 'cancelled'), true) all_legacy,
      coalesce(sum(i.unit_cost * i.quantity) filter (where i.status <> 'cancelled'), 0) planned_cost,
      coalesce(sum((app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).net + (app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).fee_amount) filter (where i.status <> 'cancelled'), 0) net_revenue
    from public.order_items i where i.order_id = o.id) it
  left join lateral (select sum(x.quantity) filter (where x.status <> 'rejected') q from public.order_deliveries x where x.order_id = o.id) dl on true
  left join lateral (select sum(x.value) v, sum(x.quantity) q,
      sum(case when i.quantity > 0 then x.quantity / i.quantity * ((app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).net + (app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).fee_amount) else 0 end) net
    from public.contract_acceptances x join public.order_items i on i.id = x.order_item_id where i.order_id = o.id and x.status = 'accepted') ac on true
  left join lateral (select coalesce(sum(w2.weight), 0) total, coalesce(sum(w2.weight) filter (where w2.status = 'done'), 0) done, count(*)::int cnt, count(*) filter (where w2.status = 'done')::int cnt_done from public.order_wbs w2 where w2.order_id = o.id) w on true
  left join lateral (select count(*)::int n from public.order_revisions r where r.order_id = o.id and r.status in ('open', 'in_progress')) rv on true
  left join lateral (select count(*)::int n from public.order_qc_checks q where q.order_id = o.id and q.required and q.result <> 'passed' and exists (select 1 from public.order_items i2 where i2.id = q.order_item_id and i2.status in ('qc', 'review'))) qc on true
  left join lateral (select count(*)::int n from public.order_items i3 where i3.order_id = o.id and i3.video_id is not null and i3.status <> 'cancelled') vd on true
  left join lateral (select sum(e.amount) cost from public.expenses e where e.deleted_at is null and e.approval = 'approved' and e.video_id in (select i4.video_id from public.order_items i4 where i4.order_id = o.id and i4.video_id is not null)) ex on true
  where o.org_id = app.current_org_id() and o.deleted_at is null and app.can_crm(false) and (app.has_permission('crm.view_all') or app.can_see_contract(o.contract_id)) and (p_ids is null or o.id = any (p_ids))
$$;
revoke all on function app.order_rows(uuid[]) from public, anon, authenticated;

create or replace function public.order_list(p_q text default null, p_view text default null, p_f jsonb default '{}'::jsonb, p_mode text default 'and', p_sort text default 'created', p_dir text default 'desc',
  p_limit int default 20, p_offset int default 0, p_ids uuid[] default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_q text := nullif(trim(coalesce(p_q, '')), ''); v_like text; v_view text; v_adv text[] := '{}'; v_f jsonb := coalesce(p_f, '{}'::jsonb); v_order text; v_tmp text; v_res jsonb;
  v_lim int := least(greatest(coalesce(p_limit, 20), 1), 5000); v_off int := greatest(coalesce(p_offset, 0), 0); v_arr text[];
  v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then ' asc nulls last' else ' desc nulls last' end;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem đơn hàng' using errcode = '42501'; end if;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(app.unaccent_vi(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_order := (case p_sort when 'code' then 'f.code' when 'account' then 'f.account_name' when 'contract' then 'f.contract_code' when 'owner' then 'f.owner_name' when 'status' then 'f.status' when 'total' then 'f.total' when 'accepted' then 'f.accepted_value'
    when 'due' then 'f.due_date' when 'progress' then 'f.progress' when 'priority' then $p$(case f.priority when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 else 1 end)$p$ else 'f.created_at' end) || v_dir || ', f.code';
  v_view := case coalesce(p_view, '')
    when 'draft' then $c$f.status = 'draft'$c$ when 'active' then $c$f.status in ('active', 'ready')$c$ when 'in_production' then $c$f.status = 'in_production'$c$ when 'quality_check' then $c$f.status = 'quality_check'$c$
    when 'customer_review' then $c$f.status = 'customer_review'$c$ when 'revision' then $c$f.status = 'revision'$c$ when 'delivery' then $c$f.status in ('partial_delivery', 'delivered')$c$
    when 'accepted' then $c$f.status = 'accepted'$c$ when 'completed' then $c$f.status = 'completed'$c$ when 'overdue' then 'f.overdue' when 'due_soon' then 'f.due_soon' when 'on_hold' then $c$f.status = 'on_hold'$c$
    when 'mine' then format('(f.owner_id = %L::uuid or f.lead_id = %L::uuid)', auth.uid(), auth.uid()) else 'true' end;
  if jsonb_typeof(v_f -> 'status') = 'array' and jsonb_array_length(v_f -> 'status') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'status') x where x ~ '^[a-z_]{3,20}$');
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.status = any (%L::text[])', v_arr); end if;
  end if;
  if nullif(v_f ->> 'priority', '') in ('low', 'normal', 'high', 'urgent') then v_adv := v_adv || format('f.priority = %L', v_f ->> 'priority'); end if;
  if nullif(v_f ->> 'owner', '') is not null then v_adv := v_adv || format('f.owner_id = %L::uuid', v_f ->> 'owner'); end if;
  if nullif(v_f ->> 'lead', '') is not null then v_adv := v_adv || format('f.lead_id = %L::uuid', v_f ->> 'lead'); end if;
  if nullif(v_f ->> 'dept', '') is not null then v_adv := v_adv || format('f.dept_id = %L::uuid', v_f ->> 'dept'); end if;
  if nullif(v_f ->> 'account', '') is not null then v_adv := v_adv || format('f.account_id = %L::uuid', v_f ->> 'account'); end if;
  if nullif(v_f ->> 'overdue', '') = 'yes' then v_adv := v_adv || 'f.overdue'; elsif nullif(v_f ->> 'overdue', '') = 'no' then v_adv := v_adv || 'not f.overdue'; end if;
  if nullif(v_f ->> 'value_min', '') is not null then v_adv := v_adv || format('f.total >= %L::numeric', v_f ->> 'value_min'); end if;
  if nullif(v_f ->> 'value_max', '') is not null then v_adv := v_adv || format('f.total <= %L::numeric', v_f ->> 'value_max'); end if;
  if nullif(v_f ->> 'due_from', '') is not null then v_adv := v_adv || format('f.due_date >= %L::date', v_f ->> 'due_from'); end if;
  if nullif(v_f ->> 'due_to', '') is not null then v_adv := v_adv || format('f.due_date <= %L::date', v_f ->> 'due_to'); end if;
  if nullif(v_f ->> 'created_from', '') is not null then v_adv := v_adv || format('f.created_at::date >= %L::date', v_f ->> 'created_from'); end if;
  if nullif(v_f ->> 'created_to', '') is not null then v_adv := v_adv || format('f.created_at::date <= %L::date', v_f ->> 'created_to'); end if;
  v_tmp := case when coalesce(array_length(v_adv, 1), 0) = 0 then 'true' else '(' || array_to_string(v_adv, case when lower(coalesce(p_mode, 'and')) = 'or' then ' or ' else ' and ' end) || ')' end;
  execute format($f$
    with r as materialized (select * from app.order_rows($1)),
    f as (select f.* from r as f where (%s) and %s and ($2::text is null or app.unaccent_vi(f.code || ' ' || f.contract_code || ' ' || f.opp_name || ' ' || f.account_name || ' ' || coalesce(f.owner_name, '') || ' ' || coalesce(f.lead_name, '')) like $2))
    select jsonb_build_object('total', (select count(*) from f), 'sums', (select jsonb_build_object('total', coalesce(sum(f.total), 0), 'accepted', coalesce(sum(f.accepted_value), 0)) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(t)) from (select f.* from f order by %s limit $3 offset $4) t), '[]'::jsonb),
      'counts', (select jsonb_build_object('all', count(*), 'draft', count(*) filter (where f.status = 'draft'), 'active', count(*) filter (where f.status in ('active', 'ready')), 'in_production', count(*) filter (where f.status = 'in_production'),
        'quality_check', count(*) filter (where f.status = 'quality_check'), 'customer_review', count(*) filter (where f.status = 'customer_review'), 'revision', count(*) filter (where f.status = 'revision'),
        'delivery', count(*) filter (where f.status in ('partial_delivery', 'delivered')), 'accepted', count(*) filter (where f.status = 'accepted'), 'completed', count(*) filter (where f.status = 'completed'),
        'overdue', count(*) filter (where f.overdue), 'due_soon', count(*) filter (where f.due_soon), 'on_hold', count(*) filter (where f.status = 'on_hold'),
        'mine', count(*) filter (where f.owner_id = %L::uuid or f.lead_id = %L::uuid)) from f))
  $f$, v_tmp, v_view, v_order, auth.uid(), auth.uid()) into v_res using p_ids, v_like, v_lim, v_off;
  return v_res;
end $$;

create or replace function public.order_kpis(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_from date := coalesce(p_from, date_trunc('month', app.today())::date); v_to date := coalesce(p_to, app.today()); v_cost boolean := app.has_permission('orders.view_cost'); v_res jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem đơn hàng' using errcode = '42501'; end if;
  with r as materialized (select * from app.order_rows(null) where status <> 'cancelled')
  select jsonb_build_object('from', v_from, 'to', v_to, 'cost_ok', v_cost,
    'total', (select count(*) from r), 'new', (select count(*) from r where created_at::date between v_from and v_to), 'pending_confirm', (select count(*) from r where status = 'draft'),
    'in_progress', (select count(*) from r where status in ('active', 'ready', 'in_production')), 'quality_check', (select count(*) from r where status = 'quality_check'),
    'customer_review', (select count(*) from r where status = 'customer_review'), 'revision', (select count(*) from r where status = 'revision'),
    'delivered', (select count(*) from r where status in ('partial_delivery', 'delivered')), 'accepted', (select count(*) from r where status = 'accepted'), 'completed', (select count(*) from r where status = 'completed'),
    'on_hold', (select count(*) from r where status = 'on_hold'), 'overdue', (select count(*) from r where overdue), 'due_soon', (select count(*) from r where due_soon),
    'total_value', (select coalesce(sum(total), 0) from r where status <> 'draft'), 'accepted_value', (select coalesce(sum(accepted_value), 0) from r), 'remaining_value', (select coalesce(sum(remaining_value), 0) from r where status not in ('draft', 'completed')),
    'planned_profit', case when v_cost then (select sum(planned_profit) from r where planned_profit is not null and status <> 'draft') end,
    'actual_cost', case when v_cost then (select sum(cost) from r where cost is not null) end,
    'cycle_days', (select round(avg(extract(epoch from (completed_at - confirmed_at)) / 86400)::numeric, 1) from r where completed_at is not null and confirmed_at is not null and completed_at::date between v_from and v_to)) into v_res;
  return v_res;
end $$;

-- Điều kiện chuyển bước (hiển thị rõ điều kiện chưa đạt)
create or replace function app.order_checks(p_id uuid, p_step text) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare o public.orders; c public.contracts; v_out text[] := '{}'; v_n int;
begin
  select * into o from public.orders where id = p_id;
  if not found then return array['Không tìm thấy đơn hàng']; end if;
  select * into c from public.contracts where id = o.contract_id;
  if p_step = 'confirm' then
    if o.status <> 'draft' then v_out := v_out || 'Chỉ xác nhận đơn hàng đang chờ xác nhận'::text; end if;
    if c.status <> 'active' then v_out := v_out || 'Hợp đồng chưa có hiệu lực'::text; end if;
    if not exists (select 1 from public.order_items where order_id = p_id and status <> 'cancelled') then v_out := v_out || 'Đơn hàng chưa có dòng nào'::text; end if;
    if o.due_date is null then v_out := v_out || 'Chưa có hạn giao đơn hàng'::text; end if;
  elsif p_step = 'complete' then
    if o.status <> 'accepted' then v_out := v_out || 'Chỉ hoàn thành đơn hàng đã nghiệm thu đủ'::text; end if;
    select count(*) into v_n from public.order_revisions where order_id = p_id and status in ('open', 'in_progress'); if v_n > 0 then v_out := v_out || (v_n || ' yêu cầu chỉnh sửa chưa xử lý')::text; end if;
    select count(*) into v_n from public.order_wbs where order_id = p_id and status <> 'done'; if v_n > 0 then v_out := v_out || (v_n || ' đầu việc kế hoạch chưa hoàn thành')::text; end if;
  elsif p_step = 'cancel' then
    if o.status in ('accepted', 'completed', 'cancelled') then v_out := v_out || 'Đơn hàng đã nghiệm thu / hoàn thành / hủy — không hủy được'::text; end if;
    if exists (select 1 from public.contract_acceptances x join public.order_items i on i.id = x.order_item_id where i.order_id = p_id and x.status = 'accepted') then v_out := v_out || 'Đã có nghiệm thu — không hủy được'::text; end if;
    if exists (select 1 from public.order_deliveries where order_id = p_id and status <> 'rejected') then v_out := v_out || 'Đã có bàn giao cho khách — không hủy được'::text; end if;
  end if;
  return v_out;
end $$;
revoke all on function app.order_checks(uuid, text) from public, anon, authenticated;

create or replace function public.order_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); o public.orders; c public.contracts; v_cost boolean := app.has_permission('orders.view_cost'); v_row jsonb; v_write boolean := app.can_crm(true); v_manage boolean := app.has_permission('orders.manage'); v_st text;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem đơn hàng' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_id and org_id = v_org and deleted_at is null;
  if not found or not app.can_see_order(p_id) then return null; end if;
  select * into c from public.contracts where id = o.contract_id; v_st := o.status::text;
  select to_jsonb(r) into v_row from app.order_rows(array[p_id]) r;
  return jsonb_build_object('row', v_row, 'cost_ok', v_cost,
    'o', jsonb_build_object('stamp', o.updated_at, 'note', o.note, 'customer_note', o.customer_note, 'internal_note', case when v_cost then o.internal_note end, 'shipping_address', o.shipping_address, 'billing_address', o.billing_address, 'hold_reason', o.hold_reason, 'cancel_reason', o.cancel_reason,
      'activated_at', o.activated_at, 'delivered_at', o.delivered_at, 'accepted_at', o.accepted_at, 'completed_at', o.completed_at, 'request_key', o.request_key),
    'contract', jsonb_build_object('id', c.id, 'code', c.code, 'status', c.status, 'current_value', c.current_value, 'revision_limit', c.revision_limit, 'expiry_date', c.expiry_date),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'position', i.position, 'contract_item_id', i.contract_item_id, 'description', i.description, 'unit', i.unit, 'quantity', i.quantity, 'unit_price', i.unit_price, 'discount_percent', i.discount_percent,
        'fee_percent', i.fee_percent, 'tax_percent', i.tax_percent, 'amount', i.amount, 'unit_cost', case when v_cost then i.unit_cost end, 'status', i.status, 'owner_id', i.owner_id, 'owner_name', pr.full_name, 'due_date', i.due_date, 'legacy', i.legacy, 'note', i.note,
        'video', case when v.id is not null then jsonb_build_object('id', v.id, 'code', v.code, 'title', v.title, 'stage', v.stage, 'progress', v.edit_progress, 'due_date', v.due_date) end,
        'contract_quantity', ci.quantity, 'allocated_total', (select coalesce(sum(x.quantity), 0) from public.order_items x join public.orders ox on ox.id = x.order_id where x.contract_item_id = i.contract_item_id and x.status <> 'cancelled' and ox.status <> 'cancelled' and ox.deleted_at is null),
        'delivered_quantity', (select coalesce(sum(d.quantity) filter (where d.status <> 'rejected'), 0) from public.order_deliveries d where d.order_item_id = i.id),
        'accepted_quantity', (select coalesce(sum(a.quantity) filter (where a.status = 'accepted'), 0) from public.contract_acceptances a where a.order_item_id = i.id),
        'accepted_value', (select coalesce(sum(a.value) filter (where a.status = 'accepted'), 0) from public.contract_acceptances a where a.order_item_id = i.id),
        'qc_total', (select count(*) from public.order_qc_checks q where q.order_item_id = i.id), 'qc_passed', (select count(*) from public.order_qc_checks q where q.order_item_id = i.id and q.result = 'passed'), 'qc_blocking', (select count(*) from public.order_qc_checks q where q.order_item_id = i.id and q.required and q.result <> 'passed'),
        'revisions', (select count(*) from public.order_revisions r where r.order_item_id = i.id), 'revisions_open', (select count(*) from public.order_revisions r where r.order_item_id = i.id and r.status in ('open', 'in_progress')),
        'wbs_total', (select count(*) from public.order_wbs w where w.order_item_id = i.id), 'wbs_done', (select count(*) from public.order_wbs w where w.order_item_id = i.id and w.status = 'done')) order by i.position)
      from public.order_items i left join public.contract_items ci on ci.id = i.contract_item_id left join public.profiles pr on pr.id = i.owner_id left join public.videos v on v.id = i.video_id where i.order_id = o.id), '[]'::jsonb),
    'remaining', coalesce((select jsonb_agg(jsonb_build_object('contract_item_id', ci.id, 'description', ci.description, 'unit', ci.unit, 'quantity', ci.quantity, 'allocated', coalesce(al.q, 0), 'remaining', ci.quantity - coalesce(al.q, 0), 'in_this_order', coalesce(th.q, 0)) order by ci.position)
      from public.contract_items ci left join lateral (select sum(x.quantity) q from public.order_items x join public.orders ox on ox.id = x.order_id where x.contract_item_id = ci.id and x.status <> 'cancelled' and ox.status <> 'cancelled' and ox.deleted_at is null) al on true
      left join lateral (select sum(x.quantity) q from public.order_items x where x.contract_item_id = ci.id and x.order_id = o.id and x.status <> 'cancelled') th on true where ci.contract_id = c.id), '[]'::jsonb),
    'wbs', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'order_item_id', w.order_item_id, 'parent_id', w.parent_id, 'position', w.position, 'name', w.name, 'kind', w.kind, 'weight', w.weight, 'owner_id', w.owner_id, 'owner_name', pr.full_name,
        'planned_start', w.planned_start, 'planned_end', w.planned_end, 'status', w.status, 'done_at', w.done_at, 'task_id', w.task_id, 'overdue', w.status <> 'done' and w.planned_end < app.today()) order by w.order_item_id nulls first, w.position)
      from public.order_wbs w left join public.profiles pr on pr.id = w.owner_id where w.order_id = o.id), '[]'::jsonb),
    'resources', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'user_id', x.user_id, 'user_name', pr.full_name, 'role', x.role, 'planned_hours', x.planned_hours, 'start_date', x.start_date, 'end_date', x.end_date, 'note', x.note) order by x.start_date)
      from public.order_resources x join public.profiles pr on pr.id = x.user_id where x.order_id = o.id), '[]'::jsonb),
    'qc', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'order_item_id', q.order_item_id, 'label', q.label, 'required', q.required, 'result', q.result, 'checked_by', pr.full_name, 'checked_at', q.checked_at, 'note', q.note) order by q.order_item_id, q.created_at)
      from public.order_qc_checks q left join public.profiles pr on pr.id = q.checked_by where q.order_id = o.id), '[]'::jsonb),
    'revisions', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'order_item_id', r.order_item_id, 'seq', r.seq, 'requested_on', r.requested_on, 'requested_by_name', r.requested_by_name, 'content', r.content, 'status', r.status, 'chargeable', r.chargeable, 'resolution', r.resolution, 'resolved_at', r.resolved_at) order by r.requested_on desc, r.seq desc)
      from public.order_revisions r where r.order_id = o.id), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'order_item_id', d.order_item_id, 'quantity', d.quantity, 'delivered_on', d.delivered_on, 'method', d.method, 'url', d.url, 'note', d.note, 'file_id', d.file_id, 'status', d.status, 'delivered_by', pr.full_name) order by d.delivered_on desc, d.recorded_at desc)
      from public.order_deliveries d left join public.profiles pr on pr.id = d.delivered_by where d.order_id = o.id), '[]'::jsonb),
    'acceptances', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'order_item_id', a.order_item_id, 'subject', a.subject, 'quantity', a.quantity, 'value', a.value, 'status', a.status, 'accepted_on', a.accepted_on, 'confirmed_by_name', a.confirmed_by_name, 'minutes_file_id', a.minutes_file_id, 'note', a.note) order by a.accepted_on desc, a.recorded_at desc)
      from public.contract_acceptances a join public.order_items i on i.id = a.order_item_id where i.order_id = o.id), '[]'::jsonb),
    'cost', case when v_cost then (select jsonb_build_object('planned_cost', (v_row ->> 'planned_cost')::numeric, 'cost', (v_row ->> 'cost')::numeric, 'planned_profit', (v_row ->> 'planned_profit')::numeric, 'actual_profit', (v_row ->> 'actual_profit')::numeric,
        'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'occurred_on', e.occurred_on, 'amount', e.amount, 'payee_name', e.payee_name, 'video_id', e.video_id, 'payment', e.payment) order by e.occurred_on desc)
          from public.expenses e where e.deleted_at is null and e.approval = 'approved' and e.video_id in (select i.video_id from public.order_items i where i.order_id = o.id and i.video_id is not null)), '[]'::jsonb),
        'project_cost_unallocated', (select coalesce(sum(e.amount), 0) from public.expenses e where e.deleted_at is null and e.approval = 'approved' and e.project_id = (v_row ->> 'project_id')::uuid and (e.video_id is null or e.video_id not in (select i.video_id from public.order_items i where i.order_id = o.id and i.video_id is not null)))) ) end,
    'project', case when v_row ->> 'project_id' is not null then jsonb_build_object('id', v_row ->> 'project_id', 'code', v_row ->> 'project_code') end,
    'checks', jsonb_build_object('confirm', to_jsonb(app.order_checks(p_id, 'confirm')), 'complete', to_jsonb(app.order_checks(p_id, 'complete')), 'cancel', to_jsonb(app.order_checks(p_id, 'cancel'))),
    'can', jsonb_build_object('manage', v_manage and v_st not in ('cancelled', 'completed'), 'confirm', v_manage and v_st = 'draft', 'assign', app.has_permission('orders.assign') and v_st not in ('cancelled', 'completed'), 'qc', app.has_permission('orders.qc') and v_st not in ('cancelled', 'completed', 'draft'),
      'accept', app.has_permission('orders.accept') and v_st not in ('cancelled', 'completed', 'draft'), 'produce', v_write and v_st not in ('cancelled', 'completed', 'draft', 'on_hold'), 'hold', v_manage and v_st in ('active', 'ready', 'in_production', 'quality_check', 'customer_review', 'revision'),
      'resume', v_manage and v_st = 'on_hold', 'cancel', v_manage and v_st in ('draft', 'active', 'ready', 'on_hold'), 'complete', v_manage and v_st = 'accepted', 'files', app.has_permission('crm.files'), 'view_cost', v_cost, 'write', v_write, 'audit', app.has_permission('crm.audit')));
end $$;

create or replace function public.order_history(p_id uuid, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_see_order(p_id) or not app.can_crm(false) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'by', pr.full_name, 'details', l.details) order by l.created_at desc)
    from (select * from public.audit_logs where org_id = app.current_org_id() and entity_type = 'order' and entity_id = p_id order by created_at desc limit least(greatest(p_limit, 1), 500)) l left join public.profiles pr on pr.id = l.actor_id), '[]'::jsonb);
end $$;

-- Tải công việc theo người: giờ kế hoạch trải đều trên NGÀY LÀM VIỆC (thứ 2–6) của từng phân bổ; năng lực chuẩn 8 giờ / ngày làm việc (giả định ghi rõ, chưa trừ nghỉ phép)
create or replace function public.order_workload(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := coalesce(p_from, app.today()); v_to date := least(coalesce(p_to, app.today() + 27), coalesce(p_from, app.today()) + 120); v_days int;
begin
  if app.current_org_id() is null or not app.can_crm(false) or not (app.has_permission('orders.assign') or app.has_permission('orders.manage') or app.has_permission('sales.view_bi')) then raise exception 'Bạn không có quyền xem tải công việc' using errcode = '42501'; end if;
  select count(*) into v_days from generate_series(v_from, v_to, interval '1 day') d where extract(isodow from d) < 6;
  return jsonb_build_object('from', v_from, 'to', v_to, 'working_days', v_days, 'capacity_hours_per_day', 8,
    'users', coalesce((select jsonb_agg(u order by (u ->> 'load_pct')::numeric desc nulls last) from (
      select jsonb_build_object('user_id', x.user_id, 'user_name', pr.full_name, 'hours', round(sum(x.h), 1), 'capacity', v_days * 8, 'load_pct', case when v_days > 0 then round(sum(x.h) / (v_days * 8) * 100, 0) end,
        'orders', jsonb_agg(distinct jsonb_build_object('id', x.order_id, 'code', x.code))) u
      from (select r.user_id, r.order_id, o.code, r.planned_hours * (select count(*) from generate_series(greatest(r.start_date, v_from), least(r.end_date, v_to), interval '1 day') d where extract(isodow from d) < 6)::numeric
          / greatest((select count(*) from generate_series(r.start_date, r.end_date, interval '1 day') d where extract(isodow from d) < 6), 1) h
        from public.order_resources r join public.orders o on o.id = r.order_id where o.deleted_at is null and o.status not in ('cancelled', 'completed') and r.end_date >= v_from and r.start_date <= v_to and app.can_see_order(o.id)) x
      join public.profiles pr on pr.id = x.user_id group by x.user_id, pr.full_name) t), '[]'::jsonb));
end $$;

-- Metric Registry: KPI đơn hàng
insert into public.metric_definitions (code, domain, name, kind, definition, formula, source, period, permission, exclusions, drilldown, sort_order) values
 ('order.total', 'order', 'Tổng số đơn hàng', 'count', 'Số đơn hàng chưa hủy.', 'Đếm đơn hàng trừ trạng thái Đã hủy', 'orders', 'Toàn bộ', null, 'Đơn hàng đã hủy', 'all', 1),
 ('order.new', 'order', 'Đơn hàng mới', 'count', 'Đơn hàng tạo trong kỳ.', 'Đếm theo ngày tạo', 'orders.created_at', 'Kỳ chọn (mặc định tháng này)', null, '', 'all', 2),
 ('order.pending_confirm', 'order', 'Đơn hàng chờ xác nhận', 'count', 'Đã tạo, chưa được xác nhận.', 'Đếm trạng thái Chờ xác nhận', 'orders.status', 'Hiện tại', null, '', 'draft', 3),
 ('order.in_progress', 'order', 'Đơn hàng đang thực hiện', 'count', 'Đã xác nhận, đang chuẩn bị hoặc sản xuất.', 'Đếm trạng thái Đã xác nhận / Chờ sản xuất / Đang sản xuất', 'orders.status', 'Hiện tại', null, '', 'in_production', 4),
 ('order.quality_check', 'order', 'Đang kiểm tra chất lượng', 'count', 'Đơn hàng có dòng đang QC và không còn dòng sản xuất.', 'Đếm trạng thái Kiểm tra chất lượng', 'orders.status', 'Hiện tại', null, '', 'quality_check', 5),
 ('order.customer_review', 'order', 'Chờ khách duyệt', 'count', 'Có dòng đã gửi khách duyệt.', 'Đếm trạng thái Chờ khách duyệt', 'orders.status', 'Hiện tại', null, '', 'customer_review', 6),
 ('order.revision', 'order', 'Đang chỉnh sửa', 'count', 'Khách yêu cầu chỉnh sửa chưa xử lý xong.', 'Đếm trạng thái Chỉnh sửa', 'orders.status', 'Hiện tại', null, '', 'revision', 7),
 ('order.delivered', 'order', 'Đã bàn giao', 'count', 'Bàn giao từng phần hoặc hoàn tất, chưa nghiệm thu đủ.', 'Đếm Bàn giao từng phần + Bàn giao hoàn tất', 'orders.status', 'Hiện tại', null, '', 'delivery', 8),
 ('order.accepted', 'order', 'Đã nghiệm thu', 'count', 'Mọi dòng đã nghiệm thu, chưa hoàn thành.', 'Đếm trạng thái Đã nghiệm thu', 'orders.status', 'Hiện tại', null, '', 'accepted', 9),
 ('order.completed', 'order', 'Đơn hàng hoàn thành', 'count', 'Đã nghiệm thu và đóng đơn.', 'Đếm trạng thái Hoàn thành', 'orders.status', 'Hiện tại', null, '', 'completed', 10),
 ('order.on_hold', 'order', 'Đơn hàng tạm dừng', 'count', 'Tạm dừng có lý do.', 'Đếm trạng thái Tạm dừng', 'orders.status', 'Hiện tại', null, '', 'on_hold', 11),
 ('order.overdue', 'order', 'Đơn hàng quá hạn', 'count', 'Quá hạn giao, chưa nghiệm thu / hoàn thành.', 'Đếm hạn giao < hôm nay, trừ nháp / đã nghiệm thu / hoàn thành / hủy', 'orders.due_date', 'Hiện tại', null, 'Đơn hàng không có hạn giao', 'overdue', 12),
 ('order.due_soon', 'order', 'Đơn hàng sắp đến hạn', 'count', 'Đến hạn trong 7 ngày tới.', 'Đếm hạn giao trong 0–7 ngày', 'orders.due_date', 'Hiện tại', null, 'Đơn hàng không có hạn giao', 'due_soon', 13),
 ('order.total_value', 'order', 'Tổng giá trị đơn hàng', 'money', 'Tổng giá trị các dòng đã phân bổ (đã gồm thuế) của đơn hàng đã xác nhận trở đi.', 'Σ order_items.amount (trừ dòng hủy, trừ đơn nháp)', 'orders.total', 'Hiện tại', null, 'Đơn nháp, đơn hủy', 'all', 14),
 ('order.accepted_value', 'order', 'Giá trị đã nghiệm thu', 'money', 'Giá trị nghiệm thu theo dòng đơn hàng — cùng sổ nghiệm thu với hợp đồng (không cộng trùng).', 'Σ contract_acceptances (chấp nhận, có order_item_id)', 'contract_acceptances', 'Toàn bộ', null, '', 'accepted', 15),
 ('order.remaining_value', 'order', 'Giá trị còn lại chưa nghiệm thu', 'money', 'Giá trị đơn hàng chưa được nghiệm thu.', 'Σ max(giá trị đơn − đã nghiệm thu, 0) cho đơn chưa hoàn thành', 'orders · contract_acceptances', 'Hiện tại', null, 'Đơn nháp, đơn hoàn thành', 'all', 16),
 ('order.planned_profit', 'order', 'Lợi nhuận dự kiến', 'money', 'Doanh thu trước thuế − giá vốn dự kiến của dòng (không tính dòng dữ liệu cũ không có giá vốn).', 'Σ (net + phí − giá vốn × số lượng)', 'order_items', 'Hiện tại', 'orders.view_cost', 'Đơn nháp, dòng dữ liệu cũ', 'all', 17),
 ('order.actual_cost', 'order', 'Chi phí thực tế gắn đơn hàng', 'money', 'Chi phí đã duyệt gắn trực tiếp với video của đơn hàng; chi phí dự án chưa phân bổ không tính vào đơn (tránh cộng trùng).', 'Σ expenses đã duyệt theo video của dòng đơn hàng', 'expenses', 'Hiện tại', 'orders.view_cost', 'Chi phí cấp dự án chưa gắn video', 'all', 18),
 ('order.cycle_days', 'order', 'Thời gian thực hiện trung bình', 'days', 'Từ xác nhận đến hoàn thành của đơn hoàn thành trong kỳ.', 'AVG (hoàn thành − xác nhận) theo ngày', 'orders', 'Kỳ chọn', null, 'Đơn chưa hoàn thành', 'completed', 19)
on conflict (code) do nothing;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['order_list', 'order_kpis', 'order_detail', 'order_history', 'order_workload']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
