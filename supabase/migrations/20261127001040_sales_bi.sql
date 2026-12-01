-- =====================================================================
-- Sales Intelligence Center — phân tích bán hàng (CHỈ ĐỌC; không tạo / sửa bút toán kế toán)
--   Phân biệt rõ 3 khái niệm (không trộn):
--     • Doanh số ký (bookings)  = giá trị hợp đồng ĐƯỢC KÍCH HOẠT trong kỳ (+ phụ lục có hiệu lực trong kỳ, tách riêng)
--     • Giá trị nghiệm thu      = Σ nghiệm thu chấp nhận theo ngày nghiệm thu (sổ nghiệm thu chung của hợp đồng / đơn hàng)
--     • Thực thu (tiền mặt)     = Σ phiếu thu ĐÃ XÁC NHẬN theo ngày thu (Finance) — chỉ người có sales.view_finance
--   Mọi chỉ số có định nghĩa trong Metric Registry (domain sales). Không có dịch vụ AI → không có "AI insights" (không bịa số).
-- =====================================================================
create or replace function app.bi_guard(p_need_finance boolean default false) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_crm(false) or not app.has_permission('sales.view_bi') then raise exception 'Bạn không có quyền xem báo cáo bán hàng' using errcode = '42501'; end if;
  if p_need_finance and not app.has_permission('sales.view_finance') then raise exception 'Bạn không có quyền xem dữ liệu tài chính' using errcode = '42501'; end if;
  return v_org;
end $$;
revoke all on function app.bi_guard(boolean) from public, anon, authenticated;

-- Kỳ báo cáo và kỳ so sánh (cùng số ngày: so sánh like-for-like, không so kỳ đang chạy với kỳ trước đã đủ)
create or replace function app.bi_period(p_period text, p_from date, p_to date, p_compare text, out f date, out t date, out pf date, out pt date, out label text)
language plpgsql stable set search_path = '' as $$
declare v_today date := app.today(); v_len int; v_unit interval;
begin
  case coalesce(p_period, 'month')
    when 'month' then f := date_trunc('month', v_today)::date; t := v_today; v_unit := interval '1 month'; label := 'Tháng này';
    when 'last_month' then f := (date_trunc('month', v_today) - interval '1 month')::date; t := (date_trunc('month', v_today) - interval '1 day')::date; v_unit := interval '1 month'; label := 'Tháng trước';
    when 'quarter' then f := date_trunc('quarter', v_today)::date; t := v_today; v_unit := interval '3 months'; label := 'Quý này';
    when 'last_quarter' then f := (date_trunc('quarter', v_today) - interval '3 months')::date; t := (date_trunc('quarter', v_today) - interval '1 day')::date; v_unit := interval '3 months'; label := 'Quý trước';
    when 'year' then f := date_trunc('year', v_today)::date; t := v_today; v_unit := interval '1 year'; label := 'Năm nay';
    when 'last_year' then f := (date_trunc('year', v_today) - interval '1 year')::date; t := (date_trunc('year', v_today) - interval '1 day')::date; v_unit := interval '1 year'; label := 'Năm trước';
    when 'custom' then
      if p_from is null or p_to is null or p_from > p_to then raise exception 'Khoảng thời gian không hợp lệ' using errcode = '22023'; end if;
      if p_to - p_from > 800 then raise exception 'Khoảng thời gian tối đa 800 ngày' using errcode = '22023'; end if;
      f := p_from; t := p_to; label := 'Tùy chọn';
    else raise exception 'Kỳ báo cáo không hợp lệ' using errcode = '22023';
  end case;
  v_len := t - f;
  if coalesce(p_compare, 'prev') = 'yoy' then pf := (f - interval '1 year')::date; pt := (t - interval '1 year')::date;
  elsif p_period = 'custom' or v_unit is null then pt := f - 1; pf := pt - v_len;
  else pf := (f - v_unit)::date; pt := least(pf + v_len, (f - interval '1 day')::date); end if;
end $$;

-- Hợp đồng nhìn thấy được (theo phạm vi cơ hội của người dùng), chưa hủy
create or replace function app.bi_contracts() returns setof public.contracts
language sql stable security definer set search_path = '' as $$
  select c.* from public.contracts c where c.org_id = app.current_org_id() and c.deleted_at is null and c.status <> 'cancelled' and app.can_crm(false) and (app.has_permission('crm.view_all') or app.can_see_contract(c.id))
$$;
revoke all on function app.bi_contracts() from public, anon, authenticated;

-- Ba dòng tiền khác nhau của MỘT kỳ: doanh số ký · giá trị nghiệm thu · thực thu (công thức duy nhất cho tổng quan và chuỗi theo tháng)
create or replace function app.bi_money(p_f date, p_t date, p_fin boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id();
begin
  return (with ct as materialized (select * from app.bi_contracts()) select jsonb_build_object(
    'bookings', (select coalesce(sum(initial_value), 0) from ct where activated_at::date between p_f and p_t and status in ('active', 'expired', 'completed', 'liquidated', 'suspended', 'disputed', 'terminated')),
    'new_contracts', (select count(*) from ct where activated_at::date between p_f and p_t),
    'amendments', (select coalesce(sum(a.delta_value), 0) from public.contract_amendments a join ct on ct.id = a.contract_id where a.status = 'effective' and a.effective_at::date between p_f and p_t),
    'accepted', (select coalesce(sum(a.value), 0) from public.contract_acceptances a join ct on ct.id = a.contract_id where a.status = 'accepted' and a.accepted_on between p_f and p_t),
    'cash', case when p_fin then (select coalesce(sum(i.amount), 0) from public.incomes i where i.org_id = v_org and i.status = 'confirmed' and i.occurred_on between p_f and p_t) end));
end $$;
revoke all on function app.bi_money(date, date, boolean) from public, anon, authenticated;

-- Chỉ số của MỘT kỳ (dùng cho kỳ hiện tại và kỳ so sánh — cùng một công thức)
create or replace function app.bi_metrics(p_f date, p_t date, p_fin boolean, p_cost boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v jsonb;
begin
  with ct as materialized (select * from app.bi_contracts()),
  op as materialized (select * from app.opportunity_rows(false, null) where deleted_at is null),
  won as (select * from op where stage_kind = 'won' and closed_on between p_f and p_t), lost as (select * from op where stage_kind = 'lost' and closed_on between p_f and p_t),
  q as materialized (select * from app.quote_rows(null) where is_latest and sent_at::date between p_f and p_t)
  select app.bi_money(p_f, p_t, p_fin) || jsonb_build_object(
    'won', (select count(*) from won), 'lost', (select count(*) from lost), 'won_value', (select coalesce(sum(value), 0) from won),
    'win_rate', (select case when (select count(*) from won) + (select count(*) from lost) > 0 then round((select count(*) from won)::numeric / ((select count(*) from won) + (select count(*) from lost)) * 100, 1) end),
    'avg_deal', (select round(avg(value), 0) from won), 'cycle_days', (select round(avg(cycle_days), 1) from won),
    'new_opps', (select count(*) from op where created_at::date between p_f and p_t),
    'quotes_sent', (select count(*) from q), 'quotes_accepted', (select count(*) from q where status = 'accepted'),
    'quote_conv', (select case when count(*) > 0 then round(count(*) filter (where status = 'accepted')::numeric / count(*) * 100, 1) end from q),
    'planned_profit', case when p_cost then (select sum(f.planned_profit) from (select r.planned_profit from app.contract_rows(null) r where r.id in (select id from ct where activated_at::date between p_f and p_t) and r.planned_profit is not null) f) end
  ) into v;
  return v;
end $$;
revoke all on function app.bi_metrics(date, date, boolean, boolean) from public, anon, authenticated;

create or replace function public.bi_executive(p_period text default 'month', p_from date default null, p_to date default null, p_compare text default 'prev') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(); v_fin boolean := app.has_permission('sales.view_finance'); v_cost boolean := app.has_permission('contracts.view_cost'); per record; v_cur jsonb; v_prev jsonb; v_series jsonb; v_snap jsonb; m date;
begin
  select * into per from app.bi_period(p_period, p_from, p_to, p_compare);
  v_cur := app.bi_metrics(per.f, per.t, v_fin, v_cost); v_prev := app.bi_metrics(per.pf, per.pt, v_fin, v_cost);
  select coalesce(jsonb_agg(jsonb_build_object('month', to_char(g.m, 'YYYY-MM'), 'bookings', x ->> 'bookings', 'accepted', x ->> 'accepted', 'cash', x ->> 'cash') order by g.m), '[]'::jsonb) into v_series
  from generate_series(date_trunc('month', per.t)::date - interval '11 months', date_trunc('month', per.t)::date, interval '1 month') g(m)
  cross join lateral (select app.bi_money(g.m::date, least((g.m + interval '1 month - 1 day')::date, per.t), v_fin) x) z;
  with op as materialized (select * from app.opportunity_rows(false, null) where deleted_at is null), ct as materialized (select * from app.bi_contracts())
  select jsonb_build_object('pipeline_value', (select coalesce(sum(value), 0) from op where stage_kind = 'open'), 'pipeline_weighted', (select coalesce(sum(weighted), 0) from op where stage_kind = 'open'), 'pipeline_count', (select count(*) from op where stage_kind = 'open'),
    'active_contracts', (select count(*) from ct where status = 'active'), 'active_value', (select coalesce(sum(current_value), 0) from ct where status = 'active'),
    'orders_in_progress', (select count(*) from app.order_rows(null) where status in ('active', 'ready', 'in_production', 'quality_check', 'customer_review', 'revision', 'partial_delivery', 'delivered')), 'orders_overdue', (select count(*) from app.order_rows(null) where overdue),
    'receivable', case when v_fin then (select coalesce(sum(m.amount), 0) from public.project_milestones m join public.projects p on p.id = m.project_id join ct on ct.id = p.contract_id where m.acceptance = 'accepted' and m.payment <> 'paid' and p.deleted_at is null) end) into v_snap;
  return jsonb_build_object('period', jsonb_build_object('from', per.f, 'to', per.t, 'prev_from', per.pf, 'prev_to', per.pt, 'label', per.label, 'compare', coalesce(p_compare, 'prev')), 'fin_ok', v_fin, 'cost_ok', v_cost, 'current', v_cur, 'previous', v_prev, 'series', v_series, 'snapshot', v_snap);
end $$;

-- Khách hàng: top theo doanh số ký, giá trị nghiệm thu, công nợ; mức tập trung; khách mới / khách quay lại
create or replace function public.bi_customers(p_period text default 'year', p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(); v_fin boolean := app.has_permission('sales.view_finance'); per record; v jsonb;
begin
  select * into per from app.bi_period(p_period, p_from, p_to, 'prev');
  with ct as materialized (select c.*, o.account_id from app.bi_contracts() c join public.opportunities o on o.id = c.opportunity_id),
  agg as (select a.id, a.name, coalesce(sum(ct.initial_value) filter (where ct.activated_at::date between per.f and per.t), 0) bookings, count(*) filter (where ct.activated_at::date between per.f and per.t) contracts,
      coalesce((select sum(x.value) from public.contract_acceptances x where x.status = 'accepted' and x.accepted_on between per.f and per.t and x.contract_id in (select id from ct c2 where c2.account_id = a.id)), 0) accepted,
      case when v_fin then coalesce((select sum(m.amount) from public.project_milestones m join public.projects p on p.id = m.project_id where m.acceptance = 'accepted' and m.payment <> 'paid' and p.deleted_at is null and p.contract_id in (select id from ct c3 where c3.account_id = a.id)), 0) end receivable,
      min(ct.activated_at::date) first_on, count(*) total_contracts
    from ct join public.accounts a on a.id = ct.account_id group by a.id, a.name)
  select jsonb_build_object('from', per.f, 'to', per.t, 'fin_ok', v_fin,
    'top', (select coalesce(jsonb_agg(to_jsonb(t) order by t.bookings desc), '[]'::jsonb) from (select id, name, bookings, contracts, accepted, receivable from agg where bookings > 0 or accepted > 0 order by bookings desc, accepted desc limit 10) t),
    'total_bookings', (select coalesce(sum(bookings), 0) from agg), 'customers', (select count(*) from agg where bookings > 0),
    'top5_share', (select case when sum(bookings) > 0 then round((select coalesce(sum(b), 0) from (select bookings b from agg order by bookings desc limit 5) z) / sum(bookings) * 100, 1) end from agg),
    'new_customers', (select count(*) from agg where first_on between per.f and per.t), 'repeat_customers', (select count(*) from agg where bookings > 0 and first_on < per.f),
    'at_risk', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'receivable', receivable) order by receivable desc), '[]'::jsonb) from (select * from agg where receivable > 0 order by receivable desc limit 5) z)) into v;
  return v;
end $$;

-- Nhân viên kinh doanh: doanh số ký, tỷ lệ thắng, pipeline, chỉ tiêu
create or replace function public.bi_sales_people(p_period text default 'month', p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(); per record; v jsonb; v_all boolean := app.has_permission('opportunities.forecast_view') or app.has_permission('crm.view_all');
begin
  select * into per from app.bi_period(p_period, p_from, p_to, 'prev');
  with op as materialized (select * from app.opportunity_rows(false, null) where deleted_at is null),
  ct as materialized (select c.*, o.owner_id from app.bi_contracts() c join public.opportunities o on o.id = c.opportunity_id),
  people as (select distinct owner_id from op where owner_id is not null union select distinct owner_id from ct where owner_id is not null)
  select jsonb_build_object('from', per.f, 'to', per.t, 'people', (select coalesce(jsonb_agg(to_jsonb(t) order by t.bookings desc), '[]'::jsonb) from (
    select p.owner_id id, pr.full_name name,
      (select coalesce(sum(ct.initial_value), 0) from ct where ct.owner_id = p.owner_id and ct.activated_at::date between per.f and per.t) bookings,
      (select count(*) from op where op.owner_id = p.owner_id and op.stage_kind = 'won' and op.closed_on between per.f and per.t) won,
      (select count(*) from op where op.owner_id = p.owner_id and op.stage_kind = 'lost' and op.closed_on between per.f and per.t) lost,
      (select round(avg(cycle_days), 1) from op where op.owner_id = p.owner_id and op.stage_kind = 'won' and op.closed_on between per.f and per.t) cycle_days,
      (select coalesce(sum(value), 0) from op where op.owner_id = p.owner_id and op.stage_kind = 'open') pipeline,
      (select coalesce(sum(weighted), 0) from op where op.owner_id = p.owner_id and op.stage_kind = 'open') weighted,
      (select coalesce(sum(t2.amount), 0) from public.sales_targets t2 where t2.org_id = v_org and t2.scope_type = 'user' and t2.scope_id = p.owner_id and t2.period_start between date_trunc('month', per.f)::date and per.t and t2.period_type = 'month') target
    from people p join public.profiles pr on pr.id = p.owner_id where v_all or p.owner_id = auth.uid()) t)) into v;
  return v;
end $$;

-- Sản phẩm / dịch vụ: số lượng và giá trị ký theo sản phẩm (dòng hợp đồng của hợp đồng kích hoạt trong kỳ); biên lợi nhuận khi có quyền giá vốn
create or replace function public.bi_products(p_period text default 'year', p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(); per record; v_cost boolean := app.has_permission('contracts.view_cost'); v jsonb;
begin
  select * into per from app.bi_period(p_period, p_from, p_to, 'prev');
  with ct as materialized (select * from app.bi_contracts() where activated_at::date between per.f and per.t),
  li as (select coalesce(pc.name, 'Chưa phân nhóm') grp, coalesce(pr.name, i.description) item, i.quantity, i.amount, (app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).net + (app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).fee_amount net, i.unit_cost * i.quantity cost, i.contract_id
    from public.contract_items i join ct on ct.id = i.contract_id left join public.products pr on pr.id = i.product_id left join public.product_categories pc on pc.id = pr.category_id)
  select jsonb_build_object('from', per.f, 'to', per.t, 'cost_ok', v_cost,
    'by_product', (select coalesce(jsonb_agg(to_jsonb(t) order by t.value desc), '[]'::jsonb) from (select item name, grp category, round(sum(quantity), 2) quantity, sum(amount) value, count(distinct contract_id) contracts,
        case when v_cost and sum(cost) > 0 then round((sum(net) - sum(cost)) / nullif(sum(net), 0) * 100, 1) end margin_pct from li group by item, grp order by sum(amount) desc limit 20) t),
    'by_category', (select coalesce(jsonb_agg(to_jsonb(t) order by t.value desc), '[]'::jsonb) from (select grp name, sum(amount) value, count(distinct contract_id) contracts from li group by grp) t),
    'total', (select coalesce(sum(amount), 0) from li)) into v;
  return v;
end $$;

-- Sản xuất: đúng hạn, chu kỳ, tỷ lệ chỉnh sửa, tồn đọng
create or replace function public.bi_production(p_period text default 'quarter', p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(); per record; v jsonb;
begin
  select * into per from app.bi_period(p_period, p_from, p_to, 'prev');
  with o as materialized (select r.*, od.accepted_at, od.delivered_at from app.order_rows(null) r join public.orders od on od.id = r.id where r.status <> 'cancelled'),
  due as (select * from o where due_date between per.f and per.t and status in ('accepted', 'completed') and accepted_at is not null)
  select jsonb_build_object('from', per.f, 'to', per.t,
    'started', (select count(*) from o where confirmed_at::date between per.f and per.t), 'completed', (select count(*) from o where completed_at::date between per.f and per.t),
    'due_in_period', (select count(*) from o where due_date between per.f and per.t and status <> 'draft'), 'accepted_of_due', (select count(*) from due),
    'on_time_rate', (select case when count(*) > 0 then round(count(*) filter (where accepted_at::date <= due_date)::numeric / count(*) * 100, 1) end from due),
    'cycle_days', (select round(avg(extract(epoch from (completed_at - confirmed_at)) / 86400)::numeric, 1) from o where completed_at::date between per.f and per.t and confirmed_at is not null),
    'revisions', (select count(*) from public.order_revisions r where r.requested_on between per.f and per.t and r.order_id in (select id from o)),
    'chargeable_revisions', (select count(*) from public.order_revisions r where r.requested_on between per.f and per.t and r.chargeable and r.order_id in (select id from o)),
    'revision_rate', (select case when n > 0 then round(rv::numeric / n, 2) end from (select (select count(*) from public.order_revisions r where r.requested_on between per.f and per.t and r.order_id in (select id from o)) rv,
        (select count(*) from public.order_items i where i.order_id in (select id from o) and i.status in ('review', 'delivered', 'accepted')) n) z),
    'wip', (select count(*) from o where status in ('active', 'ready', 'in_production', 'quality_check', 'customer_review', 'revision', 'partial_delivery')), 'overdue_now', (select count(*) from o where overdue),
    'qc_pending_now', (select coalesce(sum(qc_pending), 0) from o), 'by_status', (select coalesce(jsonb_agg(jsonb_build_object('status', status, 'count', n) order by n desc), '[]'::jsonb) from (select status, count(*) n from o group by 1) z)) into v;
  return v;
end $$;

-- Công nợ phải thu (Finance) — tuổi nợ từ HẠN THANH TOÁN (nếu có) hoặc ngày nghiệm thu mốc; chỉ đọc
create or replace function public.bi_ar(p_asof date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(true); v_asof date := coalesce(p_asof, app.today()); v jsonb;
begin
  with ct as materialized (select c.*, o.account_id from app.bi_contracts() c join public.opportunities o on o.id = c.opportunity_id),
  m as (select m.id, m.name, m.amount, p.contract_id, ct.code contract_code, ct.account_id, a.name account_name, (v_asof - coalesce(m.due_date, m.accepted_at::date, v_asof)) age, m.due_date, m.payment
    from public.project_milestones m join public.projects p on p.id = m.project_id join ct on ct.id = p.contract_id join public.accounts a on a.id = ct.account_id
    where m.acceptance = 'accepted' and m.payment <> 'paid' and p.deleted_at is null)
  select jsonb_build_object('asof', v_asof, 'total', (select coalesce(sum(amount), 0) from m),
    'buckets', jsonb_build_array(jsonb_build_object('key', 'current', 'label', 'Chưa đến hạn', 'amount', (select coalesce(sum(amount), 0) from m where age <= 0), 'count', (select count(*) from m where age <= 0)),
      jsonb_build_object('key', 'd1_30', 'label', '1–30 ngày', 'amount', (select coalesce(sum(amount), 0) from m where age between 1 and 30), 'count', (select count(*) from m where age between 1 and 30)),
      jsonb_build_object('key', 'd31_60', 'label', '31–60 ngày', 'amount', (select coalesce(sum(amount), 0) from m where age between 31 and 60), 'count', (select count(*) from m where age between 31 and 60)),
      jsonb_build_object('key', 'd61_90', 'label', '61–90 ngày', 'amount', (select coalesce(sum(amount), 0) from m where age between 61 and 90), 'count', (select count(*) from m where age between 61 and 90)),
      jsonb_build_object('key', 'd90', 'label', 'Trên 90 ngày', 'amount', (select coalesce(sum(amount), 0) from m where age > 90), 'count', (select count(*) from m where age > 90))),
    'by_customer', (select coalesce(jsonb_agg(to_jsonb(t) order by t.amount desc), '[]'::jsonb) from (select account_id id, account_name name, sum(amount) amount, max(age) oldest_days, count(*)::int items from m group by 1, 2 order by sum(amount) desc limit 15) t),
    'items', (select coalesce(jsonb_agg(to_jsonb(t) order by t.age desc), '[]'::jsonb) from (select id, name, contract_id, contract_code, account_name, amount, age, due_date, payment from m order by age desc limit 50) t),
    'note', 'Công nợ = mốc dự án đã nghiệm thu nhưng chưa thanh toán; tuổi nợ tính từ hạn thanh toán (hoặc ngày nghiệm thu). Báo cáo không tạo / sửa bút toán kế toán.') into v;
  return v;
end $$;

-- Dòng tiền dự kiến N tuần: ĐÃ THU (xác nhận) · CÓ CĂN CỨ (mốc đã nghiệm thu chưa thu) · THEO LỊCH (đợt thanh toán trong hợp đồng chưa nghiệm thu) · GIẢ ĐỊNH (cơ hội cam kết × xác suất, chưa ký) — tách riêng, không cộng lẫn
create or replace function public.bi_cashflow(p_weeks int default 13) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.bi_guard(true); v_today date := app.today(); v_w int := least(greatest(coalesce(p_weeks, 13), 4), 26); v jsonb;
begin
  with ct as materialized (select * from app.bi_contracts()),
  wk as (select g.n, (v_today + g.n * 7) wf, (v_today + g.n * 7 + 6) wt from generate_series(0, v_w - 1) g(n)),
  ms as (select m.amount, greatest(coalesce(m.due_date, m.accepted_at::date, v_today), v_today) due from public.project_milestones m join public.projects p on p.id = m.project_id join ct on ct.id = p.contract_id where m.acceptance = 'accepted' and m.payment <> 'paid' and p.deleted_at is null),
  pl as (select l.amount, greatest(coalesce(l.due_date, v_today), v_today) due from public.contract_payment_lines l join ct on ct.id = l.contract_id
    where l.status in ('planned', 'due', 'invoiced') and ct.status in ('active', 'suspended') and l.milestone_id is null and not exists (select 1 from public.project_milestones m2 join public.projects p2 on p2.id = m2.project_id where p2.contract_id = ct.id and m2.acceptance = 'accepted' and m2.payment <> 'paid')),
  op as (select weighted, greatest(coalesce(expected_close_date, v_today), v_today) due from app.opportunity_rows(false, null) where deleted_at is null and stage_kind = 'open' and forecast = 'commit')
  select jsonb_build_object('from', v_today, 'weeks', v_w,
    'past_received', (select coalesce(jsonb_agg(jsonb_build_object('week_start', d.ws, 'amount', (select coalesce(sum(i.amount), 0) from public.incomes i where i.org_id = v_org and i.status = 'confirmed' and i.occurred_on between d.ws and d.ws + 6)) order by d.ws), '[]'::jsonb)
      from (select (v_today - g.n * 7) ws from generate_series(1, 4) g(n)) d),
    'forecast', (select coalesce(jsonb_agg(jsonb_build_object('week', wk.n, 'from', wk.wf, 'to', wk.wt,
        'evidenced', (select coalesce(sum(amount), 0) from ms where due between wk.wf and wk.wt or (wk.n = 0 and due <= wk.wt)),
        'scheduled', (select coalesce(sum(amount), 0) from pl where due between wk.wf and wk.wt),
        'assumed', (select coalesce(sum(weighted), 0) from op where due between wk.wf and wk.wt)) order by wk.n), '[]'::jsonb) from wk),
    'definitions', jsonb_build_object('evidenced', 'Có căn cứ: mốc đã nghiệm thu, chưa thu (quá hạn tính vào tuần đầu).', 'scheduled', 'Theo lịch: đợt thanh toán trong hợp đồng đang hiệu lực chưa gắn mốc nghiệm thu — chưa chắc chắn.',
      'assumed', 'Giả định: giá trị cơ hội danh mục “cam kết” nhân xác suất theo ngày chốt dự kiến — chưa ký hợp đồng, chưa có lịch thanh toán; chỉ để tham khảo.')) into v;
  return v;
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['bi_executive', 'bi_customers', 'bi_sales_people', 'bi_products', 'bi_production', 'bi_ar', 'bi_cashflow']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
