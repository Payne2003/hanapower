-- =====================================================================
-- 0991 · Tài khoản 360 — hàm tính số liệu, danh sách / KPI / chi tiết và thao tác ghi (qua RPC, kiểm tra quyền ở CSDL)
-- =====================================================================

create or replace function app.jsonb_text_arr(p jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array(select nullif(trim(x), '') from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x where nullif(trim(x), '') is not null), '{}')
$$;

-- ---------------------------------------------------------------------
-- 1. Một dòng / tài khoản + số liệu tổng hợp + điểm (đọc từ dữ liệu thật). Tiền chỉ trả cho người có finance.view.
--    Điểm tính theo cấu hình của doanh nghiệp; thiếu dữ liệu → scored = false (không tự bịa điểm).
-- ---------------------------------------------------------------------
create or replace function app.account_rows(p_archived boolean default false, p_ids uuid[] default null) returns table (
  id uuid, code text, name text, short_name text, type public.account_type, segment text, industry_id uuid, industry_name text,
  employee_count int, tax_code text, phone text, email text, website text, address text, representative text,
  owner_id uuid, owner_name text, owner_depts text[], stage public.account_stage, stage_changed_at timestamptz, priority text, is_active boolean,
  province text, credit_limit numeric, next_care_date date, source_id uuid, parent_account_id uuid, note text,
  primary_contact_id uuid, primary_contact_name text, contact_count int,
  created_at timestamptz, updated_at timestamptz, deleted_at timestamptz,
  contract_count int, contract_value numeric, contract_active int, next_expiry date, expiring30 boolean,
  project_total int, project_active int, project_done int, project_late int,
  opp_open int, opp_open_value numeric, opp_weighted numeric, opp_won int, opp_lost int,
  revenue numeric, revenue_month numeric, revenue_prev_month numeric, debt numeric, debt_overdue numeric, max_overdue_days int,
  last_interaction timestamptz, uncared boolean,
  score int, tier text, scored boolean, score_factors jsonb, money_ok boolean
) language sql stable security definer set search_path = '' as $$
  with ctx as (
    select app.current_org_id() org, app.today() d, auth.uid() me, app.has_permission('crm.view_all') v_all, app.has_permission('finance.view') money,
      coalesce(s.weights, '{"revenue":20,"frequency":10,"payment":20,"debt":15,"interaction":15,"contract":10,"renewal":10}'::jsonb) w,
      coalesce(s.thresholds, '{"vip":85,"strategic":75,"high_potential":65,"normal":45,"needs_care":30}'::jsonb) th,
      coalesce(s.revenue_target, 500000000) rt, coalesce(s.contract_target, 1000000000) ctg, coalesce(s.stale_days, 30) sd
    from (select 1) x left join public.account_score_settings s on s.org_id = app.current_org_id()
  ),
  base as (
    select a.* from public.accounts a, ctx
    where app.can_crm(false) and a.org_id = ctx.org and ((p_archived and a.deleted_at is not null and app.has_permission('crm.archive')) or (not p_archived and a.deleted_at is null))
      and (ctx.v_all or a.owner_id = ctx.me) and (p_ids is null or a.id = any (p_ids))
  ),
  ct as (
    select o.account_id acc, (count(*) filter (where c.status in ('pending', 'active', 'expired', 'terminated')))::int n,
      coalesce(sum(c.current_value) filter (where c.status in ('active', 'expired')), 0) val,
      (count(*) filter (where c.status = 'active'))::int act, (count(*) filter (where c.status in ('active', 'expired')))::int signed_n,
      min(c.expiry_date) filter (where c.status = 'active' and c.expiry_date >= (select d from ctx)) nexp
    from public.contracts c join public.opportunities o on o.id = c.opportunity_id
    where c.deleted_at is null and o.account_id in (select b.id from base b) group by 1),
  pj as (
    select p.customer_id acc, count(*)::int total, (count(*) filter (where p.stage in ('planning', 'in_progress', 'acceptance')))::int act,
      (count(*) filter (where p.stage = 'completed'))::int done,
      (count(*) filter (where p.end_date < (select d from ctx) and p.stage not in ('completed', 'cancelled')))::int late
    from public.projects p where p.deleted_at is null and p.customer_id in (select b.id from base b) and app.can_view_project(p.id) group by 1),
  op as (
    select o.account_id acc, (count(*) filter (where o.stage not in ('won', 'lost')))::int open_n,
      coalesce(sum(o.expected_revenue) filter (where o.stage not in ('won', 'lost')), 0) open_val,
      coalesce(sum(o.expected_revenue * o.win_probability / 100) filter (where o.stage not in ('won', 'lost')), 0) weighted,
      (count(*) filter (where o.stage = 'won'))::int won, (count(*) filter (where o.stage = 'lost'))::int lost
    from public.opportunities o where o.deleted_at is null and o.account_id in (select b.id from base b) group by 1),
  inc as (
    select p.customer_id acc, coalesce(sum(i.amount), 0) rev,
      coalesce(sum(i.amount) filter (where date_trunc('month', i.occurred_on) = date_trunc('month', (select d from ctx))), 0) rev_m,
      coalesce(sum(i.amount) filter (where date_trunc('month', i.occurred_on) = date_trunc('month', (select d from ctx) - interval '1 month')), 0) rev_pm,
      (count(*) filter (where i.occurred_on > (select d from ctx) - 365))::int n12
    from public.incomes i join public.projects p on p.id = i.project_id
    where i.status = 'confirmed' and p.customer_id in (select b.id from base b) group by 1),
  ms as (
    select p.customer_id acc, coalesce(sum(m.amount) filter (where m.payment <> 'paid'), 0) debt,
      coalesce(sum(m.amount) filter (where m.payment <> 'paid' and m.due_date < (select d from ctx)), 0) over_amt,
      max((select d from ctx) - m.due_date) filter (where m.payment <> 'paid' and m.due_date < (select d from ctx)) max_days,
      (count(*) filter (where m.payment = 'paid' and m.due_date is not null))::int paid_n,
      (count(*) filter (where m.payment = 'paid' and m.due_date is not null and m.paid_at::date <= m.due_date))::int ontime_n,
      coalesce(sum(m.amount), 0) total_amt
    from public.project_milestones m join public.projects p on p.id = m.project_id
    where p.deleted_at is null and p.customer_id in (select b.id from base b) group by 1),
  ia as (
    select z.acc, max(z.t) t from (
      select x.account_id acc, x.occurred_at t from public.account_activities x where x.account_id in (select b.id from base b)
      union all select n.entity_id, n.created_at from public.crm_notes n where n.entity_type = 'account' and n.deleted_at is null and n.entity_id in (select b.id from base b)
      union all select t.related_id, t.updated_at from public.tasks t where t.related_type = 'account' and t.status = 'completed' and t.deleted_at is null and t.related_id in (select b.id from base b)
    ) z group by 1),
  cc as (
    select c.account_id acc, count(*)::int n, (array_agg(c.id order by c.is_primary desc, c.created_at))[1] pid,
      (array_agg(trim(c.first_name || ' ' || c.last_name) order by c.is_primary desc, c.created_at))[1] pname
    from public.contacts c where c.deleted_at is null and c.account_id in (select b.id from base b) group by 1)
  select a.id, a.code, a.name, a.short_name, a.type, a.segment, a.industry_id, ind.name, a.employee_count, a.tax_code,
    a.phones[1], a.emails[1], a.websites[1], a.billing_address, a.representative,
    a.owner_id, pr.full_name,
    array(select d.name from public.user_departments_positions u join public.departments d on d.id = u.department_id where u.user_id = a.owner_id order by u.sort_order, d.name),
    a.stage, a.stage_changed_at, a.priority, a.is_active, a.province, case when ctx.money then a.credit_limit end, a.next_care_date, a.source_id, a.parent_account_id, a.note,
    cc.pid, cc.pname, coalesce(cc.n, 0), a.created_at, a.updated_at, a.deleted_at,
    coalesce(ct.n, 0), coalesce(ct.val, 0), coalesce(ct.act, 0), ct.nexp, coalesce(ct.nexp <= ctx.d + 30, false),
    coalesce(pj.total, 0), coalesce(pj.act, 0), coalesce(pj.done, 0), coalesce(pj.late, 0),
    coalesce(op.open_n, 0), coalesce(op.open_val, 0), coalesce(op.weighted, 0), coalesce(op.won, 0), coalesce(op.lost, 0),
    case when ctx.money then coalesce(inc.rev, 0) end, case when ctx.money then coalesce(inc.rev_m, 0) end, case when ctx.money then coalesce(inc.rev_pm, 0) end,
    case when ctx.money then coalesce(ms.debt, 0) end, case when ctx.money then coalesce(ms.over_amt, 0) end, case when ctx.money then ms.max_days end,
    ia.t,
    (a.type = 'customer' and a.is_active and a.stage <> 'churned' and (ia.t is null or ia.t::date < ctx.d - ctx.sd)),
    case when sc.scored then round(sc.score)::int end,
    case when not sc.scored then null
         when sc.score >= (ctx.th ->> 'vip')::numeric then 'vip' when sc.score >= (ctx.th ->> 'strategic')::numeric then 'strategic'
         when sc.score >= (ctx.th ->> 'high_potential')::numeric then 'high_potential' when sc.score >= (ctx.th ->> 'normal')::numeric then 'normal'
         when sc.score >= (ctx.th ->> 'needs_care')::numeric then 'needs_care' else 'churn_risk' end,
    sc.scored,
    jsonb_build_array(
      jsonb_build_object('key', 'revenue', 'label', 'Doanh thu', 'score', round(sc.f_rev), 'weight', sc.w_rev, 'evaluable', true, 'value', case when ctx.money then inc.rev end, 'target', case when ctx.money then ctx.rt end),
      jsonb_build_object('key', 'frequency', 'label', 'Tần suất giao dịch (12 tháng)', 'score', round(sc.f_freq), 'weight', sc.w_freq, 'evaluable', true, 'value', coalesce(inc.n12, 0), 'target', 6),
      jsonb_build_object('key', 'payment', 'label', 'Lịch sử thanh toán đúng hạn', 'score', round(sc.f_pay), 'weight', sc.w_pay, 'evaluable', sc.f_pay is not null, 'value', ms.ontime_n, 'target', ms.paid_n),
      jsonb_build_object('key', 'debt', 'label', 'Tình trạng công nợ quá hạn', 'score', round(sc.f_debt), 'weight', sc.w_debt, 'evaluable', sc.f_debt is not null, 'value', case when ctx.money then ms.over_amt end, 'target', case when ctx.money then ms.total_amt end),
      jsonb_build_object('key', 'interaction', 'label', 'Tương tác gần đây', 'score', sc.f_int, 'weight', sc.w_int, 'evaluable', true, 'value', case when ia.t is null then null else ctx.d - ia.t::date end, 'target', 30),
      jsonb_build_object('key', 'contract', 'label', 'Giá trị hợp đồng', 'score', round(sc.f_con), 'weight', sc.w_con, 'evaluable', true, 'value', coalesce(ct.val, 0), 'target', ctx.ctg),
      jsonb_build_object('key', 'renewal', 'label', 'Khả năng tái ký (số hợp đồng đã ký)', 'score', sc.f_ren, 'weight', sc.w_ren, 'evaluable', sc.f_ren is not null, 'value', coalesce(ct.signed_n, 0), 'target', 2),
      jsonb_build_object('key', 'satisfaction', 'label', 'Mức độ hài lòng', 'score', null, 'weight', 0, 'evaluable', false, 'value', null, 'target', null)
    ),
    ctx.money
  from base a
  cross join ctx
  left join public.industries ind on ind.id = a.industry_id
  left join public.profiles pr on pr.id = a.owner_id
  left join ct on ct.acc = a.id left join pj on pj.acc = a.id left join op on op.acc = a.id
  left join inc on inc.acc = a.id left join ms on ms.acc = a.id left join ia on ia.acc = a.id left join cc on cc.acc = a.id
  cross join lateral (
    select
      (coalesce(ct.signed_n, 0) + coalesce(pj.total, 0) > 0 or coalesce(inc.rev, 0) > 0) biz,  -- chỉ chấm điểm khi đã có giao dịch thật (hợp đồng đã ký, dự án hoặc khoản thu)
      least(100, coalesce(inc.rev, 0) / ctx.rt * 100) f_rev,
      least(100, coalesce(inc.n12, 0) / 6.0 * 100) f_freq,
      case when coalesce(ms.paid_n, 0) > 0 then ms.ontime_n::numeric / ms.paid_n * 100 end f_pay,
      case when coalesce(ms.total_amt, 0) > 0 then greatest(0, 100 - coalesce(ms.over_amt, 0) / ms.total_amt * 200) end f_debt,
      (case when ia.t is null then 0 when ctx.d - ia.t::date <= 7 then 100 when ctx.d - ia.t::date <= 30 then 75 when ctx.d - ia.t::date <= 60 then 50 when ctx.d - ia.t::date <= 90 then 25 else 0 end) f_int,
      least(100, coalesce(ct.val, 0) / ctx.ctg * 100) f_con,
      (case when coalesce(ct.signed_n, 0) >= 2 then 100 when coalesce(ct.act, 0) >= 1 then 60 when coalesce(ct.signed_n, 0) = 1 then 40 end) f_ren,
      coalesce((ctx.w ->> 'revenue')::numeric, 0) w_rev, coalesce((ctx.w ->> 'frequency')::numeric, 0) w_freq, coalesce((ctx.w ->> 'payment')::numeric, 0) w_pay,
      coalesce((ctx.w ->> 'debt')::numeric, 0) w_debt, coalesce((ctx.w ->> 'interaction')::numeric, 0) w_int, coalesce((ctx.w ->> 'contract')::numeric, 0) w_con,
      coalesce((ctx.w ->> 'renewal')::numeric, 0) w_ren
  ) f
  cross join lateral (
    select f.biz, f.f_rev, f.f_freq, f.f_pay, f.f_debt, f.f_int, f.f_con, f.f_ren, f.w_rev, f.w_freq, f.w_pay, f.w_debt, f.w_int, f.w_con, f.w_ren,
      (f.w_rev + f.w_freq + f.w_int + f.w_con + case when f.f_pay is not null then f.w_pay else 0 end + case when f.f_debt is not null then f.w_debt else 0 end
        + case when f.f_ren is not null then f.w_ren else 0 end) w_eval,
      (f.w_rev + f.w_freq + f.w_pay + f.w_debt + f.w_int + f.w_con + f.w_ren) w_all
  ) g
  cross join lateral (
    select g.f_rev, g.f_freq, g.f_pay, g.f_debt, g.f_int, g.f_con, g.f_ren, g.w_rev, g.w_freq, g.w_pay, g.w_debt, g.w_int, g.w_con, g.w_ren,
      (g.biz and g.w_eval > 0 and g.w_all > 0 and g.w_eval >= g.w_all * 0.5) scored,
      case when g.w_eval > 0 then (g.f_rev * g.w_rev + g.f_freq * g.w_freq + g.f_int * g.w_int + g.f_con * g.w_con
        + coalesce(g.f_pay * g.w_pay, 0) + coalesce(g.f_debt * g.w_debt, 0) + coalesce(g.f_ren * g.w_ren, 0)) / g.w_eval end score
  ) sc
$$;

-- ---------------------------------------------------------------------
-- 2. Danh sách (lọc / tìm / sắp xếp / phân trang ở CSDL) + số đếm góc nhìn nhanh + tổng trên cả tập lọc
-- ---------------------------------------------------------------------
create or replace function public.account_list(p_q text default null, p_view text default null, p_f jsonb default '{}'::jsonb, p_mode text default 'and',
  p_archived boolean default false, p_ids uuid[] default null, p_sort text default 'name', p_dir text default 'asc', p_limit int default 20, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_q text := nullif(trim(coalesce(p_q, '')), ''); v_like text;
  v_view text; v_adv text[] := '{}'; v_f jsonb := coalesce(p_f, '{}'::jsonb); v_order text; v_res jsonb;
  v_lim int := least(greatest(coalesce(p_limit, 20), 1), 5000); v_off int := greatest(coalesce(p_offset, 0), 0); v_stale int;
  v_arr text[]; v_tmp text;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem khách hàng' using errcode = '42501'; end if;
  if p_archived and not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền xem khách hàng đã lưu trữ' using errcode = '42501'; end if;
  select coalesce((select stale_days from public.account_score_settings where org_id = v_org), 30) into v_stale;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_order := (case p_sort when 'code' then 'f.code' when 'type' then 'f.type::text' when 'stage' then 'f.stage::text' when 'priority' then $o$(case f.priority when 'high' then 3 when 'normal' then 2 else 1 end)$o$
    when 'owner' then 'f.owner_name' when 'score' then 'f.score' when 'revenue' then 'f.revenue' when 'debt' then 'f.debt' when 'contracts' then 'f.contract_count'
    when 'projects' then 'f.project_active' when 'interaction' then 'f.last_interaction' when 'care' then 'f.next_care_date' when 'created' then 'f.created_at'
    when 'updated' then 'f.updated_at' when 'industry' then 'f.industry_name' when 'province' then 'f.province' when 'value' then 'f.contract_value' else 'f.name' end)
    || case when lower(coalesce(p_dir, 'asc')) = 'desc' then ' desc nulls last' else ' asc nulls last' end || ', f.name, f.id';
  v_view := case coalesce(p_view, '')
    when 'customers' then $c$f.type = 'customer'$c$
    when 'active' then $c$f.type = 'customer' and f.is_active and f.stage in ('signed', 'implementing', 'caring', 'renewed')$c$
    when 'potential' then $c$f.type = 'customer' and f.is_active and f.stage in ('prospect', 'approached', 'consulting', 'quoted', 'negotiating')$c$
    when 'vip' then $c$f.tier = 'vip'$c$
    when 'churn_risk' then $c$f.tier = 'churn_risk'$c$
    when 'churned' then $c$f.stage = 'churned'$c$
    when 'partners' then $c$f.type = 'partner'$c$
    when 'competitors' then $c$f.type = 'competitor'$c$
    when 'new_month' then format($c$f.created_at::date >= %L::date$c$, date_trunc('month', v_today)::date)
    when 'has_debt' then 'coalesce(f.debt, 0) > 0'
    when 'overdue_debt' then 'coalesce(f.debt_overdue, 0) > 0'
    when 'expiring' then 'f.expiring30'
    when 'uncared' then 'f.uncared'
    when 'mine' then format('f.owner_id = %L::uuid', auth.uid())
    else 'true' end;

  -- Bộ lọc nâng cao (mỗi khóa → một điều kiện; ghép AND hoặc OR). Giá trị được ép kiểu trước khi đưa vào câu lệnh.
  if jsonb_typeof(v_f -> 'types') = 'array' and jsonb_array_length(v_f -> 'types') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'types') x where x in ('customer', 'competitor', 'partner'));
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.type::text = any (%L::text[])', v_arr); end if;
  end if;
  if jsonb_typeof(v_f -> 'stages') = 'array' and jsonb_array_length(v_f -> 'stages') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'stages') x where x in ('prospect', 'approached', 'consulting', 'quoted', 'negotiating', 'signed', 'implementing', 'caring', 'renewed', 'churned'));
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.stage::text = any (%L::text[])', v_arr); end if;
  end if;
  if nullif(v_f ->> 'owner', '') = 'none' then v_adv := array_append(v_adv, 'f.owner_id is null'::text);
  elsif nullif(v_f ->> 'owner', '') is not null then v_adv := v_adv || format('f.owner_id = %L::uuid', v_f ->> 'owner'); end if;
  if nullif(v_f ->> 'dept', '') is not null then
    v_adv := v_adv || format('exists (select 1 from public.user_departments_positions u where u.user_id = f.owner_id and u.department_id = %L::uuid)', v_f ->> 'dept');
  end if;
  if nullif(v_f ->> 'segment', '') is not null then v_adv := v_adv || format('f.segment = %L', v_f ->> 'segment'); end if;
  if nullif(v_f ->> 'priority', '') is not null then v_adv := v_adv || format('f.priority = %L', v_f ->> 'priority'); end if;
  if nullif(v_f ->> 'industry', '') is not null then v_adv := v_adv || format('f.industry_id = %L::uuid', v_f ->> 'industry'); end if;
  if nullif(v_f ->> 'province', '') is not null then v_adv := v_adv || format('f.province ilike %L', '%' || replace(replace(replace(v_f ->> 'province', '\', '\\'), '%', '\%'), '_', '\_') || '%'); end if;
  if nullif(v_f ->> 'tier', '') is not null then v_adv := v_adv || format('f.tier = %L', v_f ->> 'tier'); end if;
  if nullif(v_f ->> 'rev_min', '') is not null then v_adv := v_adv || format('f.revenue >= %L::numeric', v_f ->> 'rev_min'); end if;
  if nullif(v_f ->> 'rev_max', '') is not null then v_adv := v_adv || format('f.revenue <= %L::numeric', v_f ->> 'rev_max'); end if;
  if nullif(v_f ->> 'debt_min', '') is not null then v_adv := v_adv || format('f.debt >= %L::numeric', v_f ->> 'debt_min'); end if;
  if nullif(v_f ->> 'debt_max', '') is not null then v_adv := v_adv || format('f.debt <= %L::numeric', v_f ->> 'debt_max'); end if;
  if nullif(v_f ->> 'value_min', '') is not null then v_adv := v_adv || format('f.contract_value >= %L::numeric', v_f ->> 'value_min'); end if;
  if nullif(v_f ->> 'value_max', '') is not null then v_adv := v_adv || format('f.contract_value <= %L::numeric', v_f ->> 'value_max'); end if;
  if nullif(v_f ->> 'score_min', '') is not null then v_adv := v_adv || format('f.score >= %L::int', v_f ->> 'score_min'); end if;
  if nullif(v_f ->> 'score_max', '') is not null then v_adv := v_adv || format('f.score <= %L::int', v_f ->> 'score_max'); end if;
  if nullif(v_f ->> 'created_from', '') is not null then v_adv := v_adv || format('f.created_at::date >= %L::date', v_f ->> 'created_from'); end if;
  if nullif(v_f ->> 'created_to', '') is not null then v_adv := v_adv || format('f.created_at::date <= %L::date', v_f ->> 'created_to'); end if;
  if nullif(v_f ->> 'interact_from', '') is not null then v_adv := v_adv || format('f.last_interaction::date >= %L::date', v_f ->> 'interact_from'); end if;
  if nullif(v_f ->> 'interact_to', '') is not null then v_adv := v_adv || format('f.last_interaction::date <= %L::date', v_f ->> 'interact_to'); end if;
  if coalesce(v_f ->> 'uncared', '') = 'true' then v_adv := array_append(v_adv, 'f.uncared'::text); end if;
  if coalesce(v_f ->> 'expiring', '') = 'true' then v_adv := array_append(v_adv, 'f.expiring30'::text); end if;
  if coalesce(v_f ->> 'overdue', '') = 'true' then v_adv := array_append(v_adv, 'coalesce(f.debt_overdue, 0) > 0'::text); end if;
  v_tmp := case when coalesce(array_length(v_adv, 1), 0) = 0 then 'true' else '(' || array_to_string(v_adv, case when lower(coalesce(p_mode, 'and')) = 'or' then ' or ' else ' and ' end) || ')' end;

  execute format($f$
    with r as materialized (select * from app.account_rows($1, null)),
    f as (
      select f.* from r as f
      where (%s) and %s
        and ($2::text is null or f.name ilike $2 or f.code ilike $2 or coalesce(f.tax_code, '') ilike $2 or coalesce(f.short_name, '') ilike $2 or coalesce(f.representative, '') ilike $2
             or exists (select 1 from public.accounts s where s.id = f.id and (array_to_string(s.phones, ' ') ilike $2 or array_to_string(s.emails, ' ') ilike $2 or array_to_string(s.websites, ' ') ilike $2))
             or exists (select 1 from public.contacts c where c.account_id = f.id and c.deleted_at is null and (trim(c.first_name || ' ' || c.last_name) ilike $2)))
        and ($3::uuid[] is null or f.id = any ($3))
    )
    select jsonb_build_object(
      'total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(t) - 'score_factors' - 'note') from (select f.* from f order by %s limit $4 offset $5) t), '[]'::jsonb),
      'sums', (select jsonb_build_object('revenue', sum(f.revenue), 'debt', sum(f.debt), 'contract_value', sum(f.contract_value)) from f),
      'counts', (select jsonb_build_object(
          'all', count(*), 'customers', count(*) filter (where f.type = 'customer'),
          'active', count(*) filter (where f.type = 'customer' and f.is_active and f.stage in ('signed', 'implementing', 'caring', 'renewed')),
          'potential', count(*) filter (where f.type = 'customer' and f.is_active and f.stage in ('prospect', 'approached', 'consulting', 'quoted', 'negotiating')),
          'vip', count(*) filter (where f.tier = 'vip'), 'churn_risk', count(*) filter (where f.tier = 'churn_risk'), 'churned', count(*) filter (where f.stage = 'churned'),
          'partners', count(*) filter (where f.type = 'partner'), 'competitors', count(*) filter (where f.type = 'competitor'),
          'new_month', count(*) filter (where f.created_at::date >= %L::date), 'has_debt', count(*) filter (where coalesce(f.debt, 0) > 0),
          'overdue_debt', count(*) filter (where coalesce(f.debt_overdue, 0) > 0), 'expiring', count(*) filter (where f.expiring30),
          'uncared', count(*) filter (where f.uncared), 'mine', count(*) filter (where f.owner_id = %L::uuid)) from r as f)
    )$f$, v_view, v_tmp, v_order, date_trunc('month', v_today)::date, auth.uid())
    into v_res using p_archived, v_like, p_ids, v_lim, v_off;
  return v_res;
end $$;

-- KPI tổng quan (mỗi chỉ số bấm vào lọc danh sách theo khóa `key`). Chỉ so sánh kỳ trước khi có dữ liệu thật để so sánh.
create or replace function public.account_kpis() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_m date := date_trunc('month', app.today())::date; v_pm date := (date_trunc('month', app.today()) - interval '1 month')::date;
  v_res jsonb; v_money boolean := app.has_permission('finance.view');
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem khách hàng' using errcode = '42501'; end if;
  with r as materialized (select * from app.account_rows(false, null)),
  w as (select
      count(*) total, count(*) filter (where type = 'customer') customers,
      count(*) filter (where type = 'customer' and is_active and stage in ('signed', 'implementing', 'caring', 'renewed')) active_n,
      count(*) filter (where type = 'customer' and is_active and stage in ('prospect', 'approached', 'consulting', 'quoted', 'negotiating')) potential,
      count(*) filter (where tier = 'vip') vip, count(*) filter (where tier = 'churn_risk') churn_risk, count(*) filter (where stage = 'churned') churned,
      count(*) filter (where type = 'partner') partners, count(*) filter (where type = 'competitor') competitors,
      count(*) filter (where created_at::date >= v_m) new_m, count(*) filter (where created_at::date >= v_pm and created_at::date < v_m) new_pm,
      coalesce(sum(contract_value), 0) contract_value, sum(revenue) revenue, sum(revenue_month) revenue_m, sum(revenue_prev_month) revenue_pm, sum(debt) debt, sum(debt_overdue) debt_over,
      coalesce(sum(opp_open_value), 0) pipeline, coalesce(sum(opp_weighted), 0) weighted,
      count(*) filter (where type = 'customer' and stage in ('signed', 'implementing', 'caring', 'renewed')) won_n,
      count(*) filter (where uncared) uncared, count(*) filter (where expiring30) expiring,
      count(*) filter (where coalesce(debt, 0) > 0) has_debt, count(*) filter (where coalesce(debt_overdue, 0) > 0) overdue_debt
    from r)
  select jsonb_build_object(
    'money_ok', v_money,
    'total', total, 'customers', customers, 'active', active_n, 'potential', potential, 'vip', vip, 'churn_risk', churn_risk, 'churned', churned,
    'partners', partners, 'competitors', competitors,
    'new_month', new_m, 'new_prev_month', new_pm,
    'growth_pct', case when new_pm > 0 then round((new_m - new_pm)::numeric / new_pm * 100, 1) end,
    'contract_value', contract_value, 'revenue', revenue, 'revenue_month', revenue_m, 'revenue_prev_month', revenue_pm,
    'revenue_growth_pct', case when v_money and coalesce(revenue_pm, 0) > 0 then round((revenue_m - revenue_pm) / revenue_pm * 100, 1) end,
    'debt', debt, 'debt_overdue', debt_over, 'pipeline', pipeline, 'pipeline_weighted', weighted,
    'conversion_pct', case when customers > 0 then round(won_n::numeric / customers * 100, 1) end,
    'retention_pct', case when won_n + churned > 0 then round(won_n::numeric / (won_n + churned) * 100, 1) end,
    'uncared', uncared, 'expiring', expiring, 'has_debt', has_debt, 'overdue_debt', overdue_debt)
  into v_res from w;
  return v_res;
end $$;

-- Chi tiết một tài khoản (điểm + lý do, cấu hình, số liệu); đọc được tài khoản đã lưu trữ nếu có quyền lưu trữ
create or replace function public.account_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_row jsonb; v_set jsonb;
begin
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem khách hàng' using errcode = '42501'; end if;
  select to_jsonb(x) into v_row from app.account_rows(false, array[p_id]) x;
  if v_row is null and app.has_permission('crm.archive') then select to_jsonb(x) into v_row from app.account_rows(true, array[p_id]) x; end if;
  if v_row is null then return null; end if;
  select jsonb_build_object('weights', coalesce(s.weights, '{"revenue":20,"frequency":10,"payment":20,"debt":15,"interaction":15,"contract":10,"renewal":10}'::jsonb),
    'thresholds', coalesce(s.thresholds, '{"vip":85,"strategic":75,"high_potential":65,"normal":45,"needs_care":30}'::jsonb), 'stale_days', coalesce(s.stale_days, 30),
    'computed_at', now()) into v_set
  from (select 1) q left join public.account_score_settings s on s.org_id = app.current_org_id();
  return v_row || jsonb_build_object('score_settings', v_set,
    'raw', (select to_jsonb(a) - 'org_id' - 'created_by' from public.accounts a where a.id = p_id));
end $$;

-- ---------------------------------------------------------------------
-- 3. Dòng thời gian, nhật ký hệ thống, tài chính của một khách hàng
-- ---------------------------------------------------------------------
create or replace function public.account_timeline(p_id uuid, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_money boolean := app.has_permission('finance.view'); v_res jsonb;
begin
  if not app.can_see_account(p_id) and not (app.has_permission('crm.archive') and exists (select 1 from public.accounts where id = p_id and org_id = app.current_org_id())) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', z.kind, 'at', z.at, 'by', z.by, 'title', z.title, 'detail', z.detail, 'href', z.href) order by z.at desc), '[]'::jsonb) into v_res
  from (
    select x.kind, x.at, x.by, x.title, x.detail, x.href from (
      select 'activity:' || a.kind kind, a.occurred_at at, pr.full_name by,
        (case a.kind when 'call' then 'Cuộc gọi' when 'email' then 'Email' when 'meeting' then 'Cuộc họp' when 'care' then 'Chăm sóc khách hàng' when 'complaint' then 'Khiếu nại' else 'Ghi nhận khác' end)
          || coalesce(' · ' || trim(c.first_name || ' ' || c.last_name), '') title, a.summary detail, null::text href
      from public.account_activities a left join public.profiles pr on pr.id = a.created_by left join public.contacts c on c.id = a.contact_id where a.account_id = p_id
      union all
      select 'note', n.created_at, pr.full_name, 'Ghi chú', n.body, null from public.crm_notes n left join public.profiles pr on pr.id = n.created_by
        where n.entity_type = 'account' and n.entity_id = p_id and n.deleted_at is null
      union all
      select 'task', t.created_at, pr.full_name, 'Công việc: ' || t.title,
        (case t.status when 'completed' then 'Đã hoàn thành' when 'cancelled' then 'Đã hủy' when 'deferred' then 'Hoãn' when 'in_progress' then 'Đang thực hiện' else 'Chưa bắt đầu' end), null
        from public.tasks t left join public.profiles pr on pr.id = t.created_by where t.related_type = 'account' and t.related_id = p_id and t.deleted_at is null
      union all
      select 'quote', q.created_at, pr.full_name, 'Báo giá ' || q.code || ' v' || q.version,
        (case q.status when 'sent' then 'Đã gửi' when 'accepted' then 'Khách chấp nhận' when 'rejected' then 'Bị từ chối' when 'expired' then 'Hết hạn' when 'approved' then 'Đã duyệt' when 'pending_approval' then 'Chờ duyệt' else 'Nháp' end)
          || case when v_money then ' · ' || to_char(q.total, 'FM999G999G999G990') || ' đ' else '' end, '/bao-gia/' || q.id
        from public.quotes q join public.opportunities o on o.id = q.opportunity_id left join public.profiles pr on pr.id = q.created_by
        where o.account_id = p_id and q.deleted_at is null
      union all
      select 'contract', coalesce(c.customer_signed_date::timestamptz, c.created_at), pr.full_name, 'Hợp đồng ' || c.code,
        (case c.status when 'active' then 'Có hiệu lực' when 'expired' then 'Hết hạn' when 'terminated' then 'Chấm dứt' when 'pending' then 'Chờ ký' when 'cancelled' then 'Đã hủy' else 'Nháp' end), '/hop-dong/' || c.id
        from public.contracts c join public.opportunities o on o.id = c.opportunity_id left join public.profiles pr on pr.id = c.created_by
        where o.account_id = p_id and c.deleted_at is null
      union all
      select 'project', p.created_at, pr.full_name, 'Dự án ' || p.code || ' · ' || p.name, 'Dự án được tạo', '/du-an/' || p.id
        from public.projects p left join public.profiles pr on pr.id = p.created_by where p.customer_id = p_id and p.deleted_at is null and app.can_view_project(p.id)
      union all
      select 'payment', i.occurred_on::timestamptz, pr.full_name, 'Thanh toán ' || coalesce(i.invoice_no, ''), 'Dự án ' || p.code || ' · ' || to_char(i.amount, 'FM999G999G999G990') || ' đ', '/thu-chi/khoan-thu'
        from public.incomes i join public.projects p on p.id = i.project_id left join public.profiles pr on pr.id = i.created_by
        where v_money and p.customer_id = p_id and i.status = 'confirmed'
      union all
      select 'stage', h.changed_at, pr.full_name, 'Chuyển giai đoạn', coalesce(h.from_stage::text, '—') || ' → ' || h.to_stage::text || coalesce(' · ' || h.note, ''), null
        from public.account_stage_history h left join public.profiles pr on pr.id = h.changed_by where h.account_id = p_id and h.from_stage is not null
      union all
      select 'owner', au.created_at, pr.full_name, 'Thay đổi nhân viên phụ trách',
        coalesce((select full_name from public.profiles where id::text = au.details #>> '{changes,owner_id,from}'), 'Chưa có') || ' → ' || coalesce((select full_name from public.profiles where id::text = au.details #>> '{changes,owner_id,to}'), 'Chưa có'), null
        from public.audit_logs au left join public.profiles pr on pr.id = au.actor_id where au.org_id = app.current_org_id() and au.entity_type = 'account' and au.entity_id = p_id and au.action = 'account.owner_change'
    ) x order by x.at desc limit least(greatest(coalesce(p_limit, 60), 1), 300)
  ) z;
  return v_res;
end $$;

create or replace function public.account_history(p_id uuid, p_limit int default 80) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('crm.audit') or not exists (select 1 from public.accounts where id = p_id and org_id = app.current_org_id()) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', q.created_at, 'action', q.action, 'by', q.actor, 'details', q.details) order by q.created_at desc)
    from (select a.created_at, a.action, pr.full_name actor, a.details from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id
          where a.org_id = app.current_org_id() and a.entity_type = 'account' and a.entity_id = p_id
          order by a.created_at desc limit least(coalesce(p_limit, 80), 300)) q), '[]'::jsonb);
end $$;

create or replace function public.account_finance(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := app.today(); v_res jsonb;
begin
  if not app.has_permission('finance.view') or not app.can_see_account(p_id) then return null; end if;
  select jsonb_build_object(
    'revenue', (select coalesce(sum(i.amount), 0) from public.incomes i join public.projects p on p.id = i.project_id where p.customer_id = p_id and i.status = 'confirmed'),
    'by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m.mon, 'YYYY-MM'), 'amount', coalesce(s.amt, 0)) order by m.mon), '[]'::jsonb)
                 from generate_series(date_trunc('month', v_today) - interval '11 months', date_trunc('month', v_today), interval '1 month') m(mon)
                 left join (select date_trunc('month', i.occurred_on) mon, sum(i.amount) amt from public.incomes i join public.projects p on p.id = i.project_id
                            where p.customer_id = p_id and i.status = 'confirmed' group by 1) s on s.mon = m.mon),
    'by_year', (select coalesce(jsonb_agg(jsonb_build_object('year', y, 'amount', amt) order by y desc), '[]'::jsonb)
                from (select extract(year from i.occurred_on)::int y, sum(i.amount) amt from public.incomes i join public.projects p on p.id = i.project_id
                      where p.customer_id = p_id and i.status = 'confirmed' group by 1) q),
    'contract_value', (select coalesce(sum(c.current_value), 0) from public.contracts c join public.opportunities o on o.id = c.opportunity_id where o.account_id = p_id and c.deleted_at is null and c.status in ('active', 'expired')),
    'milestone_total', (select coalesce(sum(m.amount), 0) from public.project_milestones m join public.projects p on p.id = m.project_id where p.customer_id = p_id and p.deleted_at is null),
    'paid', (select coalesce(sum(m.amount), 0) from public.project_milestones m join public.projects p on p.id = m.project_id where p.customer_id = p_id and p.deleted_at is null and m.payment = 'paid'),
    'debt', (select coalesce(sum(m.amount), 0) from public.project_milestones m join public.projects p on p.id = m.project_id where p.customer_id = p_id and p.deleted_at is null and m.payment <> 'paid'),
    'debt_overdue', (select coalesce(sum(m.amount), 0) from public.project_milestones m join public.projects p on p.id = m.project_id where p.customer_id = p_id and p.deleted_at is null and m.payment <> 'paid' and m.due_date < v_today),
    'expense', (select coalesce(sum(e.amount), 0) from public.expenses e join public.projects p on p.id = e.project_id where p.customer_id = p_id and e.deleted_at is null and e.approval = 'approved'),
    'expense_count', (select count(*) from public.expenses e join public.projects p on p.id = e.project_id where p.customer_id = p_id and e.deleted_at is null and e.approval = 'approved'),
    'credit_limit', (select credit_limit from public.accounts where id = p_id),
    'payments', (select coalesce(jsonb_agg(to_jsonb(q) order by q.occurred_on desc), '[]'::jsonb) from (
        select i.id, i.occurred_on, i.amount, i.invoice_no, i.payment_method, p.code project_code, p.name project_name
        from public.incomes i join public.projects p on p.id = i.project_id where p.customer_id = p_id and i.status = 'confirmed' order by i.occurred_on desc limit 50) q),
    'milestones', (select coalesce(jsonb_agg(to_jsonb(q) order by q.due_date nulls last), '[]'::jsonb) from (
        select m.id, m.name, m.amount, m.due_date, m.payment, m.invoice_no, m.paid_at, p.code project_code, p.id project_id
        from public.project_milestones m join public.projects p on p.id = m.project_id where p.customer_id = p_id and p.deleted_at is null order by m.due_date nulls last limit 100) q)
  ) into v_res;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 4. Thao tác ghi (đều kiểm tra quyền ở đây, không chỉ ở giao diện)
-- ---------------------------------------------------------------------
create or replace function app.account_dups(p_org uuid, p_self uuid, p_tax text, p_name text, p_phones text[], p_emails text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'why', w.why)), '[]'::jsonb)
  from public.accounts a
  cross join lateral (select array_remove(array[
      case when nullif(trim(coalesce(p_tax, '')), '') is not null and lower(regexp_replace(a.tax_code, '[^0-9a-zA-Z]', '', 'g')) = lower(regexp_replace(p_tax, '[^0-9a-zA-Z]', '', 'g')) then 'Trùng mã số thuế' end,
      case when nullif(trim(coalesce(p_name, '')), '') is not null and app.norm_text(a.name) = app.norm_text(p_name) then 'Trùng tên' end,
      case when a.phones && p_phones and cardinality(p_phones) > 0 then 'Trùng số điện thoại' end,
      case when a.emails && p_emails and cardinality(p_emails) > 0 then 'Trùng email' end], null) why) w
  where a.org_id = p_org and a.deleted_at is null and a.id is distinct from p_self and cardinality(w.why) > 0
$$;

create or replace function public.account_duplicates(p_id uuid default null, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.can_crm(true) then raise exception 'Bạn không có quyền thao tác khách hàng' using errcode = '42501'; end if;
  return app.account_dups(app.current_org_id(), p_id, p ->> 'tax_code', p ->> 'name', app.jsonb_text_arr(p -> 'phones'), app.jsonb_text_arr(p -> 'emails'));
end $$;

create or replace function public.save_account(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid := p_id; v_old public.accounts; v_name text; v_tax text; v_dup jsonb; v_owner uuid; v_stage public.account_stage;
  v_phones text[]; v_emails text[]; v_webs text[]; v_e text; v_ph text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dữ liệu không hợp lệ' using errcode = '22023'; end if;
  if p_id is not null then
    select * into v_old from public.accounts where id = p_id and org_id = v_org and deleted_at is null for update;
    if not found or not app.can_see_account(p_id) then raise exception 'Không tìm thấy khách hàng' using errcode = 'P0002'; end if;
  end if;
  v_name := case when p ? 'name' then trim(p ->> 'name') else v_old.name end;
  if v_name is null or length(v_name) = 0 then raise exception 'Nhập tên khách hàng' using errcode = '22023'; end if;
  if length(v_name) > 200 then raise exception 'Tên khách hàng quá dài (tối đa 200 ký tự)' using errcode = '22023'; end if;
  v_tax := case when p ? 'tax_code' then nullif(trim(p ->> 'tax_code'), '') else v_old.tax_code end;
  if v_tax is not null and v_tax !~ '^[0-9]{10}(-[0-9]{3})?$|^[0-9]{13}$' then raise exception 'Mã số thuế gồm 10 số (hoặc 13 số / dạng 10 số-3 số)' using errcode = '22023'; end if;
  v_phones := case when p ? 'phones' then app.jsonb_text_arr(p -> 'phones') else coalesce(v_old.phones, '{}') end;
  v_emails := case when p ? 'emails' then app.jsonb_text_arr(p -> 'emails') else coalesce(v_old.emails, '{}') end;
  v_webs := case when p ? 'websites' then app.jsonb_text_arr(p -> 'websites') else coalesce(v_old.websites, '{}') end;
  foreach v_e in array v_emails loop
    if v_e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email không hợp lệ: %', v_e using errcode = '22023'; end if;
  end loop;
  foreach v_ph in array v_phones loop
    if v_ph !~ '^[0-9+().\s-]{6,20}$' then raise exception 'Số điện thoại không hợp lệ: %', v_ph using errcode = '22023'; end if;
  end loop;
  if v_tax is not null and p_id is distinct from null and v_tax is not distinct from v_old.tax_code then null;
  elsif v_tax is not null then
    v_dup := app.account_dups(v_org, p_id, v_tax, null, '{}', '{}');
    if jsonb_array_length(v_dup) > 0 then raise exception 'Mã số thuế đã có ở khách hàng % (%)', v_dup -> 0 ->> 'name', v_dup -> 0 ->> 'code' using errcode = '23505'; end if;
  end if;
  if p ? 'segment' and nullif(p ->> 'segment', '') is not null and (p ->> 'segment') not in ('enterprise', 'sme', 'startup', 'individual', 'government', 'other') then raise exception 'Phân khúc không hợp lệ' using errcode = '22023'; end if;
  if p ? 'priority' and (p ->> 'priority') not in ('low', 'normal', 'high') then raise exception 'Mức độ ưu tiên không hợp lệ' using errcode = '22023'; end if;
  if p ? 'type' and (p ->> 'type') not in ('customer', 'competitor', 'partner') then raise exception 'Loại tài khoản không hợp lệ' using errcode = '22023'; end if;

  v_owner := case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid when p_id is null then auth.uid() else v_old.owner_id end;
  if v_owner is distinct from (case when p_id is null then auth.uid() else v_old.owner_id end) and not app.has_permission('crm.assign') then
    raise exception 'Bạn không có quyền đổi nhân viên phụ trách' using errcode = '42501';
  end if;
  if v_owner is not null and not exists (select 1 from public.profiles where id = v_owner and org_id = v_org and is_active) then raise exception 'Nhân viên phụ trách không hợp lệ' using errcode = '22023'; end if;

  if p_id is null then
    v_stage := coalesce(nullif(p ->> 'stage', '')::public.account_stage, 'prospect');
    if v_stage not in ('prospect', 'approached', 'consulting') then raise exception 'Khách hàng mới chỉ bắt đầu ở giai đoạn Tiềm năng, Đã tiếp cận hoặc Đang tư vấn' using errcode = '22023'; end if;
    insert into public.accounts (org_id, name, short_name, type, segment, industry_id, employee_count, annual_revenue, tax_code, phones, emails, websites, billing_address, shipping_address,
        representative, source_id, province, credit_limit, priority, next_care_date, owner_id, stage, note, parent_account_id)
    values (v_org, v_name, nullif(trim(p ->> 'short_name'), ''), coalesce(nullif(p ->> 'type', ''), 'customer')::public.account_type, nullif(p ->> 'segment', ''), nullif(p ->> 'industry_id', '')::uuid,
      nullif(p ->> 'employee_count', '')::int, nullif(p ->> 'annual_revenue', '')::numeric, v_tax, v_phones, v_emails, v_webs, nullif(trim(p ->> 'billing_address'), ''), nullif(trim(p ->> 'shipping_address'), ''),
      nullif(trim(p ->> 'representative'), ''), nullif(p ->> 'source_id', '')::uuid, nullif(trim(p ->> 'province'), ''), nullif(p ->> 'credit_limit', '')::numeric, coalesce(nullif(p ->> 'priority', ''), 'normal'),
      nullif(p ->> 'next_care_date', '')::date, v_owner, v_stage, nullif(trim(p ->> 'note'), ''), nullif(p ->> 'parent_account_id', '')::uuid)
    returning id into v_id;
    return v_id;
  end if;

  update public.accounts set
    name = v_name, tax_code = v_tax, phones = v_phones, emails = v_emails, websites = v_webs, owner_id = v_owner,
    short_name = case when p ? 'short_name' then nullif(trim(p ->> 'short_name'), '') else short_name end,
    type = case when p ? 'type' then (p ->> 'type')::public.account_type else type end,
    segment = case when p ? 'segment' then nullif(p ->> 'segment', '') else segment end,
    industry_id = case when p ? 'industry_id' then nullif(p ->> 'industry_id', '')::uuid else industry_id end,
    employee_count = case when p ? 'employee_count' then nullif(p ->> 'employee_count', '')::int else employee_count end,
    annual_revenue = case when p ? 'annual_revenue' then nullif(p ->> 'annual_revenue', '')::numeric else annual_revenue end,
    billing_address = case when p ? 'billing_address' then nullif(trim(p ->> 'billing_address'), '') else billing_address end,
    shipping_address = case when p ? 'shipping_address' then nullif(trim(p ->> 'shipping_address'), '') else shipping_address end,
    representative = case when p ? 'representative' then nullif(trim(p ->> 'representative'), '') else representative end,
    source_id = case when p ? 'source_id' then nullif(p ->> 'source_id', '')::uuid else source_id end,
    province = case when p ? 'province' then nullif(trim(p ->> 'province'), '') else province end,
    credit_limit = case when p ? 'credit_limit' then nullif(p ->> 'credit_limit', '')::numeric else credit_limit end,
    priority = case when p ? 'priority' then p ->> 'priority' else priority end,
    next_care_date = case when p ? 'next_care_date' then nullif(p ->> 'next_care_date', '')::date else next_care_date end,
    note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end,
    parent_account_id = case when p ? 'parent_account_id' then nullif(p ->> 'parent_account_id', '')::uuid else parent_account_id end
  where id = p_id;
  if p ? 'stage' and (p ->> 'stage') is distinct from v_old.stage::text then perform public.set_account_stage(p_id, p ->> 'stage', p ->> 'stage_note'); end if;
  return p_id;
end $$;

-- Quy tắc chuyển giai đoạn: trả về lý do từ chối (null nếu được)
create or replace function app.account_stage_block(p_acc public.accounts, p_stage public.account_stage, p_note text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_signed boolean; v_has_project boolean;
begin
  if p_acc.type <> 'customer' then return 'Vòng đời chỉ áp dụng cho khách hàng (không áp dụng cho đối tác / đối thủ)'; end if;
  if p_acc.stage = p_stage then return 'Đã ở giai đoạn này'; end if;
  select exists (select 1 from public.contracts c join public.opportunities o on o.id = c.opportunity_id where o.account_id = p_acc.id and c.deleted_at is null and c.status in ('active', 'expired')),
         exists (select 1 from public.projects p where p.customer_id = p_acc.id and p.deleted_at is null)
    into v_signed, v_has_project;
  if p_stage in ('signed', 'renewed') and not v_signed then return 'Cần có hợp đồng đã ký (có hiệu lực / hết hạn) trước khi chuyển sang giai đoạn này'; end if;
  if p_stage in ('implementing', 'caring') and not (v_signed or v_has_project) then return 'Cần có hợp đồng đã ký hoặc dự án trước khi chuyển sang giai đoạn này'; end if;
  if p_stage = 'churned' and nullif(trim(coalesce(p_note, '')), '') is null then return 'Nhập lý do ngừng hợp tác'; end if;
  return null;
end $$;

create or replace function app.account_apply_stage(p_id uuid, p_stage public.account_stage, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.accounts; v_why text;
begin
  select * into a from public.accounts where id = p_id and org_id = app.current_org_id() and deleted_at is null for update;
  if not found or not app.can_see_account(p_id) then return 'Không tìm thấy khách hàng'; end if;
  v_why := app.account_stage_block(a, p_stage, p_note);
  if v_why is not null then return v_why; end if;
  update public.accounts set stage = p_stage, is_active = (p_stage <> 'churned') where id = p_id;
  update public.account_stage_history set note = nullif(trim(coalesce(p_note, '')), '')
    where id = (select max(id) from public.account_stage_history where account_id = p_id and to_stage = p_stage);
  return null;
end $$;

create or replace function public.set_account_stage(p_id uuid, p_stage text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_why text;
begin
  perform app.require_crm_write();
  v_why := app.account_apply_stage(p_id, p_stage::public.account_stage, p_note);
  if v_why is not null then raise exception '%', v_why using errcode = '22023'; end if;
end $$;

create or replace function public.set_accounts_stage(p_ids uuid[], p_stage text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_why text; v_ok int := 0; v_skip jsonb := '[]'::jsonb;
begin
  perform app.require_crm_write();
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Chọn ít nhất một khách hàng' using errcode = '22023'; end if;
  if cardinality(p_ids) > 500 then raise exception 'Mỗi lần tối đa 500 khách hàng' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    v_why := app.account_apply_stage(v_id, p_stage::public.account_stage, p_note);
    if v_why is null then v_ok := v_ok + 1; else v_skip := v_skip || jsonb_build_object('id', v_id, 'code', (select code from public.accounts where id = v_id), 'reason', v_why); end if;
  end loop;
  return jsonb_build_object('updated', v_ok, 'skipped', v_skip);
end $$;

create or replace function public.assign_accounts(p_ids uuid[], p_owner uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_n int := 0; v_id uuid;
begin
  if not app.has_permission('crm.assign') then raise exception 'Bạn không có quyền giao người phụ trách' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Chọn ít nhất một khách hàng' using errcode = '22023'; end if;
  if cardinality(p_ids) > 500 then raise exception 'Mỗi lần tối đa 500 khách hàng' using errcode = '22023'; end if;
  if p_owner is null or not exists (select 1 from public.profiles where id = p_owner and org_id = v_org and is_active) then raise exception 'Chọn nhân viên phụ trách hợp lệ' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    if app.can_see_account(v_id) then
      update public.accounts set owner_id = p_owner where id = v_id and org_id = v_org and deleted_at is null and owner_id is distinct from p_owner;
      if found then v_n := v_n + 1; end if;
    end if;
  end loop;
  if v_n > 0 and p_owner is distinct from auth.uid() then
    perform app.notify_direct(v_org, p_owner, 'account_assigned', format('Bạn được giao phụ trách %s khách hàng', v_n), '/tai-khoan');
  end if;
  return jsonb_build_object('updated', v_n, 'skipped', cardinality(p_ids) - v_n);
end $$;

create or replace function public.archive_accounts(p_ids uuid[], p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid; v_ok int := 0; v_skip jsonb := '[]'::jsonb; v_why text;
begin
  if not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền lưu trữ khách hàng' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Chọn ít nhất một khách hàng' using errcode = '22023'; end if;
  if cardinality(p_ids) > 500 then raise exception 'Mỗi lần tối đa 500 khách hàng' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    v_why := null;
    if not exists (select 1 from public.accounts where id = v_id and org_id = v_org and deleted_at is null) then v_why := 'Không tìm thấy hoặc đã lưu trữ';
    elsif exists (select 1 from public.contracts c join public.opportunities o on o.id = c.opportunity_id where o.account_id = v_id and c.deleted_at is null and c.status in ('pending', 'active')) then v_why := 'Còn hợp đồng đang hiệu lực / chờ ký';
    elsif exists (select 1 from public.projects p where p.customer_id = v_id and p.deleted_at is null and p.stage in ('planning', 'in_progress', 'acceptance')) then v_why := 'Còn dự án đang thực hiện';
    elsif exists (select 1 from public.opportunities o where o.account_id = v_id and o.deleted_at is null and o.stage not in ('won', 'lost')) then v_why := 'Còn cơ hội kinh doanh đang mở'; end if;
    if v_why is null then update public.accounts set deleted_at = now() where id = v_id; v_ok := v_ok + 1;
    else v_skip := v_skip || jsonb_build_object('id', v_id, 'code', (select code from public.accounts where id = v_id), 'reason', v_why); end if;
  end loop;
  return jsonb_build_object('archived', v_ok, 'skipped', v_skip);
end $$;

create or replace function public.restore_accounts(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_n int;
begin
  if not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền khôi phục khách hàng' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'Chọn từ 1 đến 500 khách hàng' using errcode = '22023'; end if;
  update public.accounts set deleted_at = null where id = any (p_ids) and org_id = v_org and deleted_at is not null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('restored', v_n);
end $$;

create or replace function public.log_account_activity(p_account uuid, p_kind text, p_summary text, p_occurred_at timestamptz default null, p_contact uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid;
begin
  if not app.can_see_account(p_account) then raise exception 'Không tìm thấy khách hàng' using errcode = 'P0002'; end if;
  if p_kind not in ('call', 'email', 'meeting', 'care', 'complaint', 'other') then raise exception 'Loại tương tác không hợp lệ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_summary, '')), '') is null then raise exception 'Nhập nội dung tương tác' using errcode = '22023'; end if;
  if p_occurred_at is not null and p_occurred_at > now() + interval '1 day' then raise exception 'Thời điểm tương tác không được ở tương lai' using errcode = '22023'; end if;
  if p_contact is not null and not exists (select 1 from public.contacts where id = p_contact and account_id = p_account and deleted_at is null) then raise exception 'Người liên hệ không thuộc khách hàng này' using errcode = '22023'; end if;
  insert into public.account_activities (org_id, account_id, contact_id, kind, summary, occurred_at) values (v_org, p_account, p_contact, p_kind, trim(p_summary), coalesce(p_occurred_at, now())) returning id into v_id;
  return v_id;
end $$;

create or replace function public.save_account_contact(p_account uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid := p_id; v_primary boolean := coalesce((p ->> 'is_primary')::boolean, false);
  v_emails text[] := app.jsonb_text_arr(p -> 'emails'); v_phones text[] := app.jsonb_text_arr(p -> 'phones'); v_e text; v_ph text;
begin
  if not app.can_see_account(p_account) then raise exception 'Không tìm thấy khách hàng' using errcode = 'P0002'; end if;
  if nullif(trim(coalesce(p ->> 'last_name', '')), '') is null then raise exception 'Nhập họ tên người liên hệ' using errcode = '22023'; end if;
  foreach v_e in array v_emails loop if v_e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email không hợp lệ: %', v_e using errcode = '22023'; end if; end loop;
  foreach v_ph in array v_phones loop if v_ph !~ '^[0-9+().\s-]{6,20}$' then raise exception 'Số điện thoại không hợp lệ: %', v_ph using errcode = '22023'; end if; end loop;
  if v_primary then update public.contacts set is_primary = false where account_id = p_account and is_primary and id is distinct from p_id; end if;
  if p_id is null then
    insert into public.contacts (org_id, account_id, last_name, first_name, job_title, department, emails, phones, is_primary, is_decision_maker, note)
    values (v_org, p_account, trim(p ->> 'last_name'), coalesce(trim(p ->> 'first_name'), ''), nullif(trim(p ->> 'job_title'), ''), nullif(trim(p ->> 'department'), ''), v_emails, v_phones,
      v_primary or not exists (select 1 from public.contacts where account_id = p_account and deleted_at is null), coalesce((p ->> 'is_decision_maker')::boolean, false), nullif(trim(p ->> 'note'), ''))
    returning id into v_id;
  else
    update public.contacts set last_name = trim(p ->> 'last_name'), first_name = coalesce(trim(p ->> 'first_name'), ''), job_title = nullif(trim(p ->> 'job_title'), ''),
      department = nullif(trim(p ->> 'department'), ''), emails = v_emails, phones = v_phones, is_primary = v_primary or is_primary and not (p ? 'is_primary'),
      is_decision_maker = coalesce((p ->> 'is_decision_maker')::boolean, is_decision_maker), note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end
    where id = p_id and account_id = p_account and org_id = v_org and deleted_at is null;
    if not found then raise exception 'Không tìm thấy người liên hệ' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.set_pref(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.current_org_id() is null then raise exception 'Bạn cần đăng nhập' using errcode = '42501'; end if;
  if p_value is null or p_value = 'null'::jsonb then delete from public.user_prefs where user_id = auth.uid() and key = p_key; return; end if;
  insert into public.user_prefs (user_id, org_id, key, value) values (auth.uid(), app.current_org_id(), p_key, p_value)
  on conflict (user_id, key) do update set value = excluded.value, updated_at = now();
end $$;

create or replace function public.save_account_view(p_name text, p_params text, p_shared boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên góc nhìn' using errcode = '22023'; end if;
  if coalesce(p_shared, false) and not app.can_crm(true) then raise exception 'Chỉ người quản lý CRM mới lưu góc nhìn dùng chung' using errcode = '42501'; end if;
  insert into public.saved_views (org_id, user_id, scope, name, params, shared) values (app.current_org_id(), auth.uid(), 'account', trim(p_name), coalesce(p_params, ''), coalesce(p_shared, false))
  on conflict (user_id, scope, name) do update set params = excluded.params, shared = excluded.shared returning id into v_id;
  return v_id;
end $$;

create or replace function public.save_score_settings(p_weights jsonb, p_thresholds jsonb, p_revenue_target numeric, p_contract_target numeric, p_stale_days int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); k text; t numeric[]; v_sum numeric := 0;
begin
  if v_org is null or not app.has_permission('crm.settings') then raise exception 'Bạn không có quyền cấu hình chấm điểm' using errcode = '42501'; end if;
  foreach k in array array['revenue', 'frequency', 'payment', 'debt', 'interaction', 'contract', 'renewal'] loop
    if (p_weights ->> k) is null or (p_weights ->> k)::numeric < 0 or (p_weights ->> k)::numeric > 100 then raise exception 'Trọng số "%" phải từ 0 đến 100', k using errcode = '22023'; end if;
    v_sum := v_sum + (p_weights ->> k)::numeric;
  end loop;
  if v_sum <= 0 then raise exception 'Tổng trọng số phải lớn hơn 0' using errcode = '22023'; end if;
  t := array[(p_thresholds ->> 'vip')::numeric, (p_thresholds ->> 'strategic')::numeric, (p_thresholds ->> 'high_potential')::numeric, (p_thresholds ->> 'normal')::numeric, (p_thresholds ->> 'needs_care')::numeric];
  if t[1] is null or t[2] is null or t[3] is null or t[4] is null or t[5] is null or not (t[1] > t[2] and t[2] > t[3] and t[3] > t[4] and t[4] > t[5] and t[5] >= 0 and t[1] <= 100) then
    raise exception 'Ngưỡng điểm phải giảm dần: VIP > Chiến lược > Tiềm năng cao > Bình thường > Cần chăm sóc ≥ 0 (tối đa 100)' using errcode = '22023';
  end if;
  insert into public.account_score_settings (org_id, weights, thresholds, revenue_target, contract_target, stale_days, updated_by)
  values (v_org, p_weights, p_thresholds, p_revenue_target, p_contract_target, p_stale_days, auth.uid())
  on conflict (org_id) do update set weights = excluded.weights, thresholds = excluded.thresholds, revenue_target = excluded.revenue_target, contract_target = excluded.contract_target,
    stale_days = excluded.stale_days, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'account.score_settings', 'account_score', null, jsonb_build_object('weights', p_weights, 'thresholds', p_thresholds));
end $$;

create or replace function public.log_account_export(p_count int, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('crm.export') then raise exception 'Bạn không có quyền xuất dữ liệu khách hàng' using errcode = '42501'; end if;
  perform app.write_audit(app.current_org_id(), 'account.export', 'account', null, jsonb_build_object('count', p_count, 'note', left(coalesce(p_note, ''), 300)));
end $$;

-- ---------------------------------------------------------------------
-- 4b. Báo cáo khách hàng (dữ liệu thật; tiền chỉ cho người có finance.view). Mỗi dòng có khóa để bấm sang danh sách nguồn.
-- ---------------------------------------------------------------------
create or replace function public.account_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_money boolean := app.has_permission('finance.view');
  v_from date := coalesce(p_from, (date_trunc('month', app.today()) - interval '11 months')::date); v_to date := coalesce(p_to, app.today()); v_res jsonb; v_all boolean := app.has_permission('crm.view_all');
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem khách hàng' using errcode = '42501'; end if;
  if v_from > v_to then raise exception 'Khoảng thời gian không hợp lệ' using errcode = '22023'; end if;
  with r as materialized (select * from app.account_rows(false, null)),
  inc as (  -- doanh thu trong kỳ theo khách (chỉ khi được xem tiền)
    select p.customer_id acc, sum(i.amount) amt from public.incomes i join public.projects p on p.id = i.project_id
    where v_money and i.status = 'confirmed' and i.occurred_on between v_from and v_to and p.customer_id in (select id from r) group by 1),
  acts as (select a.created_by u, count(*) n from public.account_activities a where a.org_id = v_org and a.occurred_at::date between v_from and v_to and a.account_id in (select id from r) group by 1),
  aging as (
    select b.bucket, count(distinct p.customer_id)::int customers, coalesce(sum(m.amount), 0) amt
    from public.project_milestones m join public.projects p on p.id = m.project_id
    cross join lateral (select case when m.due_date is null or m.due_date >= v_today then 'not_due' when v_today - m.due_date <= 30 then 'd1_30' when v_today - m.due_date <= 60 then 'd31_60'
                                    when v_today - m.due_date <= 90 then 'd61_90' else 'd90_plus' end bucket) b
    where v_money and m.payment <> 'paid' and p.deleted_at is null and p.customer_id in (select id from r) group by 1)
  select jsonb_build_object(
    'money_ok', v_money, 'from', v_from, 'to', v_to, 'scope_all', v_all,
    'growth', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m.mon, 'YYYY-MM'), 'new', coalesce(c.n, 0), 'total', (select count(*) from r x where x.created_at::date <= (m.mon + interval '1 month - 1 day')::date)) order by m.mon), '[]'::jsonb)
               from generate_series(date_trunc('month', v_from::timestamp), date_trunc('month', v_to::timestamp), interval '1 month') m(mon)
               left join (select date_trunc('month', created_at) mon, count(*)::int n from r group by 1) c on c.mon = m.mon),
    'by_stage', (select coalesce(jsonb_agg(jsonb_build_object('key', stage, 'count', n) order by n desc), '[]'::jsonb) from (select stage::text stage, count(*)::int n from r where type = 'customer' group by 1) q),
    'by_industry', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (
        select r.industry_id::text key, coalesce(r.industry_name, 'Chưa phân loại') label, count(*)::int count, case when v_money then coalesce(sum(inc.amt), 0) end revenue
        from r left join inc on inc.acc = r.id where r.type = 'customer' group by 1, 2) q),
    'by_province', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (
        select coalesce(r.province, '') key, coalesce(r.province, 'Chưa có khu vực') label, count(*)::int count, case when v_money then coalesce(sum(inc.amt), 0) end revenue
        from r left join inc on inc.acc = r.id where r.type = 'customer' group by 1, 2) q),
    'by_department', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (
        select d.id::text key, d.name label, count(distinct r.id)::int count, case when v_money then coalesce(sum(inc.amt), 0) end revenue
        from r join public.user_departments_positions u on u.user_id = r.owner_id join public.departments d on d.id = u.department_id left join inc on inc.acc = r.id
        where r.type = 'customer' group by 1, 2) q),
    'by_owner', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (
        select coalesce(r.owner_id::text, 'none') key, coalesce(r.owner_name, 'Chưa giao') label, count(*)::int count,
          (count(*) filter (where r.stage in ('signed', 'implementing', 'caring', 'renewed')))::int won, (count(*) filter (where r.uncared))::int uncared,
          coalesce((select n from acts where acts.u = r.owner_id), 0)::int activities, case when v_money then coalesce(sum(inc.amt), 0) end revenue,
          case when count(*) > 0 then round((count(*) filter (where r.stage in ('signed', 'implementing', 'caring', 'renewed')))::numeric / count(*) * 100, 1) end conversion_pct
        from r left join inc on inc.acc = r.id where r.type = 'customer' group by r.owner_id, 2) q),
    'top_revenue', (select coalesce(jsonb_agg(to_jsonb(q) order by q.revenue desc), '[]'::jsonb) from (
        select r.id, r.code, r.name, inc.amt revenue from r join inc on inc.acc = r.id order by inc.amt desc limit 10) q),
    'debt_aging', (select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket, 'customers', customers, 'amount', amt)), '[]'::jsonb) from aging),
    'opportunities', (select coalesce(jsonb_agg(to_jsonb(q) order by q.ord), '[]'::jsonb) from (
        select o.stage::text stage, (case o.stage when 'needs_analysis' then 1 when 'presentation' then 2 when 'negotiation' then 3 when 'won' then 4 else 5 end) ord,
          count(*)::int count, coalesce(sum(o.expected_revenue), 0) value, coalesce(sum(o.expected_revenue * o.win_probability / 100), 0) weighted
        from public.opportunities o where o.deleted_at is null and o.account_id in (select id from r) group by 1, 2) q),
    'win_rate_pct', (select case when count(*) filter (where o.stage in ('won', 'lost')) > 0
        then round((count(*) filter (where o.stage = 'won'))::numeric / (count(*) filter (where o.stage in ('won', 'lost'))) * 100, 1) end
        from public.opportunities o where o.deleted_at is null and o.account_id in (select id from r)),
    'clv', (select case when count(*) >= 5 then jsonb_build_object('enough', true, 'customers', count(*), 'average', round(avg(t.total))) else jsonb_build_object('enough', false, 'customers', count(*)) end
        from (select p.customer_id, sum(i.amount) total from public.incomes i join public.projects p on p.id = i.project_id
              where v_money and i.status = 'confirmed' and p.customer_id in (select id from r) group by 1) t),
    'conversion_pct', (select case when count(*) filter (where type = 'customer') > 0 then round((count(*) filter (where type = 'customer' and stage in ('signed', 'implementing', 'caring', 'renewed')))::numeric / (count(*) filter (where type = 'customer')) * 100, 1) end from r),
    'retention_pct', (select case when count(*) filter (where stage in ('signed', 'implementing', 'caring', 'renewed', 'churned')) > 0
        then round((count(*) filter (where stage in ('signed', 'implementing', 'caring', 'renewed')))::numeric / (count(*) filter (where stage in ('signed', 'implementing', 'caring', 'renewed', 'churned'))) * 100, 1) end from r where type = 'customer'),
    'renewal_pct', (select case when count(*) filter (where contract_count >= 1) > 0 then round((count(*) filter (where contract_count >= 2))::numeric / (count(*) filter (where contract_count >= 1)) * 100, 1) end from r where type = 'customer'),
    'churn_pct', (select case when count(*) filter (where type = 'customer') > 0 then round((count(*) filter (where type = 'customer' and stage = 'churned'))::numeric / (count(*) filter (where type = 'customer')) * 100, 1) end from r)
  ) into v_res;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 5. Quyền thực thi: hàm mới chỉ cho người đăng nhập; hàm nội bộ app.* không gọi trực tiếp được
-- ---------------------------------------------------------------------
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'account_list', 'account_kpis', 'account_detail', 'account_timeline', 'account_history', 'account_finance', 'account_duplicates', 'save_account', 'set_account_stage',
    'set_accounts_stage', 'assign_accounts', 'archive_accounts', 'restore_accounts', 'log_account_activity', 'save_account_contact', 'set_pref', 'save_account_view',
    'save_score_settings', 'log_account_export', 'account_report']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
-- Hàm nội bộ app.*: không ai gọi trực tiếp; riêng can_see_account được RLS dùng nên phải thực thi được bởi người đăng nhập
revoke all on function app.account_rows(boolean, uuid[]), app.account_dups(uuid, uuid, text, text, text[], text[]), app.account_stage_block(public.accounts, public.account_stage, text),
  app.account_apply_stage(uuid, public.account_stage, text), app.trg_account_audit(), app.trg_account_code(), app.jsonb_text_arr(jsonb), app.can_see_account(uuid) from public, anon, authenticated;
grant execute on function app.can_see_account(uuid) to authenticated, service_role;
