-- =====================================================================
-- 1004 · Cơ hội 360 (đọc, tiếp): điều kiện chuyển giai đoạn, danh sách / Kanban, KPI, chi tiết, dòng thời gian, lịch sử
-- =====================================================================

-- Điều kiện chưa đạt khi chuyển cơ hội sang giai đoạn p_stage (rỗng = chuyển được). Dùng chung cho RPC đổi giai đoạn, Kanban và giao diện.
create or replace function app.opp_stage_blockers(p_opp uuid, p_stage uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare o public.opportunities%rowtype; cur public.pipeline_stages; s public.pipeline_stages; r text[] := '{}'; k text; v_gate text; v_miss text[];
begin
  select * into o from public.opportunities where id = p_opp;
  select * into cur from public.pipeline_stages where id = o.stage_id;
  select * into s from public.pipeline_stages where id = p_stage;
  if o.id is null or s.id is null then return array['Không tìm thấy cơ hội hoặc giai đoạn']; end if;
  if s.pipeline_id <> o.pipeline_id then return array['Giai đoạn không thuộc quy trình của cơ hội']; end if;
  if not s.is_active then r := r || 'Giai đoạn đã ngưng sử dụng'::text; end if;
  if s.id = cur.id then return array['Cơ hội đang ở giai đoạn này']; end if;
  if s.allowed_from is not null and not (cur.id = any (s.allowed_from)) then r := r || ('Chỉ chuyển vào "' || s.name || '" từ: ' || array_to_string(array(select name from public.pipeline_stages where id = any (s.allowed_from) order by position), ', ')); end if;
  if s.entry_perm is not null and not app.has_permission(s.entry_perm) then r := r || ('Bạn không có quyền chuyển vào giai đoạn "' || s.name || '"'); end if;
  if cur.kind = 'won' then r := r || 'Cơ hội đã thắng — dùng "Mở lại cơ hội" (cần quyền) nếu cần thay đổi'::text; end if;
  if cur.kind = 'lost' and not app.has_permission('opportunities.reopen') then r := r || 'Cơ hội đã thua — cần quyền mở lại cơ hội'::text; end if;
  -- điều kiện chuyển RA khỏi giai đoạn hiện tại (checklist bắt buộc) khi đi tiếp về phía trước
  if cur.kind = 'open' and (s.position > cur.position or s.kind = 'won') then
    v_miss := array(select i.label from public.opportunity_checklist_items i where i.opportunity_id = o.id and i.stage_id = cur.id and i.required and not i.done order by i.label);
    if coalesce(array_length(v_miss, 1), 0) > 0 then r := r || ('Checklist bắt buộc của giai đoạn "' || cur.name || '" chưa xong: ' || array_to_string(v_miss, '; ')); end if;
  end if;
  -- điều kiện chuyển VÀO (trường bắt buộc)
  if s.kind <> 'lost' then
    foreach k in array s.required_fields loop
      if k = 'contact_id' and o.contact_id is null then r := r || 'Chưa có người liên hệ chính'::text;
      elsif k = 'expected_close_date' and o.expected_close_date is null then r := r || 'Chưa có ngày dự kiến chốt'::text;
      elsif k = 'next_step' and nullif(trim(coalesce(o.next_step, '')), '') is null then r := r || 'Chưa có bước hành động tiếp theo'::text;
      elsif k = 'needs' and nullif(trim(coalesce(o.needs, '')), '') is null then r := r || 'Chưa ghi nhận nhu cầu của khách hàng'::text;
      elsif k = 'budget_verified' and not o.budget_verified then r := r || 'Ngân sách khách hàng chưa được xác minh'::text;
      elsif k = 'need_verified' and not o.need_verified then r := r || 'Nhu cầu khách hàng chưa được xác minh'::text;
      elsif k = 'decision_maker' and not exists (select 1 from public.opportunity_contacts m where m.opportunity_id = o.id and m.role in ('decision_maker', 'economic_buyer') and m.verified) then r := r || 'Chưa có người ra quyết định đã xác minh'::text;
      elsif k = 'has_products' and not exists (select 1 from public.opportunity_products where opportunity_id = o.id and not is_optional) then r := r || 'Chưa có sản phẩm / dịch vụ'::text;
      elsif k = 'has_quote' and not exists (select 1 from public.quotes where opportunity_id = o.id and deleted_at is null) then r := r || 'Chưa có báo giá'::text;
      elsif k = 'quote_accepted' and not exists (select 1 from public.quotes where opportunity_id = o.id and deleted_at is null and status = 'accepted')
            and not exists (select 1 from public.contracts where opportunity_id = o.id and deleted_at is null and status = 'active') then r := r || 'Chưa có báo giá được khách chấp nhận'::text;
      end if;
    end loop;
  end if;
  if s.requires_approval then v_gate := app.opp_gate(o.id); if v_gate is not null then r := r || v_gate; end if; end if;
  if s.kind = 'lost' and exists (select 1 from public.contracts where opportunity_id = o.id and status in ('pending', 'active') and deleted_at is null) then r := r || 'Cơ hội đang có hợp đồng — hủy hợp đồng trước'::text; end if;
  return r;
end $$;
revoke all on function app.opp_stage_blockers(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Danh sách / Kanban: lọc AND/OR, tìm không dấu, sắp xếp, phân trang phía máy chủ
-- ---------------------------------------------------------------------
create or replace function public.opportunity_list(p_q text default null, p_view text default null, p_f jsonb default '{}'::jsonb, p_mode text default 'and',
  p_archived boolean default false, p_ids uuid[] default null, p_sort text default 'created', p_dir text default 'desc', p_limit int default 20, p_offset int default 0,
  p_board boolean default false, p_pipeline uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_q text := nullif(trim(coalesce(p_q, '')), ''); v_like text; v_view text; v_adv text[] := '{}'; v_f jsonb := coalesce(p_f, '{}'::jsonb);
  v_order text; v_res jsonb; v_lim int := least(greatest(coalesce(p_limit, 20), 1), 5000); v_off int := greatest(coalesce(p_offset, 0), 0); v_arr text[]; v_tmp text; v_cost boolean := app.has_permission('opportunities.view_cost');
  v_near int := (app.opp_cfg(app.current_org_id()) ->> 'near_close_days')::int; v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then ' asc nulls last' else ' desc nulls last' end;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem cơ hội' using errcode = '42501'; end if;
  if p_archived and not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền xem cơ hội đã lưu trữ' using errcode = '42501'; end if;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(app.unaccent_vi(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_order := (case p_sort when 'name' then 'f.name' when 'code' then 'f.code' when 'account' then 'f.account_name' when 'stage' then 'f.stage_position' when 'owner' then 'f.owner_name' when 'value' then 'f.value'
    when 'probability' then 'f.probability' when 'weighted' then 'f.weighted' when 'close' then 'f.expected_close_date' when 'closed' then 'f.closed_on' when 'days_in_stage' then 'f.days_in_stage'
    when 'cycle' then 'f.cycle_days' when 'priority' then $o$(case f.priority when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 else 1 end)$o$ when 'health' then 'f.health_score'
    when 'activity' then 'f.last_activity' when 'updated' then 'f.updated_at' when 'margin' then (case when v_cost then 'f.margin_pct' else 'f.created_at' end) when 'profit' then (case when v_cost then 'f.gross_profit' else 'f.created_at' end)
    when 'quotes' then 'f.quote_count' else 'f.created_at' end) || v_dir || ', f.created_at desc, f.id';
  v_view := case coalesce(p_view, '')
    when 'open' then $c$f.stage_kind in ('open', 'hold')$c$ when 'mine' then format('f.owner_id = %L::uuid', auth.uid())
    when 'new_month' then format($c$f.created_at::date >= %L::date$c$, date_trunc('month', v_today)::date)
    when 'won' then $c$f.stage_kind = 'won'$c$ when 'lost' then $c$f.stage_kind = 'lost'$c$ when 'hold' then $c$f.stage_kind = 'hold'$c$ when 'overdue' then 'f.overdue' when 'stale' then 'f.stale'
    when 'at_risk' then $c$f.health_class in ('risk', 'high_risk')$c$ when 'near7' then 'f.near7' when 'near30' then 'f.near30'
    when 'no_quote' then $c$(f.stage_kind = 'open' and f.quote_count = 0)$c$ when 'no_dm' then $c$(f.stage_kind = 'open' and not f.has_dm)$c$ when 'needs_approval' then 'f.needs_approval' when 'big' then 'f.big'
    else 'true' end;
  if jsonb_typeof(v_f -> 'stages') = 'array' and jsonb_array_length(v_f -> 'stages') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'stages') x where x ~ '^[0-9a-f-]{36}$');
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.stage_id::text = any (%L::text[])', v_arr); end if;
  end if;
  if nullif(v_f ->> 'kind', '') in ('open', 'won', 'lost', 'hold') then v_adv := v_adv || format('f.stage_kind = %L', v_f ->> 'kind'); end if;
  if nullif(v_f ->> 'pipeline', '') is not null then v_adv := v_adv || format('f.pipeline_id = %L::uuid', v_f ->> 'pipeline'); end if;
  if nullif(v_f ->> 'type', '') is not null then v_adv := v_adv || format('f.opp_type = %L', v_f ->> 'type'); end if;
  if nullif(v_f ->> 'source', '') is not null then v_adv := v_adv || format('f.source_id = %L::uuid', v_f ->> 'source'); end if;
  if nullif(v_f ->> 'account', '') is not null then v_adv := v_adv || format('f.account_id = %L::uuid', v_f ->> 'account'); end if;
  if nullif(v_f ->> 'contact', '') is not null then v_adv := v_adv || format('(f.contact_id = %1$L::uuid or exists (select 1 from public.opportunity_contacts m where m.opportunity_id = f.id and m.contact_id = %1$L::uuid))', v_f ->> 'contact'); end if;
  if nullif(v_f ->> 'industry', '') is not null then v_adv := v_adv || format('f.industry_id = %L::uuid', v_f ->> 'industry'); end if;
  if nullif(v_f ->> 'owner', '') = 'none' then v_adv := array_append(v_adv, 'f.owner_id is null'::text);
  elsif nullif(v_f ->> 'owner', '') is not null then v_adv := v_adv || format('f.owner_id = %L::uuid', v_f ->> 'owner'); end if;
  if nullif(v_f ->> 'dept', '') is not null then v_adv := v_adv || format('f.dept_id = %L::uuid', v_f ->> 'dept'); end if;
  if nullif(v_f ->> 'product', '') is not null then v_adv := v_adv || format('exists (select 1 from public.opportunity_products l where l.opportunity_id = f.id and l.product_id = %L::uuid)', v_f ->> 'product'); end if;
  if nullif(v_f ->> 'category', '') is not null then v_adv := v_adv || format('exists (select 1 from public.opportunity_products l join public.products p on p.id = l.product_id where l.opportunity_id = f.id and p.category_id = %L::uuid)', v_f ->> 'category'); end if;
  if nullif(v_f ->> 'priority', '') is not null then v_adv := v_adv || format('f.priority = %L', v_f ->> 'priority'); end if;
  if nullif(v_f ->> 'forecast', '') is not null then v_adv := v_adv || format('f.forecast = %L', v_f ->> 'forecast'); end if;
  if nullif(v_f ->> 'health', '') is not null then v_adv := v_adv || format('f.health_class = %L', v_f ->> 'health'); end if;
  if nullif(v_f ->> 'label', '') is not null then v_adv := v_adv || format('f.labels @> jsonb_build_array(jsonb_build_object(%L, %L))', 'id', v_f ->> 'label'); end if;
  if nullif(v_f ->> 'value_min', '') is not null then v_adv := v_adv || format('f.value >= %L::numeric', v_f ->> 'value_min'); end if;
  if nullif(v_f ->> 'value_max', '') is not null then v_adv := v_adv || format('f.value <= %L::numeric', v_f ->> 'value_max'); end if;
  if v_cost and nullif(v_f ->> 'profit_min', '') is not null then v_adv := v_adv || format('f.gross_profit >= %L::numeric', v_f ->> 'profit_min'); end if;
  if v_cost and nullif(v_f ->> 'profit_max', '') is not null then v_adv := v_adv || format('f.gross_profit <= %L::numeric', v_f ->> 'profit_max'); end if;
  if nullif(v_f ->> 'prob_min', '') is not null then v_adv := v_adv || format('f.probability >= %L::numeric', v_f ->> 'prob_min'); end if;
  if nullif(v_f ->> 'prob_max', '') is not null then v_adv := v_adv || format('f.probability <= %L::numeric', v_f ->> 'prob_max'); end if;
  if nullif(v_f ->> 'health_min', '') is not null then v_adv := v_adv || format('f.health_score >= %L::int', v_f ->> 'health_min'); end if;
  if nullif(v_f ->> 'health_max', '') is not null then v_adv := v_adv || format('f.health_score <= %L::int', v_f ->> 'health_max'); end if;
  if nullif(v_f ->> 'close_from', '') is not null then v_adv := v_adv || format('f.expected_close_date >= %L::date', v_f ->> 'close_from'); end if;
  if nullif(v_f ->> 'close_to', '') is not null then v_adv := v_adv || format('f.expected_close_date <= %L::date', v_f ->> 'close_to'); end if;
  if nullif(v_f ->> 'closed_from', '') is not null then v_adv := v_adv || format('f.closed_on >= %L::date', v_f ->> 'closed_from'); end if;
  if nullif(v_f ->> 'closed_to', '') is not null then v_adv := v_adv || format('f.closed_on <= %L::date', v_f ->> 'closed_to'); end if;
  if nullif(v_f ->> 'created_from', '') is not null then v_adv := v_adv || format('f.created_at::date >= %L::date', v_f ->> 'created_from'); end if;
  if nullif(v_f ->> 'created_to', '') is not null then v_adv := v_adv || format('f.created_at::date <= %L::date', v_f ->> 'created_to'); end if;
  if nullif(v_f ->> 'activity_from', '') is not null then v_adv := v_adv || format('f.last_activity::date >= %L::date', v_f ->> 'activity_from'); end if;
  if nullif(v_f ->> 'activity_to', '') is not null then v_adv := v_adv || format('f.last_activity::date <= %L::date', v_f ->> 'activity_to'); end if;
  if coalesce(v_f ->> 'overdue', '') = 'true' then v_adv := array_append(v_adv, 'f.overdue'::text); end if;
  if coalesce(v_f ->> 'stale', '') = 'true' then v_adv := array_append(v_adv, 'f.stale'::text); end if;
  if coalesce(v_f ->> 'no_quote', '') = 'true' then v_adv := array_append(v_adv, $c$(f.stage_kind = 'open' and f.quote_count = 0)$c$); end if;
  if coalesce(v_f ->> 'no_dm', '') = 'true' then v_adv := array_append(v_adv, $c$(f.stage_kind = 'open' and not f.has_dm)$c$); end if;
  if coalesce(v_f ->> 'needs_approval', '') = 'true' then v_adv := array_append(v_adv, 'f.needs_approval'::text); end if;
  if coalesce(v_f ->> 'near', '') = 'true' then v_adv := array_append(v_adv, 'f.near7'::text); end if;
  v_tmp := case when coalesce(array_length(v_adv, 1), 0) = 0 then 'true' else '(' || array_to_string(v_adv, case when lower(coalesce(p_mode, 'and')) = 'or' then ' or ' else ' and ' end) || ')' end;

  execute format($f$
    with r as materialized (select * from app.opportunity_rows($1, null)),
    f as (
      select f.* from r as f
      where (%s) and %s and ($3::uuid[] is null or f.id = any ($3)) and ($6::uuid is null or f.pipeline_id = $6)
        and ($2::text is null or app.unaccent_vi(f.name || ' ' || f.code || ' ' || f.account_name || ' ' || coalesce(f.account_code, '') || ' ' || coalesce(f.contact_name, '') || ' ' || coalesce(f.owner_name, '')) like $2
             or exists (select 1 from public.opportunity_products l where l.opportunity_id = f.id and app.unaccent_vi(l.description) like $2))
    )
    select jsonb_build_object(
      'total', (select count(*) from f), 'sums', (select jsonb_build_object('value', coalesce(sum(f.value), 0), 'weighted', coalesce(sum(f.weighted), 0)) from f),
      'rows', case when $7 then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(t) - 'score_factors') from (select f.* from f order by %s limit $4 offset $5) t), '[]'::jsonb) end,
      'board', case when not $7 then null else (select coalesce(jsonb_agg(jsonb_build_object('stage_id', s.id, 'name', s.name, 'color', s.color, 'kind', s.kind, 'position', s.position, 'default_probability', s.default_probability,
          'count', coalesce(g.n, 0), 'value', coalesce(g.v, 0), 'weighted', coalesce(g.w, 0), 'overdue', coalesce(g.od, 0), 'risk', coalesce(g.rk, 0),
          'cards', coalesce((select jsonb_agg(to_jsonb(c) - 'score_factors' order by c.value desc, c.created_at desc) from (select * from f where f.stage_id = s.id order by f.value desc, f.created_at desc limit $8) c), '[]'::jsonb)) order by s.position), '[]'::jsonb)
        from public.pipeline_stages s left join (select stage_id, count(*) n, sum(value) v, sum(weighted) w, count(*) filter (where overdue) od, count(*) filter (where risk) rk from f group by 1) g on g.stage_id = s.id
        where s.org_id = $9 and s.is_active and s.pipeline_id = coalesce($6, (select id from public.sales_pipelines where org_id = $9 and is_default))) end,
      'stages', (select coalesce(jsonb_agg(jsonb_build_object('stage_id', s.id, 'name', s.name, 'color', s.color, 'kind', s.kind, 'position', s.position, 'count', coalesce(g.n, 0), 'value', coalesce(g.v, 0), 'weighted', coalesce(g.w, 0)) order by s.position), '[]'::jsonb)
        from public.pipeline_stages s left join (select stage_id, count(*) n, sum(value) v, sum(weighted) w from f group by 1) g on g.stage_id = s.id
        where s.org_id = $9 and s.is_active and s.pipeline_id = coalesce($6, (select id from public.sales_pipelines where org_id = $9 and is_default))),
      'counts', (select jsonb_build_object('all', count(*), 'open', count(*) filter (where f.stage_kind in ('open', 'hold')), 'mine', count(*) filter (where f.owner_id = %L::uuid),
          'new_month', count(*) filter (where f.created_at::date >= %L::date), 'won', count(*) filter (where f.stage_kind = 'won'), 'lost', count(*) filter (where f.stage_kind = 'lost'), 'hold', count(*) filter (where f.stage_kind = 'hold'),
          'overdue', count(*) filter (where f.overdue), 'stale', count(*) filter (where f.stale), 'at_risk', count(*) filter (where f.health_class in ('risk', 'high_risk')),
          'near7', count(*) filter (where f.near7), 'near30', count(*) filter (where f.near30), 'no_quote', count(*) filter (where f.stage_kind = 'open' and f.quote_count = 0),
          'no_dm', count(*) filter (where f.stage_kind = 'open' and not f.has_dm), 'needs_approval', count(*) filter (where f.needs_approval), 'big', count(*) filter (where f.big)) from r as f where ($6::uuid is null or f.pipeline_id = $6))
    )$f$, v_view, v_tmp, v_order, auth.uid(), date_trunc('month', v_today)::date)
    into v_res using p_archived, v_like, p_ids, v_lim, v_off, p_pipeline, coalesce(p_board, false), 60, v_org;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- KPI kinh doanh (công thức chuẩn, không chia cho 0, tách biệt: giá trị cơ hội ≠ hợp đồng ≠ doanh thu kế toán ≠ tiền thực thu)
-- ---------------------------------------------------------------------
create or replace function public.opportunity_kpis(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_from date := coalesce(p_from, date_trunc('month', app.today())::date); v_to date := coalesce(p_to, app.today());
  v_cfg jsonb := app.opp_cfg(app.current_org_id()); v_res jsonb; v_ms date := date_trunc('month', app.today())::date; v_qs date := date_trunc('quarter', app.today())::date; v_ys date := date_trunc('year', app.today())::date;
  v_target numeric; v_won_p numeric; v_qual numeric; v_n_qual int; v_vel_won int; v_vel_lost int; v_vel_avg numeric; v_vel_cyc numeric; v_rate numeric; v_remain numeric;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem cơ hội' using errcode = '42501'; end if;
  if v_from > v_to then raise exception 'Khoảng thời gian không hợp lệ' using errcode = '22023'; end if;
  with r as materialized (select * from app.opportunity_rows(false, null))
  select jsonb_build_object('from', v_from, 'to', v_to,
    'total', count(*), 'open', count(*) filter (where r.stage_kind = 'open'), 'hold', count(*) filter (where r.stage_kind = 'hold'),
    'open_value', coalesce(sum(r.value) filter (where r.stage_kind = 'open'), 0), 'weighted', coalesce(sum(r.weighted) filter (where r.stage_kind = 'open'), 0),
    'new_period', count(*) filter (where r.created_at::date between v_from and v_to),
    'won', count(*) filter (where r.stage_kind = 'won' and r.closed_on between v_from and v_to), 'lost', count(*) filter (where r.stage_kind = 'lost' and r.closed_on between v_from and v_to),
    'won_value', coalesce(sum(coalesce(o.agreed_value, r.value)) filter (where r.stage_kind = 'won' and r.closed_on between v_from and v_to), 0),
    'lost_value', coalesce(sum(r.value) filter (where r.stage_kind = 'lost' and r.closed_on between v_from and v_to), 0),
    'avg_open_value', case when count(*) filter (where r.stage_kind = 'open') > 0 then round(avg(r.value) filter (where r.stage_kind = 'open'), 0) end,
    'avg_cycle_days', (select round(avg(r2.cycle_days), 1) from r r2 where r2.stage_kind = 'won' and r2.closed_on between v_from and v_to),
    'overdue', count(*) filter (where r.overdue), 'risk', count(*) filter (where r.health_class in ('risk', 'high_risk')), 'stale', count(*) filter (where r.stale),
    'near7', count(*) filter (where r.near7), 'near30', count(*) filter (where r.near30),
    'conversion_created', count(*) filter (where r.created_at::date between v_from and v_to),
    'conversion_won', count(*) filter (where r.created_at::date between v_from and v_to and r.stage_kind = 'won'),
    'no_quote', count(*) filter (where r.stage_kind = 'open' and r.quote_count = 0), 'no_dm', count(*) filter (where r.stage_kind = 'open' and not r.has_dm), 'needs_approval', count(*) filter (where r.needs_approval),
    'health_insufficient', count(*) filter (where r.stage_kind = 'open' and not r.health_scored),
    'fc_month', coalesce(sum(coalesce(o.agreed_value, r.value)) filter (where r.stage_kind = 'won' and r.closed_on >= v_ms and r.closed_on < v_ms + interval '1 month'), 0)
        + coalesce(sum(r.weighted) filter (where r.stage_kind = 'open' and r.forecast <> 'omitted' and r.expected_close_date >= v_ms and r.expected_close_date < v_ms + interval '1 month'), 0),
    'fc_quarter', coalesce(sum(coalesce(o.agreed_value, r.value)) filter (where r.stage_kind = 'won' and r.closed_on >= v_qs and r.closed_on < v_qs + interval '3 months'), 0)
        + coalesce(sum(r.weighted) filter (where r.stage_kind = 'open' and r.forecast <> 'omitted' and r.expected_close_date >= v_qs and r.expected_close_date < v_qs + interval '3 months'), 0),
    'fc_year', coalesce(sum(coalesce(o.agreed_value, r.value)) filter (where r.stage_kind = 'won' and r.closed_on >= v_ys and r.closed_on < v_ys + interval '1 year'), 0)
        + coalesce(sum(r.weighted) filter (where r.stage_kind = 'open' and r.forecast <> 'omitted' and r.expected_close_date >= v_ys and r.expected_close_date < v_ys + interval '1 year'), 0),
    'won_month', coalesce(sum(coalesce(o.agreed_value, r.value)) filter (where r.stage_kind = 'won' and r.closed_on >= v_ms and r.closed_on < v_ms + interval '1 month'), 0),
    'qual_month_value', coalesce(sum(r.value) filter (where r.stage_kind = 'open' and r.forecast <> 'omitted' and r.probability > 0 and r.expected_close_date >= v_ms and r.expected_close_date < v_ms + interval '1 month'), 0),
    'qual_n', count(*) filter (where r.stage_kind = 'open' and r.forecast <> 'omitted' and r.probability > 0))
  into v_res from r left join public.opportunities o on o.id = r.id;
  v_res := v_res || jsonb_build_object('win_rate', case when (v_res ->> 'won')::int + (v_res ->> 'lost')::int > 0 then round((v_res ->> 'won')::numeric / ((v_res ->> 'won')::int + (v_res ->> 'lost')::int) * 100, 1) end,
    'conversion_rate', case when (v_res ->> 'conversion_created')::int > 0 then round((v_res ->> 'conversion_won')::numeric / (v_res ->> 'conversion_created')::int * 100, 1) end);
  -- chỉ tiêu tháng: chỉ tiêu toàn doanh nghiệp; nếu chưa đặt thì cộng chỉ tiêu cá nhân của kỳ
  select coalesce((select amount from public.sales_targets where org_id = v_org and scope_type = 'org' and period_type = 'month' and period_start = v_ms),
    (select nullif(sum(amount), 0) from public.sales_targets where org_id = v_org and scope_type = 'user' and period_type = 'month' and period_start = v_ms)) into v_target;
  v_remain := v_target - (v_res ->> 'won_month')::numeric;
  -- Sales Velocity dùng 365 ngày gần nhất để mẫu đủ lớn
  select count(*) filter (where k.stage_kind = 'won'), count(*) filter (where k.stage_kind = 'lost'), avg(k.value) filter (where k.stage_kind = 'won'), avg(k.cycle_days) filter (where k.stage_kind = 'won')
    into v_vel_won, v_vel_lost, v_vel_avg, v_vel_cyc from app.opportunity_rows(false, null) k where k.stage_kind in ('won', 'lost') and k.closed_on >= v_today - 365;
  v_rate := case when v_vel_won + v_vel_lost > 0 then v_vel_won::numeric / (v_vel_won + v_vel_lost) end;
  return v_res || jsonb_build_object('target_month', v_target, 'target_pct', case when v_target > 0 then round((v_res ->> 'won_month')::numeric / v_target * 100, 1) end,
    'coverage', case when v_remain > 0 then round((v_res ->> 'qual_month_value')::numeric / v_remain, 2) end,
    'velocity', case when v_rate is not null and coalesce(v_vel_cyc, 0) > 0 and v_vel_avg is not null then round((v_res ->> 'qual_n')::numeric * v_vel_avg * v_rate / v_vel_cyc, 0) end,
    'velocity_sample', v_vel_won + v_vel_lost, 'forecast_adjust', app.has_permission('opportunities.forecast_adjust'));
end $$;

-- ---------------------------------------------------------------------
-- Chi tiết một cơ hội
-- ---------------------------------------------------------------------
create or replace function public.opportunity_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_row jsonb; v_raw jsonb; v_cost boolean := app.has_permission('opportunities.view_cost'); v_cfg jsonb; v_stages jsonb; o public.opportunities%rowtype;
begin
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem cơ hội' using errcode = '42501'; end if;
  select to_jsonb(x) into v_row from app.opportunity_rows(false, array[p_id]) x;
  if v_row is null and app.has_permission('crm.archive') then select to_jsonb(x) into v_row from app.opportunity_rows(true, array[p_id]) x; end if;
  if v_row is null then return null; end if;
  select * into o from public.opportunities where id = p_id;
  select to_jsonb(c) - 'org_id' - 'created_by' into v_raw from public.opportunities c where c.id = p_id;
  v_cfg := app.opp_cfg(o.org_id);
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'color', s.color, 'kind', s.kind, 'position', s.position, 'default_probability', s.default_probability, 'expected_days', s.expected_days,
      'required_fields', s.required_fields, 'requires_approval', s.requires_approval, 'forecast_category', s.forecast_category,
      'blockers', case when s.id = o.stage_id then '[]'::jsonb else to_jsonb(app.opp_stage_blockers(p_id, s.id)) end) order by s.position), '[]'::jsonb)
    into v_stages from public.pipeline_stages s where s.pipeline_id = o.pipeline_id and s.is_active;
  return v_row || jsonb_build_object('raw', v_raw, 'stages', v_stages, 'cost_ok', v_cost, 'gate', app.opp_gate(p_id), 'needs', to_jsonb(app.opp_needs(p_id)), 'fingerprint', app.opp_fingerprint(p_id),
    'cfg', jsonb_build_object('min_margin_pct', v_cfg -> 'min_margin_pct', 'discount_levels', v_cfg -> 'discount_levels', 'health_thresholds', v_cfg -> 'health_thresholds', 'stale_days', v_cfg -> 'stale_days'),
    'can', jsonb_build_object('close', app.has_permission('opportunities.close'), 'reopen', app.has_permission('opportunities.reopen'), 'discount', app.has_permission('opportunities.discount'), 'approve', app.has_permission('opportunities.approve'),
      'commission', app.has_permission('opportunities.view_commission'), 'cost', v_cost, 'files', app.has_permission('crm.files'), 'assign', app.has_permission('crm.assign'), 'audit', app.has_permission('crm.audit'),
      'project', app.has_permission('projects.create')));
end $$;

-- Dòng thời gian thống nhất (lọc theo loại + tìm nội dung + người thực hiện)
create or replace function public.opportunity_timeline(p_id uuid, p_kind text default null, p_q text default null, p_by uuid default null, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_res jsonb; v_money boolean := app.has_permission('finance.view'); v_like text := case when nullif(trim(coalesce(p_q, '')), '') is null then null else '%' || app.unaccent_vi(trim(p_q)) || '%' end;
begin
  if not app.can_see_opp(p_id) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', z.kind, 'at', z.at, 'by', z.by, 'by_id', z.by_id, 'title', z.title, 'detail', z.detail, 'href', z.href) order by z.at desc), '[]'::jsonb) into v_res
  from (select * from (
      select 'activity:' || a.kind kind, a.occurred_at at, pr.full_name by, a.created_by by_id, (case a.kind when 'call' then 'Gọi điện' when 'email' then 'Email' when 'meeting' then 'Cuộc họp' when 'care' then 'Chăm sóc' when 'complaint' then 'Khiếu nại'
          when 'message' then 'Tin nhắn' when 'appointment' then 'Lịch hẹn' when 'feedback' then 'Phản hồi khách hàng' else 'Hoạt động khác' end) || coalesce(case a.direction when 'inbound' then ' (đến)' when 'outbound' then ' (đi)' end, '') title,
        a.summary detail, null::text href from public.account_activities a left join public.profiles pr on pr.id = a.created_by where a.opportunity_id = p_id
      union all select 'note', n.created_at, pr.full_name, n.created_by, 'Ghi chú', n.body, null from public.crm_notes n left join public.profiles pr on pr.id = n.created_by where n.entity_type = 'opportunity' and n.entity_id = p_id and n.deleted_at is null
      union all select 'task', t.created_at, pr.full_name, t.created_by, 'Công việc: ' || t.title, case t.status when 'completed' then 'Đã hoàn thành' when 'cancelled' then 'Đã hủy' when 'in_progress' then 'Đang thực hiện' else 'Chưa bắt đầu' end, null
        from public.tasks t left join public.profiles pr on pr.id = t.created_by where t.related_type = 'opportunity' and t.related_id = p_id and t.deleted_at is null
      union all select 'stage', h.changed_at, pr.full_name, h.changed_by, case when h.from_stage_id is null then 'Tạo cơ hội' else 'Chuyển giai đoạn' end,
        case when h.from_stage_id is null then 'Giai đoạn đầu: ' || coalesce(tn.name, '—') else coalesce(fn.name, '—') || ' → ' || coalesce(tn.name, '—') || coalesce(' · ' || h.note, '') end, null
        from public.opportunity_stage_history h left join public.profiles pr on pr.id = h.changed_by left join public.pipeline_stages fn on fn.id = h.from_stage_id left join public.pipeline_stages tn on tn.id = h.to_stage_id where h.opportunity_id = p_id
      union all select 'change', c.changed_at, pr.full_name, c.changed_by, (case c.field when 'expected_revenue' then 'Thay đổi giá trị' when 'win_probability' then 'Thay đổi xác suất' when 'expected_close_date' then 'Thay đổi ngày dự kiến chốt'
          when 'forecast' then 'Thay đổi Forecast Category' else 'Đổi người phụ trách' end),
        case when c.field = 'owner_id' then (select coalesce(po.full_name, '—') || ' → ' || coalesce(pn.full_name, '—') from (select 1) q left join public.profiles po on po.id = nullif(c.old_value, '')::uuid left join public.profiles pn on pn.id = nullif(c.new_value, '')::uuid)
             when c.field = 'expected_revenue' and not v_money then 'Giá trị được cập nhật' else coalesce(c.old_value, '—') || ' → ' || coalesce(c.new_value, '—') end, null
        from public.opportunity_changes c left join public.profiles pr on pr.id = c.changed_by where c.opportunity_id = p_id
      union all select 'product', l.created_at, null, null, 'Sản phẩm / dịch vụ: ' || l.description, case when v_money then to_char(l.total, 'FM999G999G999G990') || ' đ' end, null from public.opportunity_products l where l.opportunity_id = p_id
      union all select 'quote', q.created_at, pr.full_name, q.created_by, 'Báo giá ' || q.code || ' v' || q.version, 'Trạng thái: ' || q.status::text, '/bao-gia/' || q.id from public.quotes q left join public.profiles pr on pr.id = q.created_by where q.opportunity_id = p_id and q.deleted_at is null
      union all select 'contract', c.created_at, pr.full_name, c.created_by, 'Hợp đồng ' || c.code, 'Trạng thái: ' || c.status::text, '/hop-dong/' || c.id from public.contracts c left join public.profiles pr on pr.id = c.created_by where c.opportunity_id = p_id and c.deleted_at is null
      union all select 'approval', coalesce(a.decided_at, a.requested_at), pr.full_name, coalesce(a.decided_by, a.requested_by), 'Phê duyệt ' || (case a.kind when 'discount' then 'chiết khấu' when 'price' then 'giá bán' when 'below_min' then 'giá dưới mức tối thiểu' when 'low_margin' then 'biên lợi nhuận thấp'
          when 'payment_terms' then 'điều khoản thanh toán' when 'budget' then 'ngân sách' when 'contract' then 'hợp đồng' else 'thay đổi điều kiện' end),
        (case a.status when 'pending' then 'Chờ duyệt' when 'approved' then 'Đã duyệt' when 'rejected' then 'Từ chối' else 'Đã hủy' end) || coalesce(' · ' || a.comment, ''), null
        from public.opportunity_approvals a left join public.profiles pr on pr.id = coalesce(a.decided_by, a.requested_by) where a.opportunity_id = p_id
      union all select 'file', f.created_at, pr.full_name, f.uploaded_by, 'Tài liệu: ' || f.name, 'Phiên bản v' || f.version, null from public.crm_files f left join public.profiles pr on pr.id = f.uploaded_by
        where f.entity_type = 'opportunity' and f.entity_id = p_id and f.deleted_at is null and app.has_permission('crm.files')
      union all select 'member', m.created_at, pr.full_name, m.created_by, 'Deal Room: thêm ' || coalesce(u.full_name, '—'), m.role, null from public.opportunity_members m left join public.profiles pr on pr.id = m.created_by left join public.profiles u on u.id = m.user_id where m.opportunity_id = p_id
    ) u where (p_kind is null or u.kind = p_kind or u.kind like p_kind || ':%') and (p_by is null or u.by_id = p_by)
      and (v_like is null or app.unaccent_vi(coalesce(u.title, '') || ' ' || coalesce(u.detail, '')) like v_like) order by u.at desc limit least(greatest(coalesce(p_limit, 100), 1), 400)) z;
  return v_res;
end $$;

create or replace function public.opportunity_history(p_id uuid, p_limit int default 150) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('crm.audit') or not app.can_see_opp(p_id) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', q.created_at, 'action', q.action, 'by', q.actor, 'details', q.details) order by q.created_at desc)
    from (select a.created_at, a.action, pr.full_name actor, a.details from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id
          where a.org_id = app.current_org_id() and ((a.entity_type = 'opportunity' and a.entity_id = p_id) or (a.entity_type = 'quote' and a.details ->> 'opportunity' = p_id::text))
          order by a.created_at desc limit least(coalesce(p_limit, 150), 400)) q), '[]'::jsonb);
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['opportunity_list', 'opportunity_kpis', 'opportunity_detail', 'opportunity_timeline', 'opportunity_history']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
