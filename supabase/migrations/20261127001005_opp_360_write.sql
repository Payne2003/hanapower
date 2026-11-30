-- =====================================================================
-- 1005 · Cơ hội 360 (ghi): lưu cơ hội, đổi giai đoạn có điều kiện, thắng / thua / mở lại, sản phẩm, chi phí, Deal Room, đối thủ, checklist, phê duyệt, tương tác
-- Mọi quyền và quy tắc nằm ở đây (SECURITY DEFINER); giao diện chỉ ẩn / hiện nút.
-- =====================================================================
create or replace function app.opp_lock(p_id uuid, p_ver int default null, p_allow_closed boolean default false) returns public.opportunities
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; k text;
begin
  select * into o from public.opportunities where id = p_id and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_opp(p_id) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  if p_ver is not null and p_ver <> o.version then raise exception 'Cơ hội vừa được người khác cập nhật — hãy tải lại trang rồi thử lại' using errcode = '40001'; end if;
  select kind into k from public.pipeline_stages where id = o.stage_id;
  if not p_allow_closed and k in ('won', 'lost') then raise exception 'Cơ hội đã đóng — dùng "Mở lại cơ hội" (cần quyền) nếu cần chỉnh sửa' using errcode = '22023'; end if;
  return o;
end $$;
revoke all on function app.opp_lock(uuid, int, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Tạo / sửa cơ hội
-- ---------------------------------------------------------------------
create or replace function public.save_opportunity(p_id uuid, p jsonb, p_expected_version int default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; v_id uuid := p_id; s public.pipeline_stages; v_name text; v_acc uuid; v_con uuid; v_prob numeric; v_owner uuid; v_pipe uuid;
  v_new public.opportunities; v_has boolean;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dữ liệu không hợp lệ' using errcode = '22023'; end if;
  if p_id is not null then o := app.opp_lock(p_id, p_expected_version); end if;
  v_name := case when p ? 'name' then trim(coalesce(p ->> 'name', '')) else o.name end;
  if nullif(v_name, '') is null then raise exception 'Nhập tên cơ hội' using errcode = '22023'; end if;
  v_acc := case when p ? 'account_id' then nullif(p ->> 'account_id', '')::uuid else o.account_id end;
  if v_acc is null or not exists (select 1 from public.accounts a where a.id = v_acc and a.org_id = v_org and a.deleted_at is null and app.can_see_account(v_acc)) then raise exception 'Chọn khách hàng hợp lệ' using errcode = '22023'; end if;
  if p_id is not null and v_acc is distinct from o.account_id then raise exception 'Không đổi khách hàng của cơ hội đã tạo — tạo cơ hội mới' using errcode = '22023'; end if;
  v_con := case when p ? 'contact_id' then nullif(p ->> 'contact_id', '')::uuid else o.contact_id end;
  if v_con is not null and not exists (select 1 from public.contacts c where c.id = v_con and c.org_id = v_org and c.deleted_at is null and (c.account_id is null or c.account_id = v_acc)) then raise exception 'Người liên hệ không thuộc khách hàng của cơ hội' using errcode = '22023'; end if;
  v_prob := case when p ? 'probability' then nullif(p ->> 'probability', '')::numeric else null end;
  if v_prob is not null and (v_prob < 0 or v_prob > 100) then raise exception 'Xác suất thành công phải từ 0 đến 100' using errcode = '22023'; end if;
  if p ? 'expected_close_date' and nullif(p ->> 'expected_close_date', '') is not null then perform (p ->> 'expected_close_date')::date; end if;
  if p ? 'budget_amount' and nullif(p ->> 'budget_amount', '') is not null and (p ->> 'budget_amount')::numeric < 0 then raise exception 'Ngân sách không được âm' using errcode = '22023'; end if;
  if p ? 'opp_type' and (p ->> 'opp_type') not in ('new_business', 'renewal', 'upsell', 'cross_sell', 'other') then raise exception 'Loại cơ hội không hợp lệ' using errcode = '22023'; end if;
  if p ? 'priority' and (p ->> 'priority') not in ('low', 'normal', 'high', 'urgent') then raise exception 'Mức ưu tiên không hợp lệ' using errcode = '22023'; end if;
  if p ? 'forecast' and (p ->> 'forecast') not in ('pipeline', 'best_case', 'commit', 'omitted') then raise exception 'Forecast Category không hợp lệ' using errcode = '22023'; end if;
  v_owner := case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid else coalesce(o.owner_id, auth.uid()) end;
  if v_owner is not null and not exists (select 1 from public.profiles pr where pr.id = v_owner and pr.org_id = v_org and pr.is_active) then raise exception 'Người phụ trách không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    v_pipe := coalesce(nullif(p ->> 'pipeline_id', '')::uuid, app.ensure_pipeline(v_org));
    select * into s from public.pipeline_stages where pipeline_id = v_pipe and org_id = v_org and kind = 'open' and is_active order by position limit 1;
    if not found then raise exception 'Quy trình bán hàng chưa có giai đoạn mở' using errcode = '22023'; end if;
    if v_owner is distinct from auth.uid() and not app.has_permission('crm.assign') then raise exception 'Bạn không có quyền giao cơ hội cho người khác' using errcode = '42501'; end if;
    insert into public.opportunities (org_id, name, account_id, contact_id, price_book_id, pipeline_id, stage_id, win_probability, forecast, expected_close_date, owner_id, source_lead_id, opp_type, source_id, priority, next_step, next_step_date,
      current_situation, needs, solution, goal, problem, scope, duration_note, commercial_terms, payment_terms, manager_note, budget_amount, budget_verified, need_verified)
    values (v_org, v_name, v_acc, v_con, nullif(p ->> 'price_book_id', '')::uuid, v_pipe, s.id, coalesce(v_prob, s.default_probability), coalesce(nullif(p ->> 'forecast', '')::public.opportunity_forecast, s.forecast_category),
      nullif(p ->> 'expected_close_date', '')::date, v_owner, nullif(p ->> 'source_lead_id', '')::uuid, coalesce(nullif(p ->> 'opp_type', ''), 'new_business'), nullif(p ->> 'source_id', '')::uuid, coalesce(nullif(p ->> 'priority', ''), 'normal'),
      nullif(trim(p ->> 'next_step'), ''), nullif(p ->> 'next_step_date', '')::date, nullif(trim(p ->> 'current_situation'), ''), nullif(trim(p ->> 'needs'), ''), nullif(trim(p ->> 'solution'), ''), nullif(trim(p ->> 'goal'), ''),
      nullif(trim(p ->> 'problem'), ''), nullif(trim(p ->> 'scope'), ''), nullif(trim(p ->> 'duration_note'), ''), nullif(trim(p ->> 'commercial_terms'), ''), nullif(trim(p ->> 'payment_terms'), ''), nullif(trim(p ->> 'manager_note'), ''),
      nullif(p ->> 'budget_amount', '')::numeric, coalesce((p ->> 'budget_verified')::boolean, false), coalesce((p ->> 'need_verified')::boolean, false))
    returning id into v_id;
    return v_id;
  end if;
  if v_owner is distinct from o.owner_id and not app.has_permission('crm.assign') then raise exception 'Bạn không có quyền đổi người phụ trách' using errcode = '42501'; end if;
  if p ? 'manager_note' and (p ->> 'manager_note') is distinct from o.manager_note and not (app.has_permission('opportunities.approve') or app.has_permission('crm.assign')) then raise exception 'Chỉ quản lý được sửa ghi chú quản lý' using errcode = '42501'; end if;
  update public.opportunities set name = v_name, contact_id = v_con, owner_id = v_owner, win_probability = coalesce(v_prob, win_probability),
    forecast = coalesce(nullif(p ->> 'forecast', '')::public.opportunity_forecast, forecast),
    price_book_id = case when p ? 'price_book_id' then nullif(p ->> 'price_book_id', '')::uuid else price_book_id end,
    expected_close_date = case when p ? 'expected_close_date' then nullif(p ->> 'expected_close_date', '')::date else expected_close_date end,
    opp_type = coalesce(nullif(p ->> 'opp_type', ''), opp_type), source_id = case when p ? 'source_id' then nullif(p ->> 'source_id', '')::uuid else source_id end, priority = coalesce(nullif(p ->> 'priority', ''), priority),
    next_step = case when p ? 'next_step' then nullif(trim(p ->> 'next_step'), '') else next_step end, next_step_date = case when p ? 'next_step_date' then nullif(p ->> 'next_step_date', '')::date else next_step_date end,
    current_situation = case when p ? 'current_situation' then nullif(trim(p ->> 'current_situation'), '') else current_situation end, needs = case when p ? 'needs' then nullif(trim(p ->> 'needs'), '') else needs end,
    solution = case when p ? 'solution' then nullif(trim(p ->> 'solution'), '') else solution end, goal = case when p ? 'goal' then nullif(trim(p ->> 'goal'), '') else goal end,
    problem = case when p ? 'problem' then nullif(trim(p ->> 'problem'), '') else problem end, scope = case when p ? 'scope' then nullif(trim(p ->> 'scope'), '') else scope end,
    duration_note = case when p ? 'duration_note' then nullif(trim(p ->> 'duration_note'), '') else duration_note end, commercial_terms = case when p ? 'commercial_terms' then nullif(trim(p ->> 'commercial_terms'), '') else commercial_terms end,
    payment_terms = case when p ? 'payment_terms' then nullif(trim(p ->> 'payment_terms'), '') else payment_terms end, manager_note = case when p ? 'manager_note' then nullif(trim(p ->> 'manager_note'), '') else manager_note end,
    budget_amount = case when p ? 'budget_amount' then nullif(p ->> 'budget_amount', '')::numeric else budget_amount end,
    budget_verified = coalesce((p ->> 'budget_verified')::boolean, budget_verified), need_verified = coalesce((p ->> 'need_verified')::boolean, need_verified)
  where id = p_id;
  return p_id;
end $$;

-- ---------------------------------------------------------------------
-- Đổi giai đoạn (một cửa cho Kanban / danh sách / chi tiết / API). Backend kiểm tra: quyền, điều kiện chuyển vào / ra, trường bắt buộc, checklist, phê duyệt.
-- ---------------------------------------------------------------------
create or replace function app.opp_move(p_id uuid, p_stage uuid, p_note text, p_ver int, p_win jsonb, p_loss jsonb, p_force_reopen boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; cur public.pipeline_stages; s public.pipeline_stages; v_block text[]; v_agreed numeric; v_q uuid; v_code text;
begin
  o := app.opp_lock(p_id, p_ver, true);
  select * into cur from public.pipeline_stages where id = o.stage_id;
  select * into s from public.pipeline_stages where id = p_stage;
  if s.id is null or s.org_id <> v_org then raise exception 'Không tìm thấy giai đoạn' using errcode = 'P0002'; end if;
  if s.id = cur.id then raise exception 'Cơ hội đang ở giai đoạn này' using errcode = '22023'; end if;
  if cur.kind = 'won' and not p_force_reopen then raise exception 'Cơ hội đã thắng (hợp đồng đang hiệu lực) — không đổi giai đoạn được' using errcode = '22023'; end if;
  if s.kind in ('won', 'lost') and not app.has_permission('opportunities.close') then raise exception 'Bạn không có quyền đóng cơ hội' using errcode = '42501'; end if;
  if cur.kind in ('won', 'lost') and not p_force_reopen then
    if not app.has_permission('opportunities.reopen') then raise exception 'Bạn không có quyền mở lại cơ hội đã đóng' using errcode = '42501'; end if;
  end if;
  v_block := case when p_force_reopen then '{}'::text[] else app.opp_stage_blockers(p_id, s.id) end;
  if coalesce(array_length(v_block, 1), 0) > 0 then raise exception '%', array_to_string(v_block, ' · ') using errcode = '22023'; end if;
  if s.kind = 'lost' then
    if coalesce(p_loss ->> 'code', '') not in ('price', 'budget', 'competitor', 'requirements', 'timing', 'no_decision_maker', 'cancelled', 'no_contact', 'consulting_quality', 'other') then raise exception 'Cần chọn lý do thua' using errcode = '22023'; end if;
    if (p_loss ->> 'code') = 'competitor' and nullif(trim(coalesce(p_loss ->> 'competitor', '')), '') is null then raise exception 'Cần nhập tên đối thủ đã thắng' using errcode = '22023'; end if;
    if (p_loss ->> 'code') = 'other' and nullif(trim(coalesce(p_loss ->> 'note', '')), '') is null then raise exception 'Cần nhập lý do thua (lý do khác)' using errcode = '22023'; end if;
    update public.opportunities set stage_id = s.id, win_probability = 0, forecast = 'omitted', lost_reason = coalesce(nullif(trim(p_loss ->> 'note'), ''), p_loss ->> 'code'), lost_reason_code = p_loss ->> 'code',
      lost_note = nullif(trim(coalesce(p_loss ->> 'note', '')), ''), lost_competitor = nullif(trim(coalesce(p_loss ->> 'competitor', '')), '') where id = p_id;
  elsif s.kind = 'won' then
    if nullif(trim(coalesce(p_win ->> 'reason', '')), '') is null then raise exception 'Cần ghi nhận lý do thắng' using errcode = '22023'; end if;
    if nullif(trim(coalesce(p_win ->> 'handover', '')), '') is null then raise exception 'Cần ghi nhận bước bàn giao tiếp theo' using errcode = '22023'; end if;
    v_agreed := coalesce(nullif(p_win ->> 'agreed_value', '')::numeric, o.expected_revenue);
    if v_agreed < 0 then raise exception 'Giá trị đã thống nhất không hợp lệ' using errcode = '22023'; end if;
    v_q := coalesce(nullif(p_win ->> 'quote_id', '')::uuid, (select q.id from public.quotes q where q.opportunity_id = p_id and q.status = 'accepted' and q.deleted_at is null order by q.version desc limit 1));
    if v_q is not null and not exists (select 1 from public.quotes q where q.id = v_q and q.opportunity_id = p_id and q.status = 'accepted') then raise exception 'Báo giá được chọn chưa được khách chấp nhận' using errcode = '22023'; end if;
    update public.opportunities set stage_id = s.id, win_probability = 100, forecast = 'closed', win_reason = trim(p_win ->> 'reason'), win_note = nullif(trim(coalesce(p_win ->> 'note', '')), ''), agreed_value = v_agreed,
      won_quote_id = v_q, next_step = trim(p_win ->> 'handover'), lost_reason = null, lost_reason_code = null, lost_note = null, lost_competitor = nullif(trim(coalesce(p_win ->> 'competitor', '')), '') where id = p_id;
  else
    update public.opportunities set stage_id = s.id, win_probability = case when s.kind = 'hold' then win_probability else s.default_probability end, forecast = s.forecast_category, lost_reason = null, lost_reason_code = null, lost_note = null,
      reopened_count = reopened_count + case when cur.kind in ('won', 'lost') then 1 else 0 end where id = p_id;
  end if;
  perform app.write_audit(v_org, 'opportunity.stage', 'opportunity', p_id, jsonb_build_object('from', cur.name, 'to', s.name, 'note', nullif(trim(coalesce(p_note, '')), ''),
    'kind', s.kind, 'reopen', cur.kind in ('won', 'lost')));
end $$;
revoke all on function app.opp_move(uuid, uuid, text, int, jsonb, jsonb, boolean) from public, anon, authenticated;

create or replace function public.move_opportunity_stage(p_id uuid, p_stage uuid, p_note text default null, p_expected_version int default null, p_win jsonb default null, p_loss jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin perform app.opp_move(p_id, p_stage, p_note, p_expected_version, p_win, p_loss, false); end $$;

create or replace function public.reopen_opportunity(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; v_to uuid; k text; v_old jsonb;
begin
  if not app.has_permission('opportunities.reopen') then raise exception 'Bạn không có quyền mở lại cơ hội' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần nhập lý do mở lại' using errcode = '22023'; end if;
  o := app.opp_lock(p_id, null, true);
  select kind into k from public.pipeline_stages where id = o.stage_id;
  if k not in ('won', 'lost') then raise exception 'Cơ hội chưa đóng' using errcode = '22023'; end if;
  if exists (select 1 from public.contracts where opportunity_id = p_id and status = 'active' and deleted_at is null) then raise exception 'Cơ hội có hợp đồng đang hiệu lực — không mở lại được' using errcode = '22023'; end if;
  select h.from_stage_id into v_to from public.opportunity_stage_history h join public.pipeline_stages ps on ps.id = h.from_stage_id and ps.kind = 'open' where h.opportunity_id = p_id and h.to_stage_id = o.stage_id order by h.changed_at desc limit 1;
  v_to := coalesce(v_to, (select id from public.pipeline_stages where pipeline_id = o.pipeline_id and kind = 'open' and is_active order by position limit 1 offset 7), (select id from public.pipeline_stages where pipeline_id = o.pipeline_id and kind = 'open' and is_active order by position limit 1));
  v_old := jsonb_build_object('win_reason', o.win_reason, 'agreed_value', o.agreed_value, 'lost_reason_code', o.lost_reason_code, 'lost_note', o.lost_note, 'closed_on', o.closed_on);
  perform app.opp_move(p_id, v_to, p_reason, null, null, null, true);
  update public.opportunities set win_reason = null, win_note = null, agreed_value = null, won_quote_id = null where id = p_id;
  perform app.write_audit(v_org, 'opportunity.reopen', 'opportunity', p_id, jsonb_build_object('reason', trim(p_reason), 'previous', v_old));
end $$;

-- tương thích ngược: RPC cũ đi qua cùng một cơ chế kiểm tra (không còn đường tắt bỏ qua điều kiện / phê duyệt)
create or replace function public.set_opportunity_stage(p_id uuid, p_stage public.opportunity_stage, p_lost_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.opportunities; v_to uuid; cur_kind text;
begin
  o := app.opp_lock(p_id, null, true);
  select kind into cur_kind from public.pipeline_stages where id = o.stage_id;
  if cur_kind = 'won' then raise exception 'Cơ hội đã thắng (hợp đồng đang hiệu lực) — không đổi giai đoạn được' using errcode = '22023'; end if;
  if p_stage = 'won' then raise exception 'Chuyển cơ hội sang "Thắng": dùng chức năng Đánh dấu thắng (cần báo giá được chấp nhận và thông tin thắng)' using errcode = '22023'; end if;
  if p_stage = 'lost' and nullif(trim(coalesce(p_lost_reason, '')), '') is null then raise exception 'Cần nhập lý do thua' using errcode = '22023'; end if;
  select id into v_to from public.pipeline_stages where pipeline_id = o.pipeline_id and base_stage = p_stage and is_active
    order by abs(default_probability - (case p_stage when 'needs_analysis' then 20 when 'presentation' then 40 when 'negotiation' then 70 else 0 end)), position limit 1;
  if v_to is null then raise exception 'Quy trình không có giai đoạn tương ứng' using errcode = '22023'; end if;
  perform app.opp_move(p_id, v_to, null, null, null, case when p_stage = 'lost' then jsonb_build_object('code', 'other', 'note', trim(p_lost_reason)) end, false);
end $$;

-- ---------------------------------------------------------------------
-- Hàng loạt: đổi giai đoạn (chỉ giai đoạn mở), giao người phụ trách, lưu trữ / khôi phục, nhãn
-- ---------------------------------------------------------------------
create or replace function public.move_opportunities(p_ids uuid[], p_stage uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); i uuid; v_n int := 0; v_skip jsonb := '[]'::jsonb; s public.pipeline_stages;
begin
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Chọn ít nhất một cơ hội' using errcode = '22023'; end if;
  if array_length(p_ids, 1) > 500 then raise exception 'Mỗi lần tối đa 500 cơ hội' using errcode = '22023'; end if;
  select * into s from public.pipeline_stages where id = p_stage and org_id = v_org;
  if s.id is null then raise exception 'Không tìm thấy giai đoạn' using errcode = 'P0002'; end if;
  if s.kind in ('won', 'lost') then raise exception 'Đóng thắng / thua cần thông tin riêng cho từng cơ hội — thao tác từng cơ hội' using errcode = '22023'; end if;
  foreach i in array p_ids loop
    begin
      perform app.opp_move(i, p_stage, p_note, null, null, null, false); v_n := v_n + 1;
    exception when others then
      v_skip := v_skip || jsonb_build_object('id', i, 'code', (select code from public.opportunities where id = i), 'reason', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('updated', v_n, 'skipped', v_skip);
end $$;

create or replace function public.assign_opportunities(p_ids uuid[], p_owner uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); i uuid; v_n int := 0; v_skip jsonb := '[]'::jsonb; o public.opportunities;
begin
  if not app.has_permission('crm.assign') then raise exception 'Bạn không có quyền giao người phụ trách' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_owner and org_id = v_org and is_active) then raise exception 'Người phụ trách không hợp lệ' using errcode = '22023'; end if;
  foreach i in array coalesce(p_ids, '{}') loop
    begin
      o := app.opp_lock(i, null, false);
      update public.opportunities set owner_id = p_owner where id = i; v_n := v_n + 1;
      perform app.notify_direct(v_org, p_owner, 'opportunity_assigned', 'Bạn được giao cơ hội ' || o.code || ' · ' || o.name, '/co-hoi/' || i::text);
    exception when others then v_skip := v_skip || jsonb_build_object('id', i, 'code', (select code from public.opportunities where id = i), 'reason', sqlerrm); end;
  end loop;
  return jsonb_build_object('updated', v_n, 'skipped', v_skip);
end $$;

create or replace function public.archive_opportunities(p_ids uuid[], p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); i uuid; v_n int := 0; v_skip jsonb := '[]'::jsonb;
begin
  if not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền lưu trữ' using errcode = '42501'; end if;
  foreach i in array coalesce(p_ids, '{}') loop
    begin
      perform app.opp_lock(i, null, true);
      if exists (select 1 from public.contracts where opportunity_id = i and status in ('pending', 'active') and deleted_at is null) then raise exception 'Cơ hội đang có hợp đồng — không lưu trữ được'; end if;
      update public.opportunities set deleted_at = now() where id = i; v_n := v_n + 1;
    exception when others then v_skip := v_skip || jsonb_build_object('id', i, 'code', (select code from public.opportunities where id = i), 'reason', sqlerrm); end;
  end loop;
  return jsonb_build_object('updated', v_n, 'skipped', v_skip);
end $$;
create or replace function public.restore_opportunities(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_n int;
begin
  if not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền khôi phục' using errcode = '42501'; end if;
  update public.opportunities set deleted_at = null where org_id = v_org and id = any (coalesce(p_ids, '{}')) and deleted_at is not null; get diagnostics v_n = row_count;
  return jsonb_build_object('updated', v_n, 'skipped', '[]'::jsonb);
end $$;
create or replace function public.label_opportunities(p_ids uuid[], p_label uuid, p_add boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_n int := 0; i uuid;
begin
  if not exists (select 1 from public.contact_labels where id = p_label and org_id = v_org) then raise exception 'Không tìm thấy nhãn' using errcode = 'P0002'; end if;
  foreach i in array coalesce(p_ids, '{}') loop
    if not app.can_see_opp(i) then continue; end if;
    if p_add then insert into public.opportunity_label_links (org_id, opportunity_id, label_id) values (v_org, i, p_label) on conflict do nothing;
    else delete from public.opportunity_label_links where opportunity_id = i and label_id = p_label; end if;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('updated', v_n, 'skipped', '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Sản phẩm / dịch vụ của cơ hội (CPQ): giá theo bảng giá, chiết khấu, giá vốn, tùy chọn, định kỳ
-- ---------------------------------------------------------------------
create or replace function public.save_opportunity_line(p_opp uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; l public.opportunity_products; v_id uuid := p_id; v_price jsonb; pr public.products; v_disc numeric; v_cost numeric; v_unit text;
  v_qty numeric; v_up numeric; v_desc text; v_fee numeric; v_tax numeric; v_prod uuid;
begin
  o := app.opp_lock(p_opp, null, false);
  if p_id is not null then select * into l from public.opportunity_products where id = p_id and opportunity_id = p_opp; if not found then raise exception 'Không tìm thấy dòng sản phẩm' using errcode = 'P0002'; end if; end if;
  v_prod := case when p ? 'product_id' then nullif(p ->> 'product_id', '')::uuid else l.product_id end;
  if v_prod is not null then
    select * into pr from public.products where id = v_prod and org_id = v_org and deleted_at is null and is_active;
    if not found then raise exception 'Sản phẩm / dịch vụ không hợp lệ hoặc đã ngưng bán' using errcode = '22023'; end if;
  end if;
  v_qty := coalesce(nullif(p ->> 'quantity', '')::numeric, l.quantity, 1);
  if v_qty <= 0 then raise exception 'Số lượng phải lớn hơn 0' using errcode = '22023'; end if;
  v_up := case when p ? 'unit_price' and nullif(p ->> 'unit_price', '') is not null then (p ->> 'unit_price')::numeric when p_id is not null then l.unit_price else null end;
  v_fee := coalesce(nullif(p ->> 'fee_percent', '')::numeric, l.fee_percent, 0); v_tax := coalesce(nullif(p ->> 'tax_percent', '')::numeric, l.tax_percent, 0);
  if v_up is null and v_prod is not null and o.price_book_id is not null then
    v_price := app.price_current(o.price_book_id, v_prod, app.today());
    if v_price is not null then v_up := (v_price ->> 'unit_price')::numeric; if not p ? 'fee_percent' then v_fee := (v_price ->> 'fee_percent')::numeric; end if; if not p ? 'tax_percent' then v_tax := (v_price ->> 'tax_percent')::numeric; end if; end if;
  end if;
  if v_up is null and pr.id is not null then v_up := pr.list_price; end if;
  if v_up is null or v_up < 0 then raise exception 'Nhập đơn giá hợp lệ' using errcode = '22023'; end if;
  v_disc := coalesce(nullif(p ->> 'discount_percent', '')::numeric, l.discount_percent, 0);
  if v_disc < 0 or v_disc > 100 or v_fee < 0 or v_fee > 100 or v_tax < 0 or v_tax > 100 then raise exception 'Chiết khấu, phí và thuế phải từ 0 đến 100%%' using errcode = '22023'; end if;
  if v_disc is distinct from coalesce(l.discount_percent, 0) and not app.has_permission('opportunities.discount') then raise exception 'Bạn không có quyền thay đổi chiết khấu' using errcode = '42501'; end if;
  v_cost := coalesce(nullif(p ->> 'unit_cost', '')::numeric, l.unit_cost, 0);
  if v_cost < 0 then raise exception 'Chi phí không được âm' using errcode = '22023'; end if;
  if v_cost is distinct from coalesce(l.unit_cost, 0) and not app.has_permission('opportunities.view_cost') then raise exception 'Bạn không có quyền sửa chi phí / giá vốn' using errcode = '42501'; end if;
  v_desc := coalesce(nullif(trim(p ->> 'description'), ''), l.description, pr.name);
  if v_desc is null then raise exception 'Nhập nội dung sản phẩm / dịch vụ' using errcode = '22023'; end if;
  v_unit := coalesce(nullif(trim(p ->> 'unit'), ''), l.unit, (select u.name from public.product_units u where u.id = pr.unit_id));
  if p_id is null then
    insert into public.opportunity_products (org_id, opportunity_id, product_id, description, unit, unit_price, quantity, fee_percent, tax_percent, discount_percent, unit_cost, note, is_optional, recurring, position)
    values (v_org, p_opp, v_prod, v_desc, v_unit, v_up, v_qty, v_fee, v_tax, v_disc, v_cost, nullif(trim(p ->> 'note'), ''), coalesce((p ->> 'is_optional')::boolean, false), coalesce((p ->> 'recurring')::boolean, false),
      coalesce((select max(position) + 1 from public.opportunity_products where opportunity_id = p_opp), 0)) returning id into v_id;
  else
    update public.opportunity_products set product_id = v_prod, description = v_desc, unit = v_unit, unit_price = v_up, quantity = v_qty, fee_percent = v_fee, tax_percent = v_tax, discount_percent = v_disc, unit_cost = v_cost,
      note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end, is_optional = coalesce((p ->> 'is_optional')::boolean, is_optional), recurring = coalesce((p ->> 'recurring')::boolean, recurring) where id = p_id;
  end if;
  update public.opportunities set updated_at = now() where id = p_opp;
  perform app.write_audit(v_org, case when p_id is null then 'opportunity.line_add' else 'opportunity.line_update' end, 'opportunity', p_opp, jsonb_build_object('description', v_desc, 'quantity', v_qty, 'discount', v_disc));
  return v_id;
end $$;
create or replace function public.delete_opportunity_line(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); l public.opportunity_products;
begin
  select * into l from public.opportunity_products where id = p_id and org_id = v_org;
  if not found then raise exception 'Không tìm thấy dòng sản phẩm' using errcode = 'P0002'; end if;
  perform app.opp_lock(l.opportunity_id, null, false);
  delete from public.opportunity_products where id = p_id;
  update public.opportunities set updated_at = now() where id = l.opportunity_id;
  perform app.write_audit(v_org, 'opportunity.line_delete', 'opportunity', l.opportunity_id, jsonb_build_object('description', l.description));
end $$;

-- Chi phí dự toán / thực tế (chỉ người có quyền xem giá vốn)
create or replace function public.save_opportunity_cost(p_opp uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid := p_id; v_amt numeric := (p ->> 'amount')::numeric;
begin
  if not app.has_permission('opportunities.view_cost') then raise exception 'Bạn không có quyền quản lý chi phí / giá vốn' using errcode = '42501'; end if;
  perform app.opp_lock(p_opp, null, true);
  if v_amt is null or v_amt < 0 then raise exception 'Số tiền chi phí không hợp lệ' using errcode = '22023'; end if;
  if coalesce(p ->> 'category', '') not in ('labor', 'production', 'outsource', 'freelancer', 'ads', 'equipment', 'contingency', 'other') then raise exception 'Nhóm chi phí không hợp lệ' using errcode = '22023'; end if;
  if coalesce(p ->> 'basis', 'estimate') not in ('estimate', 'actual') then raise exception 'Loại chi phí không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then insert into public.opportunity_costs (org_id, opportunity_id, category, basis, amount, note) values (v_org, p_opp, p ->> 'category', coalesce(p ->> 'basis', 'estimate'), v_amt, nullif(trim(p ->> 'note'), '')) returning id into v_id;
  else update public.opportunity_costs set category = p ->> 'category', basis = coalesce(p ->> 'basis', basis), amount = v_amt, note = nullif(trim(p ->> 'note'), '') where id = p_id and opportunity_id = p_opp; end if;
  perform app.write_audit(v_org, 'opportunity.cost', 'opportunity', p_opp, jsonb_build_object('category', p ->> 'category', 'basis', coalesce(p ->> 'basis', 'estimate')));
  return v_id;
end $$;
create or replace function public.delete_opportunity_cost(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); c public.opportunity_costs;
begin
  if not app.has_permission('opportunities.view_cost') then raise exception 'Bạn không có quyền quản lý chi phí / giá vốn' using errcode = '42501'; end if;
  select * into c from public.opportunity_costs where id = p_id and org_id = v_org;
  if not found then raise exception 'Không tìm thấy chi phí' using errcode = 'P0002'; end if;
  perform app.opp_lock(c.opportunity_id, null, true);
  delete from public.opportunity_costs where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Deal Room: thành viên, đối thủ, checklist
-- ---------------------------------------------------------------------
create or replace function public.save_opportunity_member(p_opp uuid, p_user uuid, p_role text, p_resp text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid; o public.opportunities;
begin
  o := app.opp_lock(p_opp, null, true);
  if p_role not in ('sales', 'account_manager', 'sales_manager', 'technical', 'finance', 'legal', 'project_manager', 'support') then raise exception 'Vai trò Deal Room không hợp lệ' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and org_id = v_org and is_active and not app.has_role_of(id, 'collaborator')) then raise exception 'Thành viên không hợp lệ' using errcode = '22023'; end if;
  insert into public.opportunity_members (org_id, opportunity_id, user_id, role, responsibility) values (v_org, p_opp, p_user, p_role, nullif(trim(coalesce(p_resp, '')), ''))
  on conflict (opportunity_id, user_id, role) do update set responsibility = excluded.responsibility returning id into v_id;
  if p_user <> auth.uid() then perform app.notify_direct(v_org, p_user, 'deal_room', 'Bạn được thêm vào Deal Room cơ hội ' || o.code || ' · ' || o.name, '/co-hoi/' || p_opp::text); end if;
  perform app.write_audit(v_org, 'opportunity.member', 'opportunity', p_opp, jsonb_build_object('user', p_user, 'role', p_role));
  return v_id;
end $$;
create or replace function public.remove_opportunity_member(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); m public.opportunity_members;
begin
  select * into m from public.opportunity_members where id = p_id and org_id = v_org;
  if not found then raise exception 'Không tìm thấy thành viên' using errcode = 'P0002'; end if;
  perform app.opp_lock(m.opportunity_id, null, true);
  delete from public.opportunity_members where id = p_id;
  perform app.write_audit(v_org, 'opportunity.member_remove', 'opportunity', m.opportunity_id, jsonb_build_object('user', m.user_id, 'role', m.role));
end $$;

create or replace function public.save_opportunity_competitor(p_opp uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid := p_id;
begin
  perform app.opp_lock(p_opp, null, true);
  if nullif(trim(coalesce(p ->> 'name', '')), '') is null then raise exception 'Nhập tên đối thủ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p ->> 'source', '')), '') is null then raise exception 'Cần ghi nguồn thông tin về đối thủ — không lưu thông tin không có căn cứ' using errcode = '22023'; end if;
  if coalesce(p ->> 'risk_level', 'medium') not in ('low', 'medium', 'high') then raise exception 'Mức rủi ro không hợp lệ' using errcode = '22023'; end if;
  if nullif(p ->> 'account_id', '') is not null and not exists (select 1 from public.accounts where id = (p ->> 'account_id')::uuid and org_id = v_org and deleted_at is null) then raise exception 'Tài khoản đối thủ không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.opportunity_competitors (org_id, opportunity_id, name, account_id, product, verified_price, strengths, weaknesses, our_advantage, risk_level, customer_feedback, source, strategy)
    values (v_org, p_opp, trim(p ->> 'name'), nullif(p ->> 'account_id', '')::uuid, nullif(trim(p ->> 'product'), ''), nullif(p ->> 'verified_price', '')::numeric, nullif(trim(p ->> 'strengths'), ''), nullif(trim(p ->> 'weaknesses'), ''),
      nullif(trim(p ->> 'our_advantage'), ''), coalesce(p ->> 'risk_level', 'medium'), nullif(trim(p ->> 'customer_feedback'), ''), trim(p ->> 'source'), nullif(trim(p ->> 'strategy'), '')) returning id into v_id;
  else
    update public.opportunity_competitors set name = trim(p ->> 'name'), account_id = nullif(p ->> 'account_id', '')::uuid, product = nullif(trim(p ->> 'product'), ''), verified_price = nullif(p ->> 'verified_price', '')::numeric,
      strengths = nullif(trim(p ->> 'strengths'), ''), weaknesses = nullif(trim(p ->> 'weaknesses'), ''), our_advantage = nullif(trim(p ->> 'our_advantage'), ''), risk_level = coalesce(p ->> 'risk_level', risk_level),
      customer_feedback = nullif(trim(p ->> 'customer_feedback'), ''), source = trim(p ->> 'source'), strategy = nullif(trim(p ->> 'strategy'), ''), updated_at = now() where id = p_id and opportunity_id = p_opp;
  end if;
  perform app.write_audit(v_org, 'opportunity.competitor', 'opportunity', p_opp, jsonb_build_object('name', p ->> 'name'));
  return v_id;
end $$;
create or replace function public.delete_opportunity_competitor(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); c public.opportunity_competitors;
begin
  select * into c from public.opportunity_competitors where id = p_id and org_id = v_org;
  if not found then raise exception 'Không tìm thấy đối thủ' using errcode = 'P0002'; end if;
  perform app.opp_lock(c.opportunity_id, null, true);
  delete from public.opportunity_competitors where id = p_id;
end $$;

create or replace function public.set_checklist_item(p_id uuid, p_done boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); i public.opportunity_checklist_items;
begin
  select * into i from public.opportunity_checklist_items where id = p_id and org_id = v_org;
  if not found then raise exception 'Không tìm thấy mục checklist' using errcode = 'P0002'; end if;
  perform app.opp_lock(i.opportunity_id, null, false);
  update public.opportunity_checklist_items set done = coalesce(p_done, false), done_by = case when coalesce(p_done, false) then auth.uid() end, done_at = case when coalesce(p_done, false) then now() end,
    note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note) where id = p_id;
  update public.opportunities set updated_at = now() where id = i.opportunity_id;
end $$;
create or replace function public.add_checklist_item(p_opp uuid, p_label text, p_required boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; v_id uuid;
begin
  o := app.opp_lock(p_opp, null, false);
  if nullif(trim(coalesce(p_label, '')), '') is null then raise exception 'Nhập nội dung mục checklist' using errcode = '22023'; end if;
  if coalesce(p_required, false) and not app.has_permission('opportunities.approve') then raise exception 'Chỉ quản lý được thêm mục bắt buộc' using errcode = '42501'; end if;
  insert into public.opportunity_checklist_items (org_id, opportunity_id, stage_id, key, label, required) values (v_org, p_opp, o.stage_id, 'custom-' || substr(md5(random()::text), 1, 8), trim(p_label), coalesce(p_required, false)) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Phê duyệt (nhiều cấp, có dấu vân tay điều kiện thương mại)
-- ---------------------------------------------------------------------
create or replace function public.request_opportunity_approval(p_opp uuid, p_kind text, p_reason text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; v_id uuid; v_levels int := 1; v_max numeric; v_cfg jsonb; v_fp text;
begin
  o := app.opp_lock(p_opp, null, false);
  if p_kind not in ('discount', 'price', 'below_min', 'low_margin', 'payment_terms', 'budget', 'contract', 'terms_change') then raise exception 'Loại phê duyệt không hợp lệ' using errcode = '22023'; end if;
  if exists (select 1 from public.opportunity_approvals where opportunity_id = p_opp and kind = p_kind and status = 'pending') then raise exception 'Đã có yêu cầu cùng loại đang chờ duyệt' using errcode = '22023'; end if;
  if p_kind in ('discount', 'below_min', 'low_margin') and not (p_kind = any (app.opp_needs(p_opp))) then raise exception 'Điều kiện thương mại hiện tại không cần phê duyệt loại này' using errcode = '22023'; end if;
  v_cfg := app.opp_cfg(v_org); v_fp := app.opp_fingerprint(p_opp);
  select coalesce(max(discount_percent), 0) into v_max from public.opportunity_products where opportunity_id = p_opp and not is_optional;
  if p_kind = 'discount' then v_levels := greatest(1, (select count(*) from jsonb_array_elements(v_cfg -> 'discount_levels') d where v_max > (d ->> 'above')::numeric)::int); end if;
  insert into public.opportunity_approvals (org_id, opportunity_id, kind, level, levels_required, payload, fingerprint, reason)
  values (v_org, p_opp, p_kind, 1, least(v_levels, 3), jsonb_build_object('max_discount', v_max, 'value', o.expected_revenue), v_fp, nullif(trim(coalesce(p_reason, '')), '')) returning id into v_id;
  perform app.notify_permission(v_org, 'opportunities.approve', 'opp_approval', 'Yêu cầu phê duyệt cơ hội ' || o.code || ' · ' || o.name, '/co-hoi/' || p_opp::text || '?tab=phe-duyet');
  perform app.write_audit(v_org, 'opportunity.approval_request', 'opportunity', p_opp, jsonb_build_object('kind', p_kind, 'levels', v_levels));
  return v_id;
end $$;
create or replace function public.decide_opportunity_approval(p_id uuid, p_decision text, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); a public.opportunity_approvals; o public.opportunities;
begin
  if v_org is null or not app.has_permission('opportunities.approve') then raise exception 'Bạn không có quyền phê duyệt' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'Quyết định không hợp lệ' using errcode = '22023'; end if;
  select * into a from public.opportunity_approvals where id = p_id and org_id = v_org and status = 'pending' for update;
  if not found or not app.can_see_opp(a.opportunity_id) then raise exception 'Không tìm thấy yêu cầu chờ duyệt' using errcode = 'P0002'; end if;
  if a.requested_by = auth.uid() and not app.has_role('system_admin') then raise exception 'Người yêu cầu không được tự phê duyệt' using errcode = '42501'; end if;
  if p_decision = 'reject' and nullif(trim(coalesce(p_comment, '')), '') is null then raise exception 'Cần nhập lý do từ chối' using errcode = '22023'; end if;
  select * into o from public.opportunities where id = a.opportunity_id;
  if p_decision = 'approve' then
    if a.fingerprint is distinct from app.opp_fingerprint(a.opportunity_id) then raise exception 'Điều kiện thương mại đã thay đổi kể từ khi yêu cầu — hãy tạo yêu cầu phê duyệt mới' using errcode = '22023'; end if;
    if a.level >= 2 and not app.has_role('system_admin') then raise exception 'Cấp phê duyệt này cần quản trị hệ thống' using errcode = '42501'; end if;
    if a.level < a.levels_required then
      update public.opportunity_approvals set level = a.level + 1, comment = coalesce(nullif(trim(coalesce(p_comment, '')), ''), comment) where id = p_id;
      perform app.notify_permission(v_org, 'opportunities.approve', 'opp_approval', 'Yêu cầu phê duyệt cấp ' || (a.level + 1) || ' cơ hội ' || o.code, '/co-hoi/' || o.id::text || '?tab=phe-duyet');
    else
      update public.opportunity_approvals set status = 'approved', decided_by = auth.uid(), decided_at = now(), comment = nullif(trim(coalesce(p_comment, '')), '') where id = p_id;
    end if;
  else
    update public.opportunity_approvals set status = 'rejected', decided_by = auth.uid(), decided_at = now(), comment = trim(p_comment) where id = p_id;
  end if;
  if a.requested_by is not null and a.requested_by <> auth.uid() then
    perform app.notify_direct(v_org, a.requested_by, 'opp_approval', 'Yêu cầu phê duyệt cơ hội ' || o.code || ': ' || case p_decision when 'approve' then 'đã được xử lý' else 'bị từ chối' end, '/co-hoi/' || o.id::text || '?tab=phe-duyet');
  end if;
  perform app.write_audit(v_org, 'opportunity.approval_decision', 'opportunity', a.opportunity_id, jsonb_build_object('kind', a.kind, 'decision', p_decision, 'level', a.level, 'comment', nullif(trim(coalesce(p_comment, '')), '')));
end $$;
create or replace function public.cancel_opportunity_approval(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); a public.opportunity_approvals;
begin
  select * into a from public.opportunity_approvals where id = p_id and org_id = v_org and status = 'pending' for update;
  if not found or not app.can_see_opp(a.opportunity_id) then raise exception 'Không tìm thấy yêu cầu chờ duyệt' using errcode = 'P0002'; end if;
  if a.requested_by is distinct from auth.uid() and not app.has_permission('opportunities.approve') then raise exception 'Chỉ người yêu cầu hoặc người duyệt được hủy' using errcode = '42501'; end if;
  update public.opportunity_approvals set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Tương tác của cơ hội (gọi / email / họp) — dùng chung bảng tương tác với khách hàng / liên hệ
-- ---------------------------------------------------------------------
create or replace function public.log_opportunity_activity(p_opp uuid, p_kind text, p_summary text, p_occurred_at timestamptz default null, p_direction text default null,
  p_result text default null, p_follow_up date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities; v_id uuid;
begin
  o := app.opp_lock(p_opp, null, true);
  if p_kind not in ('call', 'email', 'meeting', 'care', 'complaint', 'other', 'message', 'appointment', 'feedback') then raise exception 'Loại tương tác không hợp lệ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_summary, '')), '') is null then raise exception 'Nhập nội dung tương tác' using errcode = '22023'; end if;
  if p_direction is not null and p_direction not in ('inbound', 'outbound') then raise exception 'Chiều tương tác không hợp lệ' using errcode = '22023'; end if;
  if p_result is not null and p_result not in ('responded', 'no_answer', 'positive', 'neutral', 'negative', 'follow_up') then raise exception 'Kết quả không hợp lệ' using errcode = '22023'; end if;
  if p_occurred_at is not null and p_occurred_at > now() + interval '1 day' then raise exception 'Thời điểm tương tác không được ở tương lai' using errcode = '22023'; end if;
  insert into public.account_activities (org_id, account_id, contact_id, opportunity_id, kind, summary, occurred_at, direction, result, follow_up_date)
  values (v_org, o.account_id, o.contact_id, p_opp, p_kind, trim(p_summary), coalesce(p_occurred_at, now()), p_direction, p_result, p_follow_up) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Cấu hình: điểm sức khỏe / ngưỡng / phê duyệt, pipeline, giai đoạn
-- ---------------------------------------------------------------------
create or replace function public.save_opportunity_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); k text; v_sum numeric := 0; w jsonb := p -> 'health_weights'; t jsonb := p -> 'health_thresholds'; d jsonb := p -> 'discount_levels';
begin
  if v_org is null or not app.has_permission('opportunities.pipeline_config') then raise exception 'Bạn không có quyền cấu hình' using errcode = '42501'; end if;
  foreach k in array array['activity', 'stage_age', 'close_date', 'next_step', 'decision_maker', 'budget', 'need', 'checklist', 'quote', 'response', 'slip', 'competitor', 'approval', 'finance'] loop
    if (w ->> k) is null or (w ->> k)::numeric < 0 or (w ->> k)::numeric > 100 then raise exception 'Trọng số "%" phải từ 0 đến 100', k using errcode = '22023'; end if;
    v_sum := v_sum + (w ->> k)::numeric;
  end loop;
  if v_sum <= 0 then raise exception 'Tổng trọng số phải lớn hơn 0' using errcode = '22023'; end if;
  if not ((t ->> 'healthy')::numeric > (t ->> 'progressing')::numeric and (t ->> 'progressing')::numeric > (t ->> 'watch')::numeric and (t ->> 'watch')::numeric > (t ->> 'risk')::numeric and (t ->> 'risk')::numeric >= 0 and (t ->> 'healthy')::numeric <= 100) then
    raise exception 'Ngưỡng phải giảm dần: Khỏe mạnh > Đang tiến triển > Cần theo dõi > Có rủi ro ≥ 0' using errcode = '22023'; end if;
  if jsonb_typeof(d) <> 'array' then raise exception 'Cấu hình chiết khấu không hợp lệ' using errcode = '22023'; end if;
  insert into public.opportunity_settings (org_id, health_weights, health_thresholds, stale_days, near_close_days, discount_levels, min_margin_pct, big_deal_value, updated_by)
  values (v_org, w, t, (p ->> 'stale_days')::int, (p ->> 'near_close_days')::int, d, (p ->> 'min_margin_pct')::numeric, (p ->> 'big_deal_value')::numeric, auth.uid())
  on conflict (org_id) do update set health_weights = excluded.health_weights, health_thresholds = excluded.health_thresholds, stale_days = excluded.stale_days, near_close_days = excluded.near_close_days,
    discount_levels = excluded.discount_levels, min_margin_pct = excluded.min_margin_pct, big_deal_value = excluded.big_deal_value, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'opportunity.settings', 'opportunity_settings', null, jsonb_build_object('thresholds', t, 'min_margin_pct', p ->> 'min_margin_pct'));
end $$;

create or replace function public.save_pipeline(p_id uuid, p_name text, p_kind text default 'general', p_description text default null, p_active boolean default true, p_clone_from uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid := p_id; s public.pipeline_stages;
begin
  if v_org is null or not app.has_permission('opportunities.pipeline_config') then raise exception 'Bạn không có quyền cấu hình quy trình' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên quy trình' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.sales_pipelines (org_id, name, kind, description, position) values (v_org, trim(p_name), coalesce(p_kind, 'general'), nullif(trim(coalesce(p_description, '')), ''), (select coalesce(max(position), 0) + 1 from public.sales_pipelines where org_id = v_org)) returning id into v_id;
    for s in select * from public.pipeline_stages where pipeline_id = coalesce(p_clone_from, (select id from public.sales_pipelines where org_id = v_org and is_default)) order by position loop
      insert into public.pipeline_stages (org_id, pipeline_id, name, color, position, kind, base_stage, default_probability, expected_days, forecast_category, required_fields, checklist, entry_perm, allowed_from, requires_approval, expects_quote, playbook, automation)
      values (v_org, v_id, s.name, s.color, s.position, s.kind, s.base_stage, s.default_probability, s.expected_days, s.forecast_category, s.required_fields, s.checklist, s.entry_perm, null, s.requires_approval, s.expects_quote, s.playbook, s.automation);
    end loop;
  else
    update public.sales_pipelines set name = trim(p_name), kind = coalesce(p_kind, kind), description = nullif(trim(coalesce(p_description, '')), ''), is_active = coalesce(p_active, is_active), updated_at = now() where id = p_id and org_id = v_org;
    if not found then raise exception 'Không tìm thấy quy trình' using errcode = 'P0002'; end if;
    if p_active is false and exists (select 1 from public.sales_pipelines where id = p_id and is_default) then raise exception 'Không ngưng quy trình mặc định' using errcode = '22023'; end if;
  end if;
  perform app.write_audit(v_org, 'opportunity.pipeline', 'sales_pipeline', v_id, jsonb_build_object('name', trim(p_name)));
  return v_id;
end $$;

create or replace function public.save_pipeline_stage(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid := p_id; s public.pipeline_stages; v_pipe uuid; v_req text[]; v_k text;
begin
  if v_org is null or not app.has_permission('opportunities.pipeline_config') then raise exception 'Bạn không có quyền cấu hình giai đoạn' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p ->> 'name', '')), '') is null then raise exception 'Nhập tên giai đoạn' using errcode = '22023'; end if;
  v_req := array(select x from jsonb_array_elements_text(coalesce(p -> 'required_fields', '[]'::jsonb)) x);
  foreach v_k in array v_req loop
    if v_k not in ('contact_id', 'expected_close_date', 'next_step', 'needs', 'budget_verified', 'need_verified', 'decision_maker', 'has_products', 'has_quote', 'quote_accepted') then raise exception 'Trường bắt buộc "%" không hợp lệ', v_k using errcode = '22023'; end if;
  end loop;
  if coalesce((p ->> 'default_probability')::numeric, 0) not between 0 and 100 then raise exception 'Xác suất mặc định phải từ 0 đến 100' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p -> 'checklist', '[]'::jsonb)) <> 'array' then raise exception 'Checklist không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    v_pipe := (p ->> 'pipeline_id')::uuid;
    if not exists (select 1 from public.sales_pipelines where id = v_pipe and org_id = v_org) then raise exception 'Không tìm thấy quy trình' using errcode = 'P0002'; end if;
    if coalesce(p ->> 'kind', 'open') = 'open' and coalesce(p ->> 'base_stage', '') not in ('needs_analysis', 'presentation', 'negotiation') then raise exception 'Chọn nhóm giai đoạn gốc hợp lệ' using errcode = '22023'; end if;
    insert into public.pipeline_stages (org_id, pipeline_id, name, color, position, kind, base_stage, default_probability, expected_days, forecast_category, required_fields, checklist, entry_perm, requires_approval, expects_quote, playbook, automation)
    values (v_org, v_pipe, trim(p ->> 'name'), coalesce(p ->> 'color', '#8a8f98'), coalesce((p ->> 'position')::int, (select coalesce(max(position), 0) + 1 from public.pipeline_stages where pipeline_id = v_pipe)),
      coalesce(p ->> 'kind', 'open'), (case coalesce(p ->> 'kind', 'open') when 'won' then 'won' when 'lost' then 'lost' when 'hold' then 'on_hold' else p ->> 'base_stage' end)::public.opportunity_stage,
      coalesce((p ->> 'default_probability')::numeric, 20), nullif(p ->> 'expected_days', '')::int, coalesce(nullif(p ->> 'forecast_category', '')::public.opportunity_forecast, 'pipeline'), v_req, coalesce(p -> 'checklist', '[]'::jsonb),
      nullif(p ->> 'entry_perm', ''), coalesce((p ->> 'requires_approval')::boolean, false), coalesce((p ->> 'expects_quote')::boolean, false), coalesce(p -> 'playbook', '{}'::jsonb), nullif(p ->> 'automation', '')) returning id into v_id;
  else
    select * into s from public.pipeline_stages where id = p_id and org_id = v_org;
    if not found then raise exception 'Không tìm thấy giai đoạn' using errcode = 'P0002'; end if;
    update public.pipeline_stages set name = trim(p ->> 'name'), color = coalesce(p ->> 'color', color), position = coalesce((p ->> 'position')::int, position), default_probability = coalesce((p ->> 'default_probability')::numeric, default_probability),
      expected_days = case when p ? 'expected_days' then nullif(p ->> 'expected_days', '')::int else expected_days end, forecast_category = coalesce(nullif(p ->> 'forecast_category', '')::public.opportunity_forecast, forecast_category),
      required_fields = case when p ? 'required_fields' then v_req else required_fields end, checklist = coalesce(p -> 'checklist', checklist), entry_perm = case when p ? 'entry_perm' then nullif(p ->> 'entry_perm', '') else entry_perm end,
      requires_approval = coalesce((p ->> 'requires_approval')::boolean, requires_approval), expects_quote = coalesce((p ->> 'expects_quote')::boolean, expects_quote), playbook = coalesce(p -> 'playbook', playbook),
      automation = case when p ? 'automation' then nullif(p ->> 'automation', '') else automation end, is_active = coalesce((p ->> 'is_active')::boolean, is_active), updated_at = now() where id = p_id;
  end if;
  perform app.write_audit(v_org, 'opportunity.stage_config', 'pipeline_stage', v_id, jsonb_build_object('name', p ->> 'name'));
  return v_id;
end $$;
create or replace function public.delete_pipeline_stage(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); s public.pipeline_stages;
begin
  if v_org is null or not app.has_permission('opportunities.pipeline_config') then raise exception 'Bạn không có quyền cấu hình giai đoạn' using errcode = '42501'; end if;
  select * into s from public.pipeline_stages where id = p_id and org_id = v_org;
  if not found then raise exception 'Không tìm thấy giai đoạn' using errcode = 'P0002'; end if;
  if s.kind in ('won', 'lost') then raise exception 'Không xóa giai đoạn Thắng / Thua — chỉ ngưng sử dụng' using errcode = '22023'; end if;
  if exists (select 1 from public.opportunities where stage_id = p_id) then raise exception 'Đang có cơ hội ở giai đoạn này — chuyển cơ hội đi hoặc chỉ ngưng sử dụng giai đoạn' using errcode = '22023'; end if;
  delete from public.pipeline_stages where id = p_id;
end $$;
create or replace function public.save_opportunity_view(p_name text, p_params text, p_shared boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên góc nhìn' using errcode = '22023'; end if;
  if coalesce(p_shared, false) and not app.can_crm(true) then raise exception 'Chỉ người quản lý CRM mới lưu góc nhìn dùng chung' using errcode = '42501'; end if;
  insert into public.saved_views (org_id, user_id, scope, name, params, shared) values (app.current_org_id(), auth.uid(), 'opportunity', trim(p_name), coalesce(p_params, ''), coalesce(p_shared, false))
  on conflict (user_id, scope, name) do update set params = excluded.params, shared = excluded.shared returning id into v_id;
  return v_id;
end $$;
create or replace function public.log_opportunity_export(p_count int, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('crm.export') then raise exception 'Bạn không có quyền xuất dữ liệu' using errcode = '42501'; end if;
  perform app.write_audit(app.current_org_id(), 'opportunity.export', 'opportunity', null, jsonb_build_object('count', p_count, 'note', left(coalesce(p_note, ''), 300)));
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['save_opportunity', 'move_opportunity_stage', 'reopen_opportunity', 'set_opportunity_stage', 'move_opportunities',
    'assign_opportunities', 'archive_opportunities', 'restore_opportunities', 'label_opportunities', 'save_opportunity_line', 'delete_opportunity_line', 'save_opportunity_cost', 'delete_opportunity_cost', 'save_opportunity_member',
    'remove_opportunity_member', 'save_opportunity_competitor', 'delete_opportunity_competitor', 'set_checklist_item', 'add_checklist_item', 'request_opportunity_approval', 'decide_opportunity_approval', 'cancel_opportunity_approval',
    'log_opportunity_activity', 'save_opportunity_settings', 'save_pipeline', 'save_pipeline_stage', 'delete_pipeline_stage', 'save_opportunity_view', 'log_opportunity_export']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
