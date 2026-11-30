-- =====================================================================
-- 1007 · Cơ hội 360: tự động hóa (idempotent, có nhật ký, thử lại) và báo cáo bán hàng đối soát được với CSDL
-- =====================================================================
create or replace function public.run_opportunity_automations(p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); r record; v_n int := 0; v_cfg jsonb; v_key text; v_days numeric; v_t uuid; v_new uuid; v_tick text; v_wk text := to_char(app.today(), 'IYYY-IW');
begin
  if v_org is null or not app.can_crm(false) or not app.has_permission('crm.view_all') then return jsonb_build_object('ran', false, 'created', 0); end if;
  if p_force and not app.has_permission('opportunities.automation') then raise exception 'Bạn không có quyền chạy automation' using errcode = '42501'; end if;
  v_tick := 'tick:' || to_char(now(), 'YYYYMMDDHH24') || (extract(minute from now())::int / 10)::text;
  if not p_force then
    insert into public.automation_runs (org_id, rule_kind, entity_type, dedup_key, status) values (v_org, 'opp_tick', 'system', v_tick, 'ok') on conflict do nothing;
    if not found then return jsonb_build_object('ran', false, 'created', 0, 'throttled', true); end if;
  end if;
  v_cfg := app.opp_cfg(v_org);
  -- 1. Chụp snapshot dự báo mỗi ngày (một lần)
  if app.rule_on(v_org, 'opp_snapshot') then
    if app.take_snapshot(v_org, 'auto', 'Tự động hằng ngày') is not null then v_n := v_n + 1; end if;
  end if;
  for r in select * from app.opportunity_rows(false, null) x where x.stage_kind in ('open', 'hold', 'won', 'lost') loop
    if r.stage_kind = 'open' then
      v_days := app.rule_param(v_org, 'opp_stale', 'days', (v_cfg ->> 'stale_days')::numeric);
      if r.days_since_activity >= v_days then
        v_key := 'stale:' || r.id || ':' || v_wk; perform app.auto_notify(v_org, 'opp_stale', 'opportunity', r.id, v_key, 'Cơ hội ' || r.code || ' · ' || r.name || ' đã ' || r.days_since_activity || ' ngày chưa có hoạt động', '/co-hoi/' || r.id, r.owner_id);
      end if;
      if r.overdue then v_key := 'overdue:' || r.id || ':' || r.expected_close_date; perform app.auto_notify(v_org, 'opp_overdue', 'opportunity', r.id, v_key, 'Cơ hội ' || r.code || ' đã quá ngày dự kiến chốt (' || to_char(r.expected_close_date, 'DD/MM/YYYY') || ')', '/co-hoi/' || r.id, r.owner_id); end if;
      v_days := app.rule_param(v_org, 'opp_near_close', 'days', (v_cfg ->> 'near_close_days')::numeric);
      if r.expected_close_date between v_today and v_today + v_days::int then
        v_key := 'near:' || r.id || ':' || r.expected_close_date; perform app.auto_notify(v_org, 'opp_near_close', 'opportunity', r.id, v_key, 'Cơ hội ' || r.code || ' sắp đến ngày chốt (' || to_char(r.expected_close_date, 'DD/MM/YYYY') || ')', '/co-hoi/' || r.id, r.owner_id);
      end if;
      if r.health_class = 'high_risk' then v_key := 'risk:' || r.id || ':' || v_wk; perform app.auto_notify(v_org, 'opp_high_risk', 'opportunity', r.id, v_key, 'Cơ hội ' || r.code || ' có rủi ro cao (điểm sức khỏe ' || r.health_score || ')', '/co-hoi/' || r.id, r.owner_id); end if;
      if not r.has_dm and r.stage_position >= 5 then v_key := 'nodm:' || r.id; perform app.auto_notify(v_org, 'opp_no_decision_maker', 'opportunity', r.id, v_key, 'Cơ hội ' || r.code || ' chưa có người ra quyết định', '/co-hoi/' || r.id || '?tab=khach-hang', r.owner_id); end if;
      if not r.budget_verified and r.stage_position >= 5 then v_key := 'nobud:' || r.id; perform app.auto_notify(v_org, 'opp_no_budget', 'opportunity', r.id, v_key, 'Cơ hội ' || r.code || ' chưa xác minh ngân sách khách hàng', '/co-hoi/' || r.id, r.owner_id); end if;
      if r.big then v_key := 'big:' || r.id; perform app.auto_notify(v_org, 'opp_big_deal', 'opportunity', r.id, v_key, 'Cơ hội lớn ' || r.code || ' · ' || r.name, '/co-hoi/' || r.id, r.owner_id); end if;
    elsif r.stage_kind = 'won' and r.closed_on >= v_today - 7 then
      v_key := 'won:' || r.id;
      if app.rule_on(v_org, 'opp_won_handover') and app.auto_claim(v_org, 'opp_won_handover', 'opportunity', r.id, v_key, 'Bàn giao cơ hội ' || r.code) then
        insert into public.tasks (org_id, title, content, related_type, related_id, priority) values (v_org, 'Bàn giao cơ hội đã thắng ' || r.code, 'Bước bàn giao: ' || coalesce((select next_step from public.opportunities where id = r.id), '—'), 'opportunity', r.id, 'high') returning id into v_t;
        if r.owner_id is not null then insert into public.task_assignees (org_id, task_id, user_id) values (v_org, v_t, r.owner_id) on conflict do nothing; end if;
        perform app.auto_notify(v_org, 'opp_won_handover', 'opportunity', r.id, v_key || ':n', 'Cơ hội ' || r.code || ' đã thắng — hoàn tất bàn giao và tạo dự án', '/co-hoi/' || r.id, r.owner_id); v_n := v_n + 1;
      end if;
    elsif r.stage_kind = 'lost' and r.closed_on >= v_today - 7 and (select lost_note from public.opportunities where id = r.id) is null then
      v_key := 'lost:' || r.id; perform app.auto_notify(v_org, 'opp_lost_review', 'opportunity', r.id, v_key, 'Hãy phân tích lý do thua cơ hội ' || r.code || ' · ' || r.name, '/co-hoi/' || r.id, r.owner_id);
    end if;
  end loop;
  -- báo giá sắp hết hạn
  v_days := app.rule_param(v_org, 'opp_quote_expiring', 'days', 3);
  for r in select q.id, q.code, q.expiry_date, o.id oid, o.owner_id from public.quotes q join public.opportunities o on o.id = q.opportunity_id and o.deleted_at is null
      where q.org_id = v_org and q.deleted_at is null and q.status = 'sent' and q.expiry_date between v_today and v_today + v_days::int loop
    perform app.auto_notify(v_org, 'opp_quote_expiring', 'quote', r.id, 'qexp:' || r.id, 'Báo giá ' || r.code || ' sắp hết hạn (' || to_char(r.expiry_date, 'DD/MM/YYYY') || ')', '/bao-gia/' || r.id, r.owner_id);
  end loop;
  -- hợp đồng sắp hết hạn → tạo cơ hội gia hạn (một lần cho mỗi hợp đồng)
  if app.rule_on(v_org, 'opp_renewal') then
    v_days := app.rule_param(v_org, 'opp_renewal', 'days', 60);
    for r in select c.id, c.code, c.current_value, c.expiry_date, o.account_id, o.owner_id, o.contact_id, o.pipeline_id, o.name from public.contracts c join public.opportunities o on o.id = c.opportunity_id
        where c.org_id = v_org and c.deleted_at is null and c.status = 'active' and c.expiry_date between v_today and v_today + v_days::int loop
      if app.auto_claim(v_org, 'opp_renewal', 'contract', r.id, 'renew:' || r.id, 'Gia hạn ' || r.code) then
        insert into public.opportunities (org_id, name, account_id, contact_id, owner_id, opp_type, expected_close_date, pipeline_id, win_probability, expected_revenue, needs)
          values (v_org, 'Gia hạn hợp đồng ' || r.code || ' — ' || r.name, r.account_id, r.contact_id, r.owner_id, 'renewal', r.expiry_date - 15, r.pipeline_id, 30, r.current_value, 'Gia hạn hợp đồng ' || r.code || ' hết hạn ' || to_char(r.expiry_date, 'DD/MM/YYYY'))
          returning id into v_new;
        perform app.auto_notify(v_org, 'opp_renewal', 'opportunity', v_new, 'renewn:' || r.id, 'Đã tạo cơ hội gia hạn cho hợp đồng ' || r.code, '/co-hoi/' || v_new, r.owner_id); v_n := v_n + 1;
      end if;
    end loop;
  end if;
  select count(*) into v_n from public.automation_runs where org_id = v_org and rule_kind like 'opp_%' and rule_kind <> 'opp_tick' and created_at >= now() - interval '1 minute';
  return jsonb_build_object('ran', true, 'created', v_n);
end $$;

-- ---------------------------------------------------------------------
-- Báo cáo bán hàng: mỗi khối có khóa để bấm sang danh sách nguồn; số liệu lấy từ app.opportunity_rows (cùng nguồn với danh sách / KPI)
-- ---------------------------------------------------------------------
create or replace function public.opportunity_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_from date := coalesce(p_from, (date_trunc('month', app.today()) - interval '11 months')::date); v_to date := coalesce(p_to, app.today());
  v_cost boolean := app.has_permission('opportunities.view_cost'); v_res jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem báo cáo cơ hội' using errcode = '42501'; end if;
  if v_from > v_to then raise exception 'Khoảng thời gian không hợp lệ' using errcode = '22023'; end if;
  with r as materialized (select r.*, o.lost_reason_code, o.lost_competitor, o.win_reason, coalesce(o.agreed_value, r.value) won_value from app.opportunity_rows(false, null) r join public.opportunities o on o.id = r.id),
  hist as (select h.opportunity_id, h.to_stage_id, h.days_in_prev, h.changed_at from public.opportunity_stage_history h where h.opportunity_id in (select id from r)),
  st as (select s.id, s.name, s.position, s.kind from public.pipeline_stages s where s.org_id = v_org and s.pipeline_id = (select id from public.sales_pipelines where org_id = v_org and is_default)),
  slip as (select c.opportunity_id oid, c.new_value::date nv, c.old_value::date ov from public.opportunity_changes c where c.field = 'expected_close_date' and c.old_value is not null and c.new_value::date > c.old_value::date
      and c.changed_at::date between v_from and v_to and c.opportunity_id in (select id from r)),
  won as (select * from r where stage_kind = 'won' and closed_on between v_from and v_to), lost as (select * from r where stage_kind = 'lost' and closed_on between v_from and v_to)
  select jsonb_build_object('from', v_from, 'to', v_to,
    'funnel', (select coalesce(jsonb_agg(jsonb_build_object('stage_id', st.id, 'name', st.name, 'position', st.position, 'kind', st.kind,
        'entered', (select count(distinct h.opportunity_id) from hist h join r on r.id = h.opportunity_id where h.to_stage_id = st.id and r.created_at::date between v_from and v_to)) order by st.position), '[]'::jsonb) from st where st.kind <> 'hold'),
    'by_stage', (select coalesce(jsonb_agg(jsonb_build_object('stage_id', st.id, 'name', st.name, 'count', coalesce(g.n, 0), 'value', coalesce(g.v, 0), 'weighted', coalesce(g.w, 0)) order by st.position), '[]'::jsonb)
      from st left join (select stage_id, count(*) n, sum(value) v, sum(weighted) w from r where stage_kind in ('open', 'hold') group by 1) g on g.stage_id = st.id where st.kind in ('open', 'hold')),
    'stage_aging', (select coalesce(jsonb_agg(jsonb_build_object('name', st.name, 'avg_days', a.d, 'n', a.n) order by st.position), '[]'::jsonb) from st join (
        select h.from_stage_id sid, round(avg(h.days_in_prev), 1) d, count(*)::int n from public.opportunity_stage_history h
        where h.org_id = v_org and h.from_stage_id is not null and h.changed_at::date between v_from and v_to and h.opportunity_id in (select id from r) group by 1) a on a.sid = st.id),
    'by_owner', (select coalesce(jsonb_agg(to_jsonb(t) order by t.open_value desc), '[]'::jsonb) from (select coalesce(r.owner_id::text, 'none') key, coalesce(r.owner_name, 'Chưa giao') label, count(*) filter (where stage_kind = 'open')::int open_n,
        coalesce(sum(value) filter (where stage_kind = 'open'), 0) open_value, coalesce(sum(weighted) filter (where stage_kind = 'open'), 0) weighted,
        (select count(*) from won w where w.owner_id is not distinct from r.owner_id)::int won, (select coalesce(sum(w.won_value), 0) from won w where w.owner_id is not distinct from r.owner_id) won_value,
        (select count(*) from lost l where l.owner_id is not distinct from r.owner_id)::int lost from r group by r.owner_id, r.owner_name) t),
    'by_dept', (select coalesce(jsonb_agg(to_jsonb(t) order by t.open_value desc), '[]'::jsonb) from (select coalesce(dept_id::text, '') key, coalesce(dept_name, 'Chưa có phòng ban') label, count(*) filter (where stage_kind = 'open')::int open_n,
        coalesce(sum(value) filter (where stage_kind = 'open'), 0) open_value, coalesce(sum(weighted) filter (where stage_kind = 'open'), 0) weighted from r group by 1, 2) t),
    'by_industry', (select coalesce(jsonb_agg(to_jsonb(t) order by t.open_value desc), '[]'::jsonb) from (select coalesce(industry_id::text, '') key, coalesce(industry_name, 'Chưa phân loại') label, count(*) filter (where stage_kind = 'open')::int open_n,
        coalesce(sum(value) filter (where stage_kind = 'open'), 0) open_value from r group by 1, 2) t),
    'by_source', (select coalesce(jsonb_agg(to_jsonb(t) order by t.open_value desc), '[]'::jsonb) from (select coalesce(source_id::text, '') key, coalesce(source_name, 'Chưa rõ nguồn') label, count(*)::int n, count(*) filter (where stage_kind = 'open')::int open_n,
        coalesce(sum(value) filter (where stage_kind = 'open'), 0) open_value, count(*) filter (where stage_kind = 'won')::int won from r group by 1, 2) t),
    'by_product', (select coalesce(jsonb_agg(to_jsonb(t) order by t.value desc), '[]'::jsonb) from (select coalesce(pc.id::text, '') key, coalesce(pc.name, 'Chưa phân nhóm') label, count(distinct l.opportunity_id)::int n,
        coalesce(sum(l.total) filter (where r.stage_kind = 'open'), 0) value from public.opportunity_products l join r on r.id = l.opportunity_id left join public.products pr on pr.id = l.product_id left join public.product_categories pc on pc.id = pr.category_id where not l.is_optional group by 1, 2) t),
    'win_loss', jsonb_build_object('won', (select count(*) from won), 'lost', (select count(*) from lost), 'won_value', (select coalesce(sum(won_value), 0) from won), 'lost_value', (select coalesce(sum(value), 0) from lost),
      'win_rate', (select case when (select count(*) from won) + (select count(*) from lost) > 0 then round((select count(*) from won)::numeric / ((select count(*) from won) + (select count(*) from lost)) * 100, 1) end),
      'lost_reasons', (select coalesce(jsonb_agg(jsonb_build_object('code', coalesce(lost_reason_code, 'other'), 'count', n, 'value', v) order by n desc), '[]'::jsonb) from (select lost_reason_code, count(*) n, sum(value) v from lost group by 1) z),
      'win_reasons', (select coalesce(jsonb_agg(jsonb_build_object('reason', win_reason, 'count', n) order by n desc), '[]'::jsonb) from (select win_reason, count(*) n from won where win_reason is not null group by 1 order by 2 desc limit 10) z),
      'by_competitor', (select coalesce(jsonb_agg(jsonb_build_object('competitor', lost_competitor, 'lost', n) order by n desc), '[]'::jsonb) from (select lost_competitor, count(*) n from lost where lost_competitor is not null group by 1) z),
      'by_owner', (select coalesce(jsonb_agg(jsonb_build_object('owner', coalesce(o.owner_name, 'Chưa giao'), 'won', o.w, 'lost', o.l, 'rate', case when o.w + o.l > 0 then round(o.w::numeric / (o.w + o.l) * 100, 1) end)), '[]'::jsonb)
        from (select x.owner_name, count(*) filter (where x.stage_kind = 'won') w, count(*) filter (where x.stage_kind = 'lost') l from r x where x.closed_on between v_from and v_to and x.stage_kind in ('won', 'lost') group by 1) o)),
    'cycle', jsonb_build_object('avg_days', (select round(avg(cycle_days), 1) from won), 'n', (select count(*) from won)),
    'slippage', jsonb_build_object('count', (select count(*) from slip), 'avg_days', (select round(avg(nv - ov), 1) from slip), 'opportunities', (select count(distinct oid) from slip)),
    'overdue', (select count(*) from r where overdue), 'stale', (select count(*) from r where stale),
    'health', (select coalesce(jsonb_agg(jsonb_build_object('class', coalesce(health_class, 'unknown'), 'count', n, 'value', v)), '[]'::jsonb) from (select health_class, count(*) n, sum(value) v from r where stage_kind = 'open' group by 1) z),
    'top_deals', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'account', account_name, 'value', value, 'stage', stage_name, 'owner', owner_name, 'probability', probability) order by value desc), '[]'::jsonb)
      from (select * from r where stage_kind = 'open' order by value desc limit 10) z),
    'top_owners', (select coalesce(jsonb_agg(jsonb_build_object('owner', owner_name, 'won_value', v, 'won', n) order by v desc), '[]'::jsonb) from (select owner_name, sum(won_value) v, count(*) n from won group by 1 order by 2 desc limit 10) z),
    'discount', jsonb_build_object('won_avg_pct', (select round(avg(case when (r2.subtotal + r2.discount_total) > 0 then r2.discount_total / (r2.subtotal + r2.discount_total) * 100 end), 1) from won r2),
      'lost_avg_pct', (select round(avg(case when (r2.subtotal + r2.discount_total) > 0 then r2.discount_total / (r2.subtotal + r2.discount_total) * 100 end), 1) from lost r2)),
    'price_books', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(price_book_name, 'Không dùng bảng giá'), 'won', w, 'lost', l, 'open', o)), '[]'::jsonb)
      from (select price_book_name, count(*) filter (where stage_kind = 'won') w, count(*) filter (where stage_kind = 'lost') l, count(*) filter (where stage_kind = 'open') o from r group by 1) z),
    'profit', case when v_cost then (select jsonb_build_object('open_profit', coalesce(sum(gross_profit) filter (where stage_kind = 'open'), 0), 'won_profit', coalesce(sum(gross_profit) filter (where stage_kind = 'won' and closed_on between v_from and v_to), 0)) from r) end,
    'quality', jsonb_build_object('open', (select count(*) from r where stage_kind = 'open'), 'no_close_date', (select count(*) from r where stage_kind = 'open' and expected_close_date is null),
      'no_next_step', (select count(*) from r where stage_kind = 'open' and nullif(trim(coalesce(next_step, '')), '') is null), 'no_contact', (select count(*) from r where stage_kind = 'open' and contact_id is null),
      'no_products', (select count(*) from r where stage_kind = 'open' and product_count = 0), 'no_owner', (select count(*) from r where owner_id is null), 'no_dm', (select count(*) from r where stage_kind = 'open' and not has_dm)),
    'targets', (select coalesce(jsonb_agg(jsonb_build_object('owner', coalesce(pr.full_name, '—'), 'target', t.amount, 'won', (select coalesce(sum(w.won_value), 0) from r w where w.owner_id = t.scope_id and w.stage_kind = 'won' and w.closed_on >= t.period_start and w.closed_on < (t.period_start + interval '1 month')),
        'period', t.period_start)), '[]'::jsonb) from public.sales_targets t left join public.profiles pr on pr.id = t.scope_id where t.org_id = v_org and t.scope_type = 'user' and t.period_type = 'month' and t.period_start >= date_trunc('month', v_from) and t.period_start <= v_to
        and (app.has_permission('opportunities.forecast_view') or t.scope_id = auth.uid())),
    'forecast_accuracy', (select coalesce(jsonb_agg(jsonb_build_object('snapshot_id', s.id, 'taken_on', s.taken_on, 'label', s.label, 'predicted_weighted', (s.totals ->> 'weighted')::numeric,
        'closed_after', (select coalesce(sum(coalesce(o.agreed_value, o.expected_revenue)), 0) from public.forecast_snapshot_lines l join public.opportunities o on o.id = l.opportunity_id join public.pipeline_stages ps on ps.id = o.stage_id and ps.kind = 'won'
          where l.snapshot_id = s.id and o.closed_on >= s.taken_on)) order by s.taken_on desc), '[]'::jsonb) from (select * from public.forecast_snapshots where org_id = v_org and taken_on between v_from and v_to and app.has_permission('opportunities.forecast_view') order by taken_on desc limit 6) s))
  into v_res from (select 1) one;
  return v_res;
end $$;


-- Quy tắc tự động của Cơ hội: quyền riêng opportunities.automation, chỉ nhận các loại opp_*
create or replace function public.save_opp_automation_rule(p_kind text, p_enabled boolean, p_params jsonb default '{}'::jsonb, p_recipients text default 'owner') returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); k text; v numeric;
begin
  if v_org is null or not app.has_permission('opportunities.automation') then raise exception 'Bạn không có quyền cấu hình tự động hóa cơ hội' using errcode = '42501'; end if;
  if p_kind not like 'opp\_%' or p_kind = 'opp_tick' then raise exception 'Loại quy tắc không hợp lệ' using errcode = '22023'; end if;
  if p_recipients not in ('owner', 'managers', 'both') then raise exception 'Người nhận không hợp lệ' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(p_params, '{}'::jsonb)) loop
    if k not in ('days', 'hours', 'min_pct') then raise exception 'Tham số "%" không hợp lệ', k using errcode = '22023'; end if;
    v := (p_params ->> k)::numeric;
    if v < 0 or v > 3650 then raise exception 'Tham số "%" phải từ 0 đến 3650', k using errcode = '22023'; end if;
  end loop;
  insert into public.automation_rules (org_id, kind, enabled, params, recipients, updated_by) values (v_org, p_kind, coalesce(p_enabled, false), coalesce(p_params, '{}'::jsonb), p_recipients, auth.uid())
  on conflict (org_id, kind) do update set enabled = excluded.enabled, params = excluded.params, recipients = excluded.recipients, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'opportunity.automation_rule', 'opportunity_automation', null, jsonb_build_object('kind', p_kind, 'enabled', coalesce(p_enabled, false), 'params', p_params, 'recipients', p_recipients));
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['run_opportunity_automations', 'opportunity_report', 'save_opp_automation_rule']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
