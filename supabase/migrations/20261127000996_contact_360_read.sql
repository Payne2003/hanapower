-- =====================================================================
-- 0996 · Contact 360 — hàm ĐỌC: phát hiện trùng, số liệu + điểm, danh sách, KPI, chi tiết, dòng thời gian, nhật ký, báo cáo
-- =====================================================================

-- Khóa tên không phụ thuộc dấu / thứ tự từ: "Nguyễn Thu Hà" ≡ "Hà Nguyễn Thu"
create or replace function app.name_key(p_first text, p_last text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(t, ' ' order by t), '') from unnest(string_to_array(app.norm_name(coalesce(p_first, '') || ' ' || coalesce(p_last, '')), ' ')) t where t <> ''
$$;
create or replace function app.contact_name(p_first text, p_last text) returns text
language sql immutable set search_path = '' as $$ select trim(coalesce(p_last, '') || ' ' || coalesce(p_first, '')) $$;  -- họ + tên đệm, rồi tên (theo nhãn biểu mẫu)
create or replace function app.clean_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select case when nullif(trim(coalesce(p, '')), '') is null then ''
              when trim(p) ~ '^\+(?!84)' then '+' || regexp_replace(p, '[^0-9]', '', 'g')
              else app.norm_phone(p) end
$$;

-- ---------------------------------------------------------------------
-- 1. Cặp nghi trùng. Mức: strong (≥75) / likely (≥50) / verify (<50). KHÔNG bao giờ tự động gộp.
-- ---------------------------------------------------------------------
create or replace function app.contact_dup_pairs(p_org uuid) returns table (a uuid, b uuid, level text, reasons text[], score int)
language sql stable security definer set search_path = '' as $$
  with c as (
    select id, account_id, app.name_key(first_name, last_name) nk, lower(coalesce(job_title, '')) jt, emails, phones
    from public.contacts where org_id = p_org and deleted_at is null),
  ek as (select id, lower(e) k from c, unnest(c.emails) e where e <> ''),
  pk as (select id, app.norm_phone(p) k from c, unnest(c.phones) p where app.norm_phone(p) <> ''),
  raw as (
    select least(x.id, y.id) a, greatest(x.id, y.id) b, 'email'::text why, 60 pts from ek x join ek y on x.k = y.k and x.id < y.id
    union all select least(x.id, y.id), greatest(x.id, y.id), 'phone', 50 from pk x join pk y on x.k = y.k and x.id < y.id
    union all select x.id, y.id, 'name', 30 from c x join c y on x.nk = y.nk and x.nk <> '' and x.id < y.id),
  agg as (select r.a, r.b, array_agg(distinct r.why) why, sum(distinct case r.why when 'email' then 60 when 'phone' then 50 else 30 end) pts from raw r group by 1, 2),
  scored as (
    select g.a, g.b, g.why, least(100, g.pts + case when ca.account_id is not null and ca.account_id = cb.account_id then 25 else 0 end + case when ca.jt <> '' and ca.jt = cb.jt then 10 else 0 end) sc,
      ca.account_id is not null and ca.account_id = cb.account_id same_acc, ca.jt <> '' and ca.jt = cb.jt same_title
    from agg g join c ca on ca.id = g.a join c cb on cb.id = g.b)
  select s.a, s.b, case when s.sc >= 75 then 'strong' when s.sc >= 50 then 'likely' else 'verify' end,
    s.why || case when s.same_acc then array['account'] else '{}'::text[] end || case when s.same_title then array['title'] else '{}'::text[] end, s.sc
  from scored s
  where not exists (select 1 from public.contact_dup_decisions d where d.contact_a = s.a and d.contact_b = s.b)
  order by s.sc desc, s.a limit 20000
$$;

-- ---------------------------------------------------------------------
-- 2. Một dòng / liên hệ + số liệu + hai điểm tách riêng (ảnh hưởng / tương tác). Thiếu dữ liệu → null, không bịa điểm.
-- ---------------------------------------------------------------------
create or replace function app.contact_rows(p_archived boolean default false, p_ids uuid[] default null) returns table (
  id uuid, code text, first_name text, last_name text, full_name text, salutation text, nickname text, account_id uuid, account_name text, account_code text, industry_id uuid, industry_name text,
  job_title text, department text, management_level text, phone text, phone2 text, email text, email2 text, preferred_channel text, work_address text, province text,
  owner_id uuid, owner_name text, owner_depts text[], source_id uuid, source_name text, influence text, influence_verified boolean, is_primary boolean, is_decision_maker boolean,
  status public.contact_status, status_changed_at timestamptz, priority text, next_care_date date, consent_status text, do_not_contact boolean, avatar_file_id uuid,
  labels jsonb, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz,
  opp_count int, opp_open int, committee_roles text[], project_count int, ticket_count int, ticket_open int, satisfaction_avg numeric,
  activity_count int, activity_90 int, last_interaction timestamptz, appointment_today boolean, completeness int, uncared boolean, lost boolean,
  dup_level text, dup_count int,
  influence_score int, engagement_score int, influence_scored boolean, engagement_scored boolean, relationship_class text, score_factors jsonb
) language sql stable security definer set search_path = '' as $$
  with ctx as (
    select app.current_org_id() org, app.today() d, auth.uid() me, app.has_permission('crm.view_all') v_all,
      coalesce((select o.timezone from public.organizations o where o.id = app.current_org_id()), 'Asia/Ho_Chi_Minh') tz,
      coalesce(s.weights, '{"frequency":25,"recency":20,"response":15,"satisfaction":10,"project":10,"opportunity":10,"completeness":10}'::jsonb) w,
      coalesce(s.influence_weights, '{"role":60,"influence":40}'::jsonb) iw,
      coalesce(s.thresholds, '{"inf_high":70,"eng_high":60,"eng_low":30}'::jsonb) th, coalesce(s.stale_days, 30) sd, coalesce(s.lost_days, 90) ld
    from (select 1) x left join public.contact_score_settings s on s.org_id = app.current_org_id()),
  base as (
    select c.* from public.contacts c, ctx
    where app.can_crm(false) and c.org_id = ctx.org and ((p_archived and c.deleted_at is not null and app.has_permission('crm.archive')) or (not p_archived and c.deleted_at is null))
      and (ctx.v_all or c.owner_id = ctx.me or (c.account_id is not null and app.can_see_account(c.account_id))) and (p_ids is null or c.id = any (p_ids))),
  oc as (select x.contact_id cid, count(distinct x.opp)::int n, (count(distinct x.opp) filter (where x.stage not in ('won', 'lost')))::int open_n, (count(distinct x.opp) filter (where x.stage = 'won'))::int won_n from (
      select o.contact_id, o.id opp, o.stage from public.opportunities o where o.deleted_at is null and o.contact_id in (select id from base)
      union select m.contact_id, m.opportunity_id, o.stage from public.opportunity_contacts m join public.opportunities o on o.id = m.opportunity_id where o.deleted_at is null and m.contact_id in (select id from base)) x group by 1),
  cm as (select m.contact_id cid, array_agg(distinct m.role) roles, coalesce(max(case when m.verified then case m.role when 'decision_maker' then 100 when 'economic_buyer' then 100 when 'champion' then 90 when 'influencer' then 75
      when 'technical_buyer' then 70 when 'procurement' then 55 when 'legal' then 55 when 'end_user' then 45 when 'gatekeeper' then 40 end end), -1) vrole
    from public.opportunity_contacts m where m.role <> 'unknown' and m.contact_id in (select id from base) group by 1),
  pj as (select p.contact_id cid, count(*)::int n from public.project_contacts p where p.contact_id in (select id from base) group by 1),
  tk as (select t.contact_id cid, count(*)::int n, (count(*) filter (where t.status not in ('resolved', 'closed')))::int open_n, avg(t.satisfaction) sat
    from public.support_tickets t where t.deleted_at is null and t.contact_id in (select id from base) group by 1),
  ac as (select a.contact_id cid, count(*)::int n, (count(*) filter (where a.occurred_at > now() - interval '90 days'))::int n90,
      (count(*) filter (where a.direction = 'outbound'))::int n_out, (count(*) filter (where a.direction = 'outbound' and a.result in ('responded', 'positive', 'neutral', 'negative')))::int n_resp
    from public.account_activities a where a.contact_id in (select id from base) group by 1),
  ia as (select z.cid, max(z.t) t from (
      select x.contact_id cid, x.occurred_at t from public.account_activities x where x.contact_id in (select id from base)
      union all select n.entity_id, n.created_at from public.crm_notes n where n.entity_type = 'contact' and n.deleted_at is null and n.entity_id in (select id from base)
      union all select t.related_id, t.updated_at from public.tasks t where t.related_type = 'contact' and t.status = 'completed' and t.deleted_at is null and t.related_id in (select id from base)) z group by 1),
  ap as (select t.related_id cid from public.tasks t, ctx where t.related_type = 'contact' and t.deleted_at is null and t.status not in ('completed', 'cancelled') and t.task_type in ('meeting', 'appointment', 'call', 'visit')
      and (t.scheduled_at at time zone ctx.tz)::date = ctx.d and t.related_id in (select id from base) group by 1),
  lb as (select l.contact_id cid, jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'color', b.color) order by b.name) labels
    from public.contact_label_links l join public.contact_labels b on b.id = l.label_id where l.contact_id in (select id from base) group by 1),
  dp as (select z.cid, (array_agg(z.level order by case z.level when 'strong' then 1 when 'likely' then 2 else 3 end))[1] level, count(*)::int n from (
      select a cid, level from app.contact_dup_pairs((select org from ctx)) union all select b, level from app.contact_dup_pairs((select org from ctx))) z
    where z.cid in (select id from base) group by 1)
  select c.id, c.code, c.first_name, c.last_name, app.contact_name(c.first_name, c.last_name), c.salutation, c.nickname, c.account_id, a.name, a.code, a.industry_id, ind.name,
    c.job_title, c.department, c.management_level, c.phones[1], c.phones[2], c.emails[1], c.emails[2], c.preferred_channel, c.work_address, coalesce(c.province, a.province),
    c.owner_id, pr.full_name, array(select d.name from public.user_departments_positions u join public.departments d on d.id = u.department_id where u.user_id = c.owner_id order by u.sort_order, d.name),
    c.source_id, src.name, c.influence, c.influence_verified, c.is_primary, c.is_decision_maker or coalesce('decision_maker' = any (cm.roles), false),
    c.status, c.status_changed_at, c.priority, c.next_care_date, c.consent_status, c.do_not_contact, c.avatar_file_id,
    coalesce(lb.labels, '[]'::jsonb), c.created_at, c.updated_at, c.deleted_at,
    coalesce(oc.n, 0), coalesce(oc.open_n, 0), coalesce(cm.roles, '{}'), coalesce(pj.n, 0), coalesce(tk.n, 0), coalesce(tk.open_n, 0), tk.sat,
    coalesce(ac.n, 0), coalesce(ac.n90, 0), ia.t, ap.cid is not null, f.completeness,
    (c.status not in ('invalid', 'moved', 'archived', 'paused', 'lost_contact') and not c.do_not_contact and (ia.t is null or ia.t::date < ctx.d - ctx.sd)),
    (ia.t is not null and ia.t::date < ctx.d - ctx.ld),
    dp.level, coalesce(dp.n, 0),
    case when sc.inf_ok then round(sc.inf)::int end, case when sc.eng_ok then round(sc.eng)::int end, sc.inf_ok, sc.eng_ok,
    case when ia.t is not null and ia.t::date < ctx.d - ctx.ld then 'lost_interaction'
         when sc.eng_ok and sc.inf_ok and sc.inf >= (ctx.th ->> 'inf_high')::numeric and sc.eng >= (ctx.th ->> 'eng_high')::numeric then 'strategic'
         when (sc.inf_ok and sc.inf >= (ctx.th ->> 'inf_high')::numeric) or (sc.eng_ok and sc.eng >= (ctx.th ->> 'eng_high')::numeric) then 'important'
         when (c.status not in ('invalid', 'moved', 'archived', 'paused', 'lost_contact') and not c.do_not_contact and (ia.t is null or ia.t::date < ctx.d - ctx.sd) and (sc.has_ev or sc.inf_ok))
              or (sc.eng_ok and sc.eng < (ctx.th ->> 'eng_low')::numeric) then 'needs_care'
         when coalesce(oc.open_n, 0) > 0 or cm.roles is not null then 'potential'
         when sc.has_ev then 'normal' end,
    jsonb_build_object(
      'engagement', jsonb_build_array(
        jsonb_build_object('key', 'frequency', 'label', 'Tần suất tương tác (90 ngày)', 'score', round(sc.f_freq), 'weight', sc.w_freq, 'evaluable', true, 'value', coalesce(ac.n90, 0), 'target', 6),
        jsonb_build_object('key', 'recency', 'label', 'Thời gian từ lần tương tác cuối', 'score', sc.f_rec, 'weight', sc.w_rec, 'evaluable', true, 'value', case when ia.t is null then null else ctx.d - ia.t::date end, 'target', 30),
        jsonb_build_object('key', 'response', 'label', 'Lịch sử phản hồi (cuộc chủ động có phản hồi)', 'score', round(sc.f_resp), 'weight', sc.w_resp, 'evaluable', sc.f_resp is not null, 'value', ac.n_resp, 'target', ac.n_out),
        jsonb_build_object('key', 'satisfaction', 'label', 'Mức độ hài lòng (đánh giá yêu cầu hỗ trợ)', 'score', round(sc.f_sat), 'weight', sc.w_sat, 'evaluable', sc.f_sat is not null, 'value', round(tk.sat, 1), 'target', 5),
        jsonb_build_object('key', 'project', 'label', 'Tham gia dự án', 'score', sc.f_proj, 'weight', sc.w_proj, 'evaluable', sc.f_proj is not null, 'value', coalesce(pj.n, 0), 'target', 2),
        jsonb_build_object('key', 'opportunity', 'label', 'Cơ hội kinh doanh liên quan', 'score', sc.f_opp, 'weight', sc.w_opp, 'evaluable', sc.f_opp is not null, 'value', coalesce(oc.open_n, 0), 'target', 1),
        jsonb_build_object('key', 'completeness', 'label', 'Mức độ hoàn thiện hồ sơ', 'score', f.completeness, 'weight', sc.w_comp, 'evaluable', true, 'value', f.completeness, 'target', 100)),
      'influence', jsonb_build_array(
        jsonb_build_object('key', 'role', 'label', 'Vai trò đã xác minh trong cơ hội', 'score', sc.f_role, 'weight', sc.w_role, 'evaluable', sc.f_role is not null, 'value', cm.roles, 'target', null),
        jsonb_build_object('key', 'influence', 'label', 'Mức độ ảnh hưởng đã xác minh', 'score', sc.f_inf, 'weight', sc.w_inf, 'evaluable', sc.f_inf is not null, 'value', c.influence, 'target', null)))
  from base c cross join ctx
  left join public.accounts a on a.id = c.account_id left join public.industries ind on ind.id = a.industry_id
  left join public.profiles pr on pr.id = c.owner_id left join public.lead_sources src on src.id = c.source_id
  left join oc on oc.cid = c.id left join cm on cm.cid = c.id left join pj on pj.cid = c.id left join tk on tk.cid = c.id left join ac on ac.cid = c.id
  left join ia on ia.cid = c.id left join ap on ap.cid = c.id left join lb on lb.cid = c.id left join dp on dp.cid = c.id
  cross join lateral (select round(100.0 * (1 + (c.account_id is not null)::int + (nullif(trim(coalesce(c.job_title, '')), '') is not null)::int + (nullif(trim(coalesce(c.department, '')), '') is not null)::int
      + (cardinality(c.phones) > 0)::int + (cardinality(c.emails) > 0)::int + (c.owner_id is not null)::int + (c.source_id is not null)::int + (c.preferred_channel is not null)::int
      + (nullif(trim(coalesce(c.work_address, '')), '') is not null)::int) / 10)::int completeness) f
  cross join lateral (select (coalesce(ac.n, 0) + coalesce(oc.n, 0) + coalesce(tk.n, 0) + coalesce(pj.n, 0) > 0) has_ev,
      least(100, coalesce(ac.n90, 0) / 6.0 * 100) f_freq,
      (case when ia.t is null then 0 when ctx.d - ia.t::date <= 7 then 100 when ctx.d - ia.t::date <= 30 then 75 when ctx.d - ia.t::date <= 60 then 50 when ctx.d - ia.t::date <= 90 then 25 else 0 end) f_rec,
      case when coalesce(ac.n_out, 0) > 0 then ac.n_resp::numeric / ac.n_out * 100 end f_resp,
      case when tk.sat is not null then tk.sat * 20 end f_sat,
      case when coalesce(pj.n, 0) > 0 then least(100, pj.n * 50) end f_proj,
      case when coalesce(oc.n, 0) > 0 then least(100, coalesce(oc.open_n, 0) * 60 + coalesce(oc.won_n, 0) * 40) end f_opp,
      case when coalesce(cm.vrole, -1) >= 0 then cm.vrole end f_role,
      case when c.influence_verified then case c.influence when 'high' then 100 when 'medium' then 60 when 'low' then 30 end end f_inf,
      coalesce((ctx.w ->> 'frequency')::numeric, 0) w_freq, coalesce((ctx.w ->> 'recency')::numeric, 0) w_rec, coalesce((ctx.w ->> 'response')::numeric, 0) w_resp,
      coalesce((ctx.w ->> 'satisfaction')::numeric, 0) w_sat, coalesce((ctx.w ->> 'project')::numeric, 0) w_proj, coalesce((ctx.w ->> 'opportunity')::numeric, 0) w_opp,
      coalesce((ctx.w ->> 'completeness')::numeric, 0) w_comp, coalesce((ctx.iw ->> 'role')::numeric, 0) w_role, coalesce((ctx.iw ->> 'influence')::numeric, 0) w_inf) g
  cross join lateral (select g.*, (g.w_freq + g.w_rec + g.w_comp + case when g.f_resp is not null then g.w_resp else 0 end + case when g.f_sat is not null then g.w_sat else 0 end
        + case when g.f_proj is not null then g.w_proj else 0 end + case when g.f_opp is not null then g.w_opp else 0 end) we,
      (g.w_freq + g.w_rec + g.w_comp + g.w_resp + g.w_sat + g.w_proj + g.w_opp) wa,
      (case when g.f_role is not null then g.w_role else 0 end + case when g.f_inf is not null then g.w_inf else 0 end) wi) h
  cross join lateral (select h.has_ev, h.f_freq, h.f_rec, h.f_resp, h.f_sat, h.f_proj, h.f_opp, h.f_role, h.f_inf, h.w_freq, h.w_rec, h.w_resp, h.w_sat, h.w_proj, h.w_opp, h.w_comp, h.w_role, h.w_inf,
      (h.has_ev and h.we > 0 and h.wa > 0 and h.we >= h.wa * 0.5) eng_ok,
      case when h.we > 0 then (h.f_freq * h.w_freq + h.f_rec * h.w_rec + f.completeness * h.w_comp + coalesce(h.f_resp * h.w_resp, 0) + coalesce(h.f_sat * h.w_sat, 0)
        + coalesce(h.f_proj * h.w_proj, 0) + coalesce(h.f_opp * h.w_opp, 0)) / h.we end eng,
      (h.wi > 0) inf_ok, case when h.wi > 0 then (coalesce(h.f_role * h.w_role, 0) + coalesce(h.f_inf * h.w_inf, 0)) / h.wi end inf) sc
$$;

-- ---------------------------------------------------------------------
-- 3. Danh sách (lọc / tìm không dấu / sắp xếp / phân trang phía máy chủ) + số đếm + tổng
-- ---------------------------------------------------------------------
create or replace function public.contact_list(p_q text default null, p_view text default null, p_f jsonb default '{}'::jsonb, p_mode text default 'and',
  p_archived boolean default false, p_ids uuid[] default null, p_sort text default 'name', p_dir text default 'asc', p_limit int default 20, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_q text := nullif(trim(coalesce(p_q, '')), ''); v_like text; v_view text; v_adv text[] := '{}'; v_f jsonb := coalesce(p_f, '{}'::jsonb);
  v_order text; v_res jsonb; v_lim int := least(greatest(coalesce(p_limit, 20), 1), 5000); v_off int := greatest(coalesce(p_offset, 0), 0); v_arr text[]; v_tmp text; v_pq text;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem liên hệ' using errcode = '42501'; end if;
  if p_archived and not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền xem liên hệ đã lưu trữ' using errcode = '42501'; end if;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(app.unaccent_vi(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_pq := case when v_q is not null and length(regexp_replace(v_q, '[^0-9]', '', 'g')) >= 4 and v_q ~ '^[0-9 +().-]+$' then '%' || app.norm_phone(v_q) || '%' end;
  v_order := (case p_sort when 'code' then 'f.code' when 'company' then 'f.account_name' when 'title' then 'f.job_title' when 'department' then 'f.department' when 'owner' then 'f.owner_name'
    when 'status' then 'f.status::text' when 'priority' then $o$(case f.priority when 'high' then 3 when 'normal' then 2 else 1 end)$o$ when 'influence' then 'f.influence_score'
    when 'engagement' then 'f.engagement_score' when 'interaction' then 'f.last_interaction' when 'care' then 'f.next_care_date' when 'opps' then 'f.opp_count'
    when 'created' then 'f.created_at' when 'updated' then 'f.updated_at' when 'completeness' then 'f.completeness' else 'f.last_name' end)
    || case when lower(coalesce(p_dir, 'asc')) = 'desc' then ' desc nulls last' else ' asc nulls last' end
    || ', f.last_name' || case when lower(coalesce(p_dir, 'asc')) = 'desc' then ' desc' else ' asc' end || ', f.first_name' || case when lower(coalesce(p_dir, 'asc')) = 'desc' then ' desc' else ' asc' end || ', f.id';
  v_view := case coalesce(p_view, '')
    when 'active' then $c$f.status in ('verified', 'approaching', 'interacting', 'caring', 'active')$c$
    when 'new_month' then format($c$f.created_at::date >= %L::date$c$, date_trunc('month', v_today)::date)
    when 'vip' then $c$f.relationship_class = 'strategic'$c$
    when 'decision' then 'f.is_decision_maker'
    when 'primary' then 'f.is_primary'
    when 'potential' then $c$f.relationship_class = 'potential'$c$
    when 'needs_care' then $c$f.relationship_class = 'needs_care'$c$
    when 'uncared' then 'f.uncared'
    when 'appointment' then 'f.appointment_today'
    when 'invalid' then $c$f.status in ('moved', 'invalid')$c$
    when 'duplicate' then 'f.dup_level is not null'
    when 'lost' then 'f.lost'
    when 'mine' then format('f.owner_id = %L::uuid', auth.uid())
    else 'true' end;
  if jsonb_typeof(v_f -> 'statuses') = 'array' and jsonb_array_length(v_f -> 'statuses') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'statuses') x where x in ('new', 'verified', 'approaching', 'interacting', 'caring', 'active', 'paused', 'lost_contact', 'moved', 'invalid', 'archived'));
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.status::text = any (%L::text[])', v_arr); end if;
  end if;
  if nullif(v_f ->> 'account', '') is not null then v_adv := v_adv || format('f.account_id = %L::uuid', v_f ->> 'account'); end if;
  if nullif(v_f ->> 'industry', '') is not null then v_adv := v_adv || format('f.industry_id = %L::uuid', v_f ->> 'industry'); end if;
  if nullif(v_f ->> 'department', '') is not null then v_adv := v_adv || format('app.unaccent_vi(coalesce(f.department, %L)) like %L', '', '%' || app.unaccent_vi(v_f ->> 'department') || '%'); end if;
  if nullif(v_f ->> 'title', '') is not null then v_adv := v_adv || format('app.unaccent_vi(coalesce(f.job_title, %L)) like %L', '', '%' || app.unaccent_vi(v_f ->> 'title') || '%'); end if;
  if nullif(v_f ->> 'level', '') is not null then v_adv := v_adv || format('f.management_level = %L', v_f ->> 'level'); end if;
  if nullif(v_f ->> 'owner', '') = 'none' then v_adv := array_append(v_adv, 'f.owner_id is null'::text);
  elsif nullif(v_f ->> 'owner', '') is not null then v_adv := v_adv || format('f.owner_id = %L::uuid', v_f ->> 'owner'); end if;
  if nullif(v_f ->> 'team', '') is not null then v_adv := v_adv || format('exists (select 1 from public.user_departments_positions u where u.user_id = f.owner_id and u.department_id = %L::uuid)', v_f ->> 'team'); end if;
  if nullif(v_f ->> 'source', '') is not null then v_adv := v_adv || format('f.source_id = %L::uuid', v_f ->> 'source'); end if;
  if nullif(v_f ->> 'role', '') is not null then v_adv := v_adv || format('%L = any (f.committee_roles)', v_f ->> 'role'); end if;
  if nullif(v_f ->> 'influence', '') is not null then v_adv := v_adv || format('f.influence = %L', v_f ->> 'influence'); end if;
  if nullif(v_f ->> 'priority', '') is not null then v_adv := v_adv || format('f.priority = %L', v_f ->> 'priority'); end if;
  if nullif(v_f ->> 'class', '') is not null then v_adv := v_adv || format('f.relationship_class = %L', v_f ->> 'class'); end if;
  if nullif(v_f ->> 'label', '') is not null then v_adv := v_adv || format('f.labels @> jsonb_build_array(jsonb_build_object(%L, %L))', 'id', v_f ->> 'label'); end if;
  if nullif(v_f ->> 'province', '') is not null then v_adv := v_adv || format('app.unaccent_vi(coalesce(f.province, %L)) like %L', '', '%' || app.unaccent_vi(v_f ->> 'province') || '%'); end if;
  if nullif(v_f ->> 'eng_min', '') is not null then v_adv := v_adv || format('f.engagement_score >= %L::int', v_f ->> 'eng_min'); end if;
  if nullif(v_f ->> 'eng_max', '') is not null then v_adv := v_adv || format('f.engagement_score <= %L::int', v_f ->> 'eng_max'); end if;
  if nullif(v_f ->> 'inf_min', '') is not null then v_adv := v_adv || format('f.influence_score >= %L::int', v_f ->> 'inf_min'); end if;
  if nullif(v_f ->> 'inf_max', '') is not null then v_adv := v_adv || format('f.influence_score <= %L::int', v_f ->> 'inf_max'); end if;
  if nullif(v_f ->> 'created_from', '') is not null then v_adv := v_adv || format('f.created_at::date >= %L::date', v_f ->> 'created_from'); end if;
  if nullif(v_f ->> 'created_to', '') is not null then v_adv := v_adv || format('f.created_at::date <= %L::date', v_f ->> 'created_to'); end if;
  if nullif(v_f ->> 'interact_from', '') is not null then v_adv := v_adv || format('f.last_interaction::date >= %L::date', v_f ->> 'interact_from'); end if;
  if nullif(v_f ->> 'interact_to', '') is not null then v_adv := v_adv || format('f.last_interaction::date <= %L::date', v_f ->> 'interact_to'); end if;
  if coalesce(v_f ->> 'uncared', '') = 'true' then v_adv := array_append(v_adv, 'f.uncared'::text); end if;
  if coalesce(v_f ->> 'appointment', '') = 'true' then v_adv := array_append(v_adv, 'f.appointment_today'::text); end if;
  if coalesce(v_f ->> 'duplicate', '') = 'true' then v_adv := array_append(v_adv, 'f.dup_level is not null'::text); end if;
  if coalesce(v_f ->> 'has_opp', '') = 'true' then v_adv := array_append(v_adv, 'f.opp_count > 0'::text); end if;
  v_tmp := case when coalesce(array_length(v_adv, 1), 0) = 0 then 'true' else '(' || array_to_string(v_adv, case when lower(coalesce(p_mode, 'and')) = 'or' then ' or ' else ' and ' end) || ')' end;

  execute format($f$
    with r as materialized (select * from app.contact_rows($1, null)),
    f as (
      select f.* from r as f
      where (%s) and %s and ($3::uuid[] is null or f.id = any ($3))
        and ($2::text is null or app.unaccent_vi(f.full_name || ' ' || f.first_name || ' ' || f.last_name || ' ' || f.code || ' ' || coalesce(f.account_name, '') || ' ' || coalesce(f.job_title, '') || ' ' || coalesce(f.owner_name, '')) like $2
             or exists (select 1 from public.contacts s where s.id = f.id and (app.unaccent_vi(array_to_string(s.emails, ' ')) like $2 or ($6::text is not null and exists (select 1 from unnest(s.phones) ph where app.norm_phone(ph) like $6)))))
    )
    select jsonb_build_object(
      'total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(t) - 'score_factors') from (select f.* from f order by %s limit $4 offset $5) t), '[]'::jsonb),
      'counts', (select jsonb_build_object('all', count(*), 'active', count(*) filter (where f.status in ('verified', 'approaching', 'interacting', 'caring', 'active')),
          'new_month', count(*) filter (where f.created_at::date >= %L::date), 'vip', count(*) filter (where f.relationship_class = 'strategic'), 'decision', count(*) filter (where f.is_decision_maker),
          'primary', count(*) filter (where f.is_primary), 'potential', count(*) filter (where f.relationship_class = 'potential'), 'needs_care', count(*) filter (where f.relationship_class = 'needs_care'),
          'uncared', count(*) filter (where f.uncared), 'appointment', count(*) filter (where f.appointment_today), 'invalid', count(*) filter (where f.status in ('moved', 'invalid')),
          'duplicate', count(*) filter (where f.dup_level is not null), 'lost', count(*) filter (where f.lost), 'mine', count(*) filter (where f.owner_id = %L::uuid)) from r as f)
    )$f$, v_view, v_tmp, v_order, date_trunc('month', v_today)::date, auth.uid())
    into v_res using p_archived, v_like, p_ids, v_lim, v_off, v_pq;
  return v_res;
end $$;

-- KPI: mỗi chỉ số bấm để lọc (khóa `key`). Tỷ lệ chỉ có khi có đủ mẫu.
create or replace function public.contact_kpis() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_m date := date_trunc('month', app.today())::date; v_pm date := (date_trunc('month', app.today()) - interval '1 month')::date; v_res jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem liên hệ' using errcode = '42501'; end if;
  with r as materialized (select * from app.contact_rows(false, null)),
  tsk as (select count(*) filter (where t.scheduled_at <= now()) due, count(*) filter (where t.scheduled_at <= now() and t.status = 'completed' and t.updated_at <= t.scheduled_at + interval '1 day') ontime
    from public.tasks t where t.related_type = 'contact' and t.deleted_at is null and t.status <> 'cancelled' and t.scheduled_at is not null and t.related_id in (select id from r))
  select jsonb_build_object('total', count(*), 'active', count(*) filter (where r.status in ('verified', 'approaching', 'interacting', 'caring', 'active')),
    'new_month', count(*) filter (where r.created_at::date >= v_m), 'new_prev_month', count(*) filter (where r.created_at::date >= v_pm and r.created_at::date < v_m),
    'growth_pct', case when count(*) filter (where r.created_at::date >= v_pm and r.created_at::date < v_m) > 0
      then round((count(*) filter (where r.created_at::date >= v_m) - count(*) filter (where r.created_at::date >= v_pm and r.created_at::date < v_m))::numeric / (count(*) filter (where r.created_at::date >= v_pm and r.created_at::date < v_m)) * 100, 1) end,
    'vip', count(*) filter (where r.relationship_class = 'strategic'), 'decision', count(*) filter (where r.is_decision_maker), 'primary', count(*) filter (where r.is_primary),
    'potential', count(*) filter (where r.relationship_class = 'potential'), 'needs_care', count(*) filter (where r.relationship_class = 'needs_care'),
    'uncared', count(*) filter (where r.uncared), 'appointment', count(*) filter (where r.appointment_today), 'invalid', count(*) filter (where r.status in ('moved', 'invalid')),
    'duplicate', count(*) filter (where r.dup_level is not null), 'lost', count(*) filter (where r.lost),
    'completeness_avg', case when count(*) > 0 then round(avg(r.completeness), 1) end,
    'care_ontime_pct', (select case when due > 0 then round(ontime::numeric / due * 100, 1) end from tsk), 'care_due', (select due from tsk))
  into v_res from r;
  return v_res;
end $$;

-- Chi tiết một liên hệ. Ngày sinh chỉ trả cho người có contacts.view_pii.
create or replace function public.contact_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_row jsonb; v_pii boolean := app.has_permission('contacts.view_pii'); v_raw jsonb;
begin
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem liên hệ' using errcode = '42501'; end if;
  select to_jsonb(x) into v_row from app.contact_rows(false, array[p_id]) x;
  if v_row is null and app.has_permission('crm.archive') then select to_jsonb(x) into v_row from app.contact_rows(true, array[p_id]) x; end if;
  if v_row is null then return null; end if;
  select to_jsonb(c) - 'org_id' - 'created_by' into v_raw from public.contacts c where c.id = p_id;
  if not v_pii then v_raw := v_raw - 'date_of_birth'; end if;
  return v_row || jsonb_build_object('raw', v_raw, 'pii_ok', v_pii,
    'score_settings', (select jsonb_build_object('weights', coalesce(s.weights, '{"frequency":25,"recency":20,"response":15,"satisfaction":10,"project":10,"opportunity":10,"completeness":10}'::jsonb),
        'influence_weights', coalesce(s.influence_weights, '{"role":60,"influence":40}'::jsonb), 'thresholds', coalesce(s.thresholds, '{"inf_high":70,"eng_high":60,"eng_low":30}'::jsonb),
        'stale_days', coalesce(s.stale_days, 30), 'lost_days', coalesce(s.lost_days, 90), 'computed_at', now()) from (select 1) q left join public.contact_score_settings s on s.org_id = app.current_org_id()));
end $$;

-- Dòng thời gian thống nhất (lọc theo loại + tìm nội dung; theo quyền xem)
create or replace function public.contact_timeline(p_id uuid, p_kind text default null, p_q text default null, p_limit int default 80) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_res jsonb; v_money boolean := app.has_permission('finance.view'); v_audit boolean := app.has_permission('crm.audit'); v_like text := case when nullif(trim(coalesce(p_q, '')), '') is null then null else '%' || app.unaccent_vi(trim(p_q)) || '%' end;
begin
  if not app.can_see_contact(p_id) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', z.kind, 'at', z.at, 'by', z.by, 'title', z.title, 'detail', z.detail, 'result', z.result, 'follow_up', z.follow_up, 'href', z.href, 'related', z.related) order by z.at desc), '[]'::jsonb) into v_res
  from (select * from (
      select 'activity:' || a.kind kind, a.occurred_at at, pr.full_name by,
        (case a.kind when 'call' then 'Cuộc gọi' when 'email' then 'Email' when 'meeting' then 'Cuộc họp' when 'care' then 'Chăm sóc' when 'complaint' then 'Khiếu nại' when 'message' then 'Tin nhắn ghi nhận'
          when 'appointment' then 'Lịch hẹn' when 'feedback' then 'Phản hồi khách hàng' else 'Ghi nhận khác' end)
          || coalesce(case a.direction when 'inbound' then ' (đến)' when 'outbound' then ' (đi)' end, '') title, a.summary detail,
        (case a.result when 'responded' then 'Đã phản hồi' when 'no_answer' then 'Không nghe máy / không phản hồi' when 'positive' then 'Tích cực' when 'neutral' then 'Trung lập' when 'negative' then 'Tiêu cực' when 'follow_up' then 'Cần theo dõi' end) result,
        a.follow_up_date follow_up, null::text href, coalesce(o.name, '') related
      from public.account_activities a left join public.profiles pr on pr.id = a.created_by left join public.opportunities o on o.id = a.opportunity_id where a.contact_id = p_id
      union all select 'note', n.created_at, pr.full_name, 'Ghi chú', n.body, null, null, null, '' from public.crm_notes n left join public.profiles pr on pr.id = n.created_by where n.entity_type = 'contact' and n.entity_id = p_id and n.deleted_at is null
      union all select 'task', t.created_at, pr.full_name, 'Công việc: ' || t.title, (case t.status when 'completed' then 'Đã hoàn thành' when 'cancelled' then 'Đã hủy' when 'in_progress' then 'Đang thực hiện' else 'Chưa bắt đầu' end), null, t.scheduled_at::date, null, ''
        from public.tasks t left join public.profiles pr on pr.id = t.created_by where t.related_type = 'contact' and t.related_id = p_id and t.deleted_at is null
      union all select 'opportunity', o.created_at, pr.full_name, 'Cơ hội: ' || o.name, 'Giai đoạn ' || o.stage::text || case when v_money then ' · ' || to_char(o.expected_revenue, 'FM999G999G999G990') || ' đ' else '' end, null, o.expected_close_date, '/co-hoi/' || o.id, o.name
        from public.opportunities o left join public.profiles pr on pr.id = o.created_by where o.contact_id = p_id and o.deleted_at is null
      union all select 'committee', h.changed_at, pr.full_name, 'Buying Committee: ' || (case h.action when 'added' then 'thêm vai trò ' when 'updated' then 'cập nhật vai trò ' else 'bỏ vai trò ' end) || h.role, o.name, null, null, '/co-hoi/' || h.opportunity_id, o.name
        from public.opportunity_contact_history h left join public.profiles pr on pr.id = h.changed_by left join public.opportunities o on o.id = h.opportunity_id where h.contact_id = p_id
      union all select 'quote', q.created_at, pr.full_name, 'Báo giá ' || q.code, 'Vai trò: ' || d.role, null, null, '/bao-gia/' || q.id, q.code
        from public.document_contacts d join public.quotes q on q.id = d.doc_id and d.doc_type = 'quote' left join public.profiles pr on pr.id = d.created_by where d.contact_id = p_id and q.deleted_at is null
      union all select 'contract', c.created_at, pr.full_name, 'Hợp đồng ' || c.code, 'Vai trò: ' || d.role, null, null, '/hop-dong/' || c.id, c.code
        from public.document_contacts d join public.contracts c on c.id = d.doc_id and d.doc_type = 'contract' left join public.profiles pr on pr.id = d.created_by where d.contact_id = p_id and c.deleted_at is null
      union all select 'ticket', t.created_at, pr.full_name, (case t.kind when 'complaint' then 'Khiếu nại ' when 'feedback' then 'Phản hồi ' else 'Yêu cầu hỗ trợ ' end) || t.code, t.subject, case when t.satisfaction is not null then 'Hài lòng ' || t.satisfaction || '/5' end, t.next_care_date, null, t.code
        from public.support_tickets t left join public.profiles pr on pr.id = t.created_by where t.contact_id = p_id and t.deleted_at is null
      union all select 'status', h.changed_at, pr.full_name, 'Đổi trạng thái', coalesce(h.from_status::text, '—') || ' → ' || h.to_status::text || coalesce(' · ' || h.note, ''), null, null, null, ''
        from public.contact_status_history h left join public.profiles pr on pr.id = h.changed_by where h.contact_id = p_id and h.from_status is not null
      union all select 'change', au.created_at, pr.full_name, (case au.action when 'contact.owner_change' then 'Đổi người phụ trách' when 'contact.company_change' then 'Đổi công ty' when 'contact.title_change' then 'Đổi chức danh' else 'Cập nhật thông tin' end),
        (select string_agg(k, ', ') from jsonb_object_keys(au.details -> 'changes') k), null, null, null, ''
        from public.audit_logs au left join public.profiles pr on pr.id = au.actor_id
        where v_audit and au.org_id = app.current_org_id() and au.entity_type = 'contact' and au.entity_id = p_id and au.action in ('contact.owner_change', 'contact.company_change', 'contact.title_change', 'contact.update')
    ) u where (p_kind is null or u.kind = p_kind or u.kind like p_kind || ':%') and (v_like is null or app.unaccent_vi(coalesce(u.title, '') || ' ' || coalesce(u.detail, '') || ' ' || coalesce(u.related, '')) like v_like)
    order by u.at desc limit least(greatest(coalesce(p_limit, 80), 1), 300)) z;
  return v_res;
end $$;

create or replace function public.contact_history(p_id uuid, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('crm.audit') or not exists (select 1 from public.contacts where id = p_id and org_id = app.current_org_id()) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', q.created_at, 'action', q.action, 'by', q.actor, 'details', q.details) order by q.created_at desc)
    from (select a.created_at, a.action, pr.full_name actor, a.details from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id
          where a.org_id = app.current_org_id() and ((a.entity_type = 'contact' and a.entity_id = p_id) or (a.entity_type = 'contact_merge' and a.details ->> 'kept' = p_id::text))
          order by a.created_at desc limit least(coalesce(p_limit, 100), 300)) q), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- 4. Báo cáo liên hệ (dữ liệu thật; mỗi dòng có khóa để bấm sang danh sách nguồn)
-- ---------------------------------------------------------------------
create or replace function public.contact_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_from date := coalesce(p_from, (date_trunc('month', app.today()) - interval '11 months')::date); v_to date := coalesce(p_to, app.today()); v_res jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem liên hệ' using errcode = '42501'; end if;
  if v_from > v_to then raise exception 'Khoảng thời gian không hợp lệ' using errcode = '22023'; end if;
  with r as materialized (select * from app.contact_rows(false, null)),
  act as (select a.contact_id cid, count(*)::int n, (count(*) filter (where a.direction = 'outbound'))::int n_out,
      (count(*) filter (where a.direction = 'outbound' and a.result in ('responded', 'positive', 'neutral', 'negative')))::int n_resp
    from public.account_activities a where a.occurred_at::date between v_from and v_to and a.contact_id in (select id from r) group by 1),
  roles as (select m.role, count(distinct m.opportunity_id)::int opps, count(distinct m.contact_id)::int contacts from public.opportunity_contacts m
    join public.opportunities o on o.id = m.opportunity_id and o.deleted_at is null where m.contact_id in (select id from r) group by 1),
  cover as (select o.id, count(distinct m.role) filter (where m.role in ('decision_maker', 'economic_buyer', 'champion', 'technical_buyer')) key_roles
    from public.opportunities o left join public.opportunity_contacts m on m.opportunity_id = o.id where o.deleted_at is null and o.stage not in ('won', 'lost')
      and o.account_id in (select r2.account_id from r r2 where r2.account_id is not null) group by 1)
  select jsonb_build_object('from', v_from, 'to', v_to,
    'growth', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m.mon, 'YYYY-MM'), 'new', coalesce(c.n, 0)) order by m.mon), '[]'::jsonb)
               from generate_series(date_trunc('month', v_from::timestamp), date_trunc('month', v_to::timestamp), interval '1 month') m(mon)
               left join (select date_trunc('month', created_at) mon, count(*)::int n from r group by 1) c on c.mon = m.mon),
    'by_company', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (select coalesce(account_id::text, '') key, coalesce(account_name, 'Chưa gắn công ty') label, count(*)::int count from r group by 1, 2 order by 3 desc limit 15) q),
    'by_industry', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (select coalesce(industry_id::text, '') key, coalesce(industry_name, 'Chưa phân loại') label, count(*)::int count from r group by 1, 2) q),
    'by_title', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (select lower(coalesce(job_title, '')) key, coalesce(initcap(nullif(lower(job_title), '')), 'Chưa có chức danh') label, count(*)::int count from r group by 1, 2 order by 3 desc limit 15) q),
    'by_owner', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (
        select coalesce(r.owner_id::text, 'none') key, coalesce(r.owner_name, 'Chưa giao') label, count(*)::int count, (count(*) filter (where r.uncared))::int uncared,
          coalesce(sum(act.n), 0)::int activities, coalesce(sum(act.n_out), 0)::int outbound, coalesce(sum(act.n_resp), 0)::int responded,
          case when coalesce(sum(act.n_out), 0) > 0 then round(sum(act.n_resp)::numeric / sum(act.n_out) * 100, 1) end response_pct
        from r left join act on act.cid = r.id group by r.owner_id, 2) q),
    'by_source', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (select coalesce(source_id::text, '') key, coalesce(source_name, 'Chưa rõ nguồn') label, count(*)::int count from r group by 1, 2) q),
    'by_status', (select coalesce(jsonb_agg(to_jsonb(q) order by q.count desc), '[]'::jsonb) from (select status::text key, status::text label, count(*)::int count from r group by 1) q),
    'completeness', jsonb_build_object('avg', (select round(avg(completeness), 1) from r), 'under_60', (select count(*) from r where completeness < 60)::int,
        'buckets', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'count', n) order by b), '[]'::jsonb) from (select (completeness / 20) * 20 b, count(*)::int n from r group by 1) q)),
    'interaction', jsonb_build_object('contacts_with', (select count(*) from act)::int, 'activities', (select coalesce(sum(n), 0) from act)::int,
        'response_pct', (select case when sum(n_out) > 0 then round(sum(n_resp)::numeric / sum(n_out) * 100, 1) end from act), 'outbound', (select coalesce(sum(n_out), 0) from act)::int),
    'uncared', (select count(*) from r where uncared)::int, 'lost_risk', (select count(*) from r where lost)::int,
    'committee_roles', (select coalesce(jsonb_agg(to_jsonb(roles) order by roles.opps desc), '[]'::jsonb) from roles),
    'committee_coverage', jsonb_build_object('open_opps', (select count(*) from cover)::int, 'covered', (select count(*) from cover where key_roles >= 2)::int,
        'with_decision_maker', (select count(*) from cover c2 where exists (select 1 from public.opportunity_contacts m where m.opportunity_id = c2.id and m.role = 'decision_maker'))::int),
    'quality', jsonb_build_object('total', (select count(*) from r)::int, 'dup', (select count(*) from r where dup_level is not null)::int,
        'dup_pct', (select case when count(*) > 0 then round(count(*) filter (where dup_level is not null)::numeric / count(*) * 100, 1) end from r),
        'no_email', (select count(*) from r where email is null)::int, 'no_phone', (select count(*) from r where phone is null)::int, 'no_company', (select count(*) from r where account_id is null)::int,
        'no_owner', (select count(*) from r where owner_id is null)::int),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('key', coalesce(relationship_class, 'unknown'), 'count', n)), '[]'::jsonb) from (select relationship_class, count(*)::int n from r group by 1) q)
  ) into v_res;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 5. Danh sách cặp nghi trùng (có tóm tắt hai hồ sơ) — chỉ người có quyền gộp
-- ---------------------------------------------------------------------
create or replace function public.contact_dup_list(p_level text default null, p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_res jsonb;
begin
  if v_org is null or not app.has_permission('contacts.merge') then raise exception 'Bạn không có quyền xử lý liên hệ trùng' using errcode = '42501'; end if;
  with p as (select * from app.contact_dup_pairs(v_org) x where p_level is null or x.level = p_level),
  rr as (select * from app.contact_rows(false, null) where id in (select a from p union select b from p))
  select jsonb_build_object('total', (select count(*) from p),
    'counts', (select jsonb_object_agg(level, n) from (select level, count(*)::int n from app.contact_dup_pairs(v_org) group by 1) q),
    'pairs', coalesce((select jsonb_agg(jsonb_build_object('a', to_jsonb(ra) - 'score_factors' - 'labels', 'b', to_jsonb(rb) - 'score_factors' - 'labels', 'level', x.level, 'reasons', x.reasons, 'score', x.score) order by x.score desc, x.a)
      from (select * from p order by score desc, a limit least(coalesce(p_limit, 50), 200) offset greatest(coalesce(p_offset, 0), 0)) x join rr ra on ra.id = x.a join rr rb on rb.id = x.b), '[]'::jsonb))
  into v_res;
  return v_res;
end $$;

-- Nghi trùng khi đang nhập (cảnh báo, không chặn)
create or replace function public.contact_duplicates(p_id uuid default null, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_em text[] := array(select lower(trim(x)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'emails') = 'array' then p -> 'emails' else '[]'::jsonb end) x where trim(x) <> '');
  v_ph text[] := array(select app.norm_phone(x) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'phones') = 'array' then p -> 'phones' else '[]'::jsonb end) x where app.norm_phone(x) <> '');
  v_nk text := app.name_key(p ->> 'first_name', p ->> 'last_name');
begin
  if v_org is null or not app.can_crm(true) then raise exception 'Bạn không có quyền thao tác liên hệ' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', app.contact_name(c.first_name, c.last_name), 'account', a.name, 'why', w.why))
    from public.contacts c left join public.accounts a on a.id = c.account_id
    cross join lateral (select array_remove(array[
      case when c.emails && v_em and cardinality(v_em) > 0 then 'Trùng email' end,
      case when exists (select 1 from unnest(c.phones) q where app.norm_phone(q) = any (v_ph)) and cardinality(v_ph) > 0 then 'Trùng số điện thoại' end,
      case when v_nk <> '' and app.name_key(c.first_name, c.last_name) = v_nk then 'Trùng họ tên' end], null) why) w
    where c.org_id = v_org and c.deleted_at is null and c.id is distinct from p_id and cardinality(w.why) > 0 and (app.has_permission('crm.view_all') or c.owner_id = auth.uid() or (c.account_id is not null and app.can_see_account(c.account_id)))), '[]'::jsonb);
end $$;

-- Quyền thực thi
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['contact_list', 'contact_kpis', 'contact_detail', 'contact_timeline', 'contact_history', 'contact_report', 'contact_dup_list', 'contact_duplicates']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
revoke all on function app.contact_dup_pairs(uuid), app.contact_rows(boolean, uuid[]), app.name_key(text, text), app.contact_name(text, text), app.clean_phone(text) from public, anon, authenticated;
