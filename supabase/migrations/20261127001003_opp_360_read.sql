-- =====================================================================
-- 1003 · Cơ hội → Sales Pipeline 360 (đọc): nguồn số liệu duy nhất app.opportunity_rows(), danh sách, KPI, chi tiết, dòng thời gian
-- Công thức chuẩn (một nơi):
--   Doanh thu kỳ vọng của cơ hội = giá trị × xác suất / 100 · Open Pipeline = Σ giá trị cơ hội đang mở · Weighted Pipeline = Σ doanh thu kỳ vọng cơ hội đang mở
--   Win Rate = thắng / (thắng + thua) trong kỳ · Pipeline Coverage = Pipeline đủ điều kiện / chỉ tiêu còn lại · Sales Velocity = N × giá trị TB × win rate / chu kỳ TB (365 ngày gần nhất)
-- =====================================================================
create table public.opportunity_label_links (
  org_id uuid not null, opportunity_id uuid not null, label_id uuid not null, created_at timestamptz not null default now(), primary key (opportunity_id, label_id),
  foreign key (org_id, opportunity_id) references public.opportunities(org_id, id) on delete cascade,
  foreign key (org_id, label_id) references public.contact_labels(org_id, id) on delete cascade);
alter table public.opportunity_label_links enable row level security;
revoke all on public.opportunity_label_links from anon, authenticated; grant select on public.opportunity_label_links to authenticated; grant all on public.opportunity_label_links to service_role;
create policy opportunity_label_links_sel on public.opportunity_label_links for select to authenticated using (org_id = app.current_org_id() and app.can_see_opp(opportunity_id));

create or replace function app.opportunity_rows(p_archived boolean default false, p_ids uuid[] default null) returns table (
  id uuid, code text, name text, account_id uuid, account_name text, account_code text, industry_id uuid, industry_name text, contact_id uuid, contact_name text,
  dm_id uuid, dm_name text, dm_verified boolean, source_lead_id uuid, pipeline_id uuid, pipeline_name text, stage_id uuid, stage_name text, stage_color text, stage_kind text, stage_position int,
  base_stage text, expected_days int, opp_type text, source_id uuid, source_name text, owner_id uuid, owner_name text, dept_id uuid, dept_name text, priority text,
  value numeric, subtotal numeric, discount_total numeric, tax_total numeric, probability numeric, weighted numeric, est_cost numeric, gross_profit numeric, margin_pct numeric,
  expected_close_date date, closed_on date, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz, stage_changed_at timestamptz, days_in_stage int, cycle_days int,
  next_step text, next_step_date date, forecast text, price_book_id uuid, price_book_name text, last_activity timestamptz, days_since_activity int,
  overdue boolean, near7 boolean, near30 boolean, stale boolean, quote_count int, quote_status text, quote_code text, quote_accepted boolean, contract_count int, contract_value numeric, order_count int,
  has_dm boolean, pending_approvals int, needs_approval boolean, product_count int, competitor_count int, checklist_done int, checklist_total int, slip_count int,
  labels jsonb, budget_amount numeric, budget_verified boolean, need_verified boolean, big boolean, version int,
  health_score int, health_class text, health_scored boolean, health_evaluable_pct int, risk boolean, score_factors jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_all boolean := app.has_permission('crm.view_all'); v_cost boolean := app.has_permission('opportunities.view_cost');
  v_cfg jsonb := app.opp_cfg(app.current_org_id()); v_w jsonb; v_th jsonb; v_stale int; v_near int; v_minm numeric; v_big numeric;
begin
  if v_org is null or not app.can_crm(false) then return; end if;
  v_w := v_cfg -> 'health_weights'; v_th := v_cfg -> 'health_thresholds'; v_stale := (v_cfg ->> 'stale_days')::int; v_near := (v_cfg ->> 'near_close_days')::int;
  v_minm := (v_cfg ->> 'min_margin_pct')::numeric; v_big := (v_cfg ->> 'big_deal_value')::numeric;
  return query
  with base as (
    select o.* from public.opportunities o where o.org_id = v_org and ((p_archived and o.deleted_at is not null) or (not p_archived and o.deleted_at is null))
      and (p_ids is null or o.id = any (p_ids))
      and (v_all or o.owner_id = auth.uid() or exists (select 1 from public.opportunity_members m where m.opportunity_id = o.id and m.user_id = auth.uid())
           or exists (select 1 from public.accounts a where a.id = o.account_id and a.owner_id = auth.uid()))),
  ln as (select l.opportunity_id oid, count(*) filter (where not l.is_optional)::int n, coalesce(sum(a.net + a.fee_amount) filter (where not l.is_optional), 0) sub, coalesce(sum(a.discount) filter (where not l.is_optional), 0) disc,
      coalesce(sum(a.tax_amount) filter (where not l.is_optional), 0) tax, coalesce(sum(l.unit_cost * l.quantity) filter (where not l.is_optional), 0) cst
    from public.opportunity_products l cross join lateral app.line_calc(l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent) a where l.opportunity_id in (select b.id from base b) group by 1),
  oc as (select c.opportunity_id oid, coalesce(sum(c.amount) filter (where c.basis = 'estimate'), 0) est from public.opportunity_costs c where c.opportunity_id in (select b.id from base b) group by 1),
  act as (select z.oid, max(z.at) at from (
      select a.opportunity_id oid, a.occurred_at at from public.account_activities a where a.opportunity_id in (select b.id from base b)
      union all select n.entity_id, n.created_at from public.crm_notes n where n.entity_type = 'opportunity' and n.deleted_at is null and n.entity_id in (select b.id from base b)
      union all select t.related_id, t.updated_at from public.tasks t where t.related_type = 'opportunity' and t.status = 'completed' and t.deleted_at is null and t.related_id in (select b.id from base b)
      union all select q.opportunity_id, q.sent_at from public.quotes q where q.sent_at is not null and q.deleted_at is null and q.opportunity_id in (select b.id from base b)) z group by 1),
  qt as (select q.opportunity_id oid, count(*)::int n, bool_or(q.status = 'accepted') acc, (array_agg(q.status::text order by q.version desc))[1] st, (array_agg(q.code order by q.version desc))[1] cd,
      bool_or(q.customer_response is not null) resp, (array_agg(q.customer_response order by q.customer_response_at desc nulls last) filter (where q.customer_response is not null))[1] last_resp
    from public.quotes q where q.deleted_at is null and q.opportunity_id in (select b.id from base b) group by 1),
  ct as (select c.opportunity_id oid, count(*) filter (where c.status <> 'cancelled')::int n, coalesce(sum(c.current_value) filter (where c.status in ('active', 'expired')), 0) val,
      (select count(*) from public.orders od where od.contract_id = any (array_agg(c.id)) and od.deleted_at is null)::int ord
    from public.contracts c where c.deleted_at is null and c.opportunity_id in (select b.id from base b) group by 1),
  dm as (select m.opportunity_id oid, bool_or(m.verified) filter (where m.role in ('decision_maker', 'economic_buyer')) ver, bool_or(true) filter (where m.role in ('decision_maker', 'economic_buyer')) any_dm,
      (array_agg(m.contact_id order by m.verified desc) filter (where m.role = 'decision_maker'))[1] dmc
    from public.opportunity_contacts m where m.opportunity_id in (select b.id from base b) group by 1),
  ap as (select a.opportunity_id oid, count(*) filter (where a.status = 'pending')::int pend, count(*)::int tot, (array_agg(a.status order by a.requested_at desc))[1] last_st
    from public.opportunity_approvals a where a.opportunity_id in (select b.id from base b) group by 1),
  ck as (select i.opportunity_id oid, count(*) filter (where i.done)::int done, count(*)::int tot, count(*) filter (where i.required)::int req, count(*) filter (where i.required and i.done)::int req_done
    from public.opportunity_checklist_items i join base b on b.id = i.opportunity_id and b.stage_id = i.stage_id group by 1),
  cp as (select c.opportunity_id oid, count(*)::int n, min(case c.risk_level when 'high' then 1 when 'medium' then 2 else 3 end) worst from public.opportunity_competitors c where c.opportunity_id in (select b.id from base b) group by 1),
  sl as (select h.opportunity_id oid, count(*)::int n from public.opportunity_changes h where h.field = 'expected_close_date' and h.old_value is not null and h.new_value::date > h.old_value::date
      and h.opportunity_id in (select b.id from base b) group by 1),
  lb as (select k.opportunity_id oid, jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name) arr
    from public.opportunity_label_links k join public.contact_labels l on l.id = k.label_id where k.opportunity_id in (select b.id from base b) group by 1),
  x as (
    select b.*, a.name an, a.code ac, a.industry_id aind, ind.name indn, st.name sn, st.color sc, st.kind sk, st.position sp, st.expected_days sed, st.expects_quote seq, pl.name pn,
      lbk.name srcn, pr.full_name own, pr.department_id dpt, dp.name dptn, pb.name pbn,
      coalesce(ln.n, 0) lnn, coalesce(ln.sub, 0) lsub, coalesce(ln.disc, 0) ldisc, coalesce(ln.tax, 0) ltax, coalesce(ln.cst, 0) + coalesce(oc.est, 0) cst,
      coalesce(qt.n, 0) qn, qt.st qst, qt.cd qcd, coalesce(qt.acc, false) qacc, qt.resp qresp, qt.last_resp qlr, coalesce(ct.n, 0) cn, coalesce(ct.val, 0) cval, coalesce(ct.ord, 0) cord,
      coalesce(dm.ver, false) dver, coalesce(dm.any_dm, false) dany, dm.dmc, coalesce(ap.pend, 0) apend, coalesce(ap.tot, 0) atot, ap.last_st alst,
      coalesce(ck.done, 0) kdone, coalesce(ck.tot, 0) ktot, coalesce(ck.req, 0) kreq, coalesce(ck.req_done, 0) kreqd, coalesce(cp.n, 0) cpn, cp.worst cpw, coalesce(sl.n, 0) sln, coalesce(lb.arr, '[]'::jsonb) lbl,
      act.at lact
    from base b join public.accounts a on a.id = b.account_id join public.pipeline_stages st on st.id = b.stage_id join public.sales_pipelines pl on pl.id = b.pipeline_id
      left join public.industries ind on ind.id = a.industry_id left join public.lead_sources lbk on lbk.id = b.source_id left join public.profiles pr on pr.id = b.owner_id
      left join public.departments dp on dp.id = pr.department_id left join public.price_books pb on pb.id = b.price_book_id
      left join ln on ln.oid = b.id left join oc on oc.oid = b.id left join act on act.oid = b.id left join qt on qt.oid = b.id left join ct on ct.oid = b.id left join dm on dm.oid = b.id
      left join ap on ap.oid = b.id left join ck on ck.oid = b.id left join cp on cp.oid = b.id left join sl on sl.oid = b.id left join lb on lb.oid = b.id),
  y as (
    select x.*, (x.sk in ('open', 'hold')) is_open,
      coalesce(v_today - x.lact::date, v_today - x.created_at::date) dsa,
      (x.lsub > 0 and x.cst > 0) cost_known, case when x.lsub > 0 then round((x.lsub - x.cst) / x.lsub * 100, 1) end mgn,
      -- các yếu tố điểm sức khỏe: (khóa, nhãn, điểm, có đánh giá được, giá trị, hành động đề xuất)
      array[
        jsonb_build_object('key', 'activity', 'label', 'Tương tác gần đây', 'evaluable', x.sk = 'open' and (x.lact is not null or x.created_at::date <= v_today - 2),
          'score', case when coalesce(v_today - x.lact::date, v_today - x.created_at::date) <= v_stale / 2.0 then 100 when coalesce(v_today - x.lact::date, v_today - x.created_at::date) <= v_stale then 70
                        when coalesce(v_today - x.lact::date, v_today - x.created_at::date) <= v_stale * 2 then 40 else 10 end,
          'value', coalesce(v_today - x.lact::date, v_today - x.created_at::date), 'action', 'Gọi hoặc gặp khách để cập nhật tình hình và ghi nhận tương tác'),
        jsonb_build_object('key', 'stage_age', 'label', 'Thời gian ở giai đoạn hiện tại', 'evaluable', x.sk = 'open' and x.sed is not null,
          'score', case when x.sed is null then null when (v_today - x.stage_changed_at::date) <= x.sed then 100 when (v_today - x.stage_changed_at::date) <= x.sed * 1.5 then 60 when (v_today - x.stage_changed_at::date) <= x.sed * 2 then 30 else 0 end,
          'value', v_today - x.stage_changed_at::date, 'target', x.sed, 'action', 'Hoàn tất việc còn dang dở của giai đoạn hoặc xác định lý do cơ hội đứng yên'),
        jsonb_build_object('key', 'close_date', 'label', 'Ngày dự kiến chốt', 'evaluable', x.sk = 'open' and x.expected_close_date is not null,
          'score', case when x.expected_close_date is null then null when x.expected_close_date < v_today then 0 when x.expected_close_date <= v_today + 90 then 100 else 70 end,
          'value', x.expected_close_date, 'action', 'Cập nhật lại ngày dự kiến chốt theo tiến độ thực tế'),
        jsonb_build_object('key', 'next_step', 'label', 'Bước hành động tiếp theo', 'evaluable', x.sk = 'open',
          'score', case when nullif(trim(coalesce(x.next_step, '')), '') is null then 0 when x.next_step_date is not null and x.next_step_date < v_today then 30 else 100 end,
          'value', x.next_step, 'action', 'Đặt bước tiếp theo cụ thể kèm ngày thực hiện'),
        jsonb_build_object('key', 'decision_maker', 'label', 'Người ra quyết định', 'evaluable', x.sk = 'open',
          'score', case when x.dver then 100 when x.dany then 50 when x.contact_id is not null then 25 else 0 end, 'value', case when x.dver then 'đã xác minh' when x.dany then 'chưa xác minh' end,
          'action', 'Xác định và xác minh người ra quyết định / phê duyệt ngân sách trong Buying Committee'),
        jsonb_build_object('key', 'budget', 'label', 'Ngân sách khách hàng', 'evaluable', x.sk = 'open', 'score', case when x.budget_verified then 100 when coalesce(x.budget_amount, 0) > 0 then 50 else 0 end,
          'value', case when x.budget_verified then 'đã xác minh' when coalesce(x.budget_amount, 0) > 0 then 'chưa xác minh' end, 'action', 'Xác minh ngân sách với khách hàng'),
        jsonb_build_object('key', 'need', 'label', 'Nhu cầu khách hàng', 'evaluable', x.sk = 'open', 'score', case when x.need_verified then 100 when nullif(trim(coalesce(x.needs, '')), '') is not null then 50 else 0 end,
          'value', case when x.need_verified then 'đã xác minh' when nullif(trim(coalesce(x.needs, '')), '') is not null then 'chưa xác minh' end, 'action', 'Ghi nhận và xác minh nhu cầu / vấn đề cần giải quyết'),
        jsonb_build_object('key', 'checklist', 'label', 'Tiến độ checklist bán hàng', 'evaluable', x.sk = 'open' and x.kreq > 0, 'score', case when x.kreq = 0 then null else round(x.kreqd::numeric / x.kreq * 100) end,
          'value', x.kreqd || '/' || x.kreq, 'action', 'Hoàn thành các mục bắt buộc của checklist giai đoạn'),
        jsonb_build_object('key', 'quote', 'label', 'Tình trạng báo giá', 'evaluable', x.sk = 'open' and (x.seq or x.qn > 0),
          'score', case when x.qacc then 100 when x.qst = 'sent' then 70 when x.qst = 'approved' then 60 when x.qst in ('draft', 'pending_approval') then 40 when x.qst in ('rejected', 'expired') then 10 else 0 end,
          'value', x.qst, 'action', 'Lập và gửi báo giá, theo dõi phản hồi của khách'),
        jsonb_build_object('key', 'response', 'label', 'Phản hồi của khách hàng', 'evaluable', x.sk = 'open' and coalesce(x.qresp, false), 'score', case when x.qlr = 'accepted' then 100 else 0 end,
          'value', x.qlr, 'action', 'Tìm hiểu lý do khách từ chối báo giá và đề xuất phương án mới'),
        jsonb_build_object('key', 'slip', 'label', 'Số lần dời ngày chốt', 'evaluable', x.sk = 'open', 'score', case x.sln when 0 then 100 when 1 then 70 when 2 then 40 else 10 end,
          'value', x.sln, 'action', 'Xác nhận lại tiến độ quyết định của khách trước khi dời tiếp'),
        jsonb_build_object('key', 'competitor', 'label', 'Rủi ro cạnh tranh', 'evaluable', x.sk = 'open' and x.cpn > 0, 'score', case x.cpw when 1 then 20 when 2 then 60 else 100 end,
          'value', x.cpn, 'action', 'Cập nhật chiến lược xử lý đối thủ'),
        jsonb_build_object('key', 'approval', 'label', 'Trạng thái phê duyệt', 'evaluable', x.sk = 'open' and x.atot > 0, 'score', case when x.apend > 0 then 50 when x.alst = 'rejected' then 0 else 100 end,
          'value', x.alst, 'action', 'Theo dõi / bổ sung hồ sơ cho yêu cầu phê duyệt'),
        jsonb_build_object('key', 'finance', 'label', 'Điều kiện tài chính', 'evaluable', x.sk = 'open' and x.lsub > 0 and x.cst > 0,
          'score', case when x.lsub > 0 and (x.lsub - x.cst) / x.lsub * 100 >= v_minm then 100 else 30 end, 'value', case when v_cost then round((x.lsub - x.cst) / nullif(x.lsub, 0) * 100, 1) end,
          'action', 'Rà soát chiết khấu / chi phí để đạt biên lợi nhuận tối thiểu')] fa
    from x)
  select y.id, y.code, y.name, y.account_id, y.an, y.ac, y.aind, y.indn, y.contact_id,
    (select trim(c.last_name || ' ' || c.first_name) from public.contacts c where c.id = y.contact_id), y.dmc,
    (select trim(c.last_name || ' ' || c.first_name) from public.contacts c where c.id = y.dmc), y.dver, y.source_lead_id, y.pipeline_id, y.pn, y.stage_id, y.sn, y.sc, y.sk, y.sp, y.stage::text, y.sed,
    y.opp_type, y.source_id, y.srcn, y.owner_id, y.own, y.dpt, y.dptn, y.priority,
    y.expected_revenue, case when y.lnn > 0 then y.lsub else y.expected_revenue end, y.ldisc, y.ltax, y.win_probability, round(y.expected_revenue * y.win_probability / 100, 2),
    case when v_cost and y.cst > 0 then y.cst end, case when v_cost and y.cost_known then round(y.lsub - y.cst, 2) end, case when v_cost then y.mgn end,
    y.expected_close_date, y.closed_on, y.created_at, y.updated_at, y.deleted_at, y.stage_changed_at, (v_today - y.stage_changed_at::date)::int,
    case when y.sk = 'won' then (y.closed_on - y.created_at::date) else (v_today - y.created_at::date) end::int,
    y.next_step, y.next_step_date, y.forecast::text, y.price_book_id, y.pbn, y.lact, y.dsa::int,
    (y.sk = 'open' and y.expected_close_date is not null and y.expected_close_date < v_today), (y.sk = 'open' and y.expected_close_date between v_today and v_today + 7),
    (y.sk = 'open' and y.expected_close_date between v_today and v_today + 30), (y.sk = 'open' and y.dsa >= v_stale),
    y.qn, y.qst, y.qcd, y.qacc, y.cn, y.cval, y.cord, y.dany, y.apend, (y.sk = 'open' and (y.apend > 0 or coalesce(array_length(app.opp_needs(y.id), 1), 0) > 0)), y.lnn, y.cpn, y.kdone, y.ktot, y.sln, y.lbl,
    y.budget_amount, y.budget_verified, y.need_verified, (y.expected_revenue >= v_big and v_big > 0), y.version,
    h.score, case when h.score is null then null when h.score >= (v_th ->> 'healthy')::int then 'healthy' when h.score >= (v_th ->> 'progressing')::int then 'progressing' when h.score >= (v_th ->> 'watch')::int then 'watch'
      when h.score >= (v_th ->> 'risk')::int then 'risk' else 'high_risk' end, h.score is not null, h.ev_pct,
    (h.score is not null and h.score < (v_th ->> 'watch')::int), h.factors
  from y cross join lateral (
    select case when sum(wt) filter (where ev) is null or sum(wt) filter (where ev) < 0.4 * (select sum(je.value::numeric) from jsonb_each_text(v_w) je) or not y.is_open or y.sk = 'hold' or (y.lact is null and (v_today - y.created_at::date) < 2) then null
                else round(sum(sc * wt) filter (where ev) / sum(wt) filter (where ev))::int end score,
      round(coalesce(sum(wt) filter (where ev), 0) / nullif((select sum(je.value::numeric) from jsonb_each_text(v_w) je), 0) * 100)::int ev_pct,
      jsonb_agg(jsonb_build_object('key', f ->> 'key', 'label', f ->> 'label', 'score', case when ev then sc end, 'weight', wt, 'evaluable', ev,
        'value', case when f ->> 'key' = 'finance' and not v_cost then null else f -> 'value' end, 'target', f -> 'target', 'action', f ->> 'action')) factors
    from (select f, coalesce((v_w ->> (f ->> 'key'))::numeric, 0) wt, coalesce((f ->> 'evaluable')::boolean, false) and (f ->> 'score') is not null ev, coalesce((f ->> 'score')::numeric, 0) sc from unnest(y.fa) f) q) h;
end $$;
revoke all on function app.opportunity_rows(boolean, uuid[]) from public, anon, authenticated;
