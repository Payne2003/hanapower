-- =====================================================================
-- 1002 · Cơ hội → Sales Pipeline 360 (trigger, dữ liệu cũ, phạm vi truy cập / RLS, cổng phê duyệt)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Phạm vi truy cập: xem toàn bộ / người phụ trách / thành viên Deal Room / chủ khách hàng
-- ---------------------------------------------------------------------
create or replace function app.can_see_opp(p_opp uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_crm(false) and exists (
    select 1 from public.opportunities o where o.id = p_opp and o.org_id = app.current_org_id() and o.deleted_at is null
      and (app.has_permission('crm.view_all') or o.owner_id = auth.uid()
           or exists (select 1 from public.opportunity_members m where m.opportunity_id = o.id and m.user_id = auth.uid())
           or exists (select 1 from public.accounts a where a.id = o.account_id and a.owner_id = auth.uid())))
$$;
drop policy opportunities_sel on public.opportunities;
create policy opportunities_sel on public.opportunities for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false)
         and ((select app.has_permission('crm.view_all')) or owner_id = auth.uid()
              or exists (select 1 from public.opportunity_members m where m.opportunity_id = opportunities.id and m.user_id = auth.uid())
              or exists (select 1 from public.accounts a where a.id = opportunities.account_id)));

-- ---------------------------------------------------------------------
-- 2. Trigger đồng bộ giai đoạn (cũ ↔ cấu hình), mã, lịch sử, thay đổi giá trị, phiên bản
-- ---------------------------------------------------------------------
create or replace function app.trg_opp_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.pipeline_stages; v_today date := app.today();
begin
  if tg_op = 'INSERT' then
    if new.code is null or trim(new.code) = '' then new.code := 'OP' || lpad(app.next_no(new.org_id, 'opportunity')::text, 4, '0'); end if;
    if new.pipeline_id is null then new.pipeline_id := app.ensure_pipeline(new.org_id); end if;
    if new.stage_id is null then
      select * into s from public.pipeline_stages where pipeline_id = new.pipeline_id and base_stage = new.stage and is_active order by position limit 1;
      if not found then select * into s from public.pipeline_stages where pipeline_id = new.pipeline_id and kind = 'open' and is_active order by position limit 1; end if;
    else select * into s from public.pipeline_stages where id = new.stage_id; end if;
    new.stage_id := s.id; new.stage := s.base_stage; new.stage_changed_at := now();
    if s.kind = 'won' then new.closed_on := coalesce(new.closed_on, v_today); end if;
    return new;
  end if;
  new.version := old.version + 1;
  if new.stage_id is distinct from old.stage_id then
    select * into s from public.pipeline_stages where id = new.stage_id;
    new.stage := s.base_stage;
  elsif new.stage is distinct from old.stage then
    select * into s from public.pipeline_stages where pipeline_id = new.pipeline_id and base_stage = new.stage and is_active
      order by abs(default_probability - new.win_probability), position limit 1;
    if found then new.stage_id := s.id; end if;
  end if;
  if new.stage_id is distinct from old.stage_id then
    new.stage_changed_at := now();
    select * into s from public.pipeline_stages where id = new.stage_id;
    if s.kind in ('won', 'lost') then new.closed_on := coalesce(new.closed_on, v_today); else new.closed_on := null; end if;
  end if;
  return new;
end $$;
create trigger opportunities_before before insert or update on public.opportunities for each row execute function app.trg_opp_before();

create or replace function app.trg_opp_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.pipeline_stages; v_old jsonb; v_new jsonb; v_diff jsonb := '{}'::jsonb; k text; f text;
begin
  if tg_op = 'INSERT' then
    insert into public.opportunity_stage_history (org_id, opportunity_id, from_stage_id, to_stage_id, from_base, to_base, from_probability, to_probability, note)
    values (new.org_id, new.id, null, new.stage_id, null, new.stage, null, new.win_probability, 'Tạo cơ hội');
    select * into s from public.pipeline_stages where id = new.stage_id;
    insert into public.opportunity_checklist_items (org_id, opportunity_id, stage_id, key, label, required)
      select new.org_id, new.id, s.id, c ->> 'key', c ->> 'label', coalesce((c ->> 'required')::boolean, false) from jsonb_array_elements(s.checklist) c on conflict do nothing;
    perform app.write_audit(new.org_id, 'opportunity.create', 'opportunity', new.id, jsonb_build_object('code', new.code, 'name', new.name));
    return null;
  end if;
  if new.stage_id is distinct from old.stage_id then
    insert into public.opportunity_stage_history (org_id, opportunity_id, from_stage_id, to_stage_id, from_base, to_base, from_probability, to_probability, days_in_prev)
    values (new.org_id, new.id, old.stage_id, new.stage_id, old.stage, new.stage, old.win_probability, new.win_probability, greatest(0, (new.stage_changed_at::date - old.stage_changed_at::date)));
    select * into s from public.pipeline_stages where id = new.stage_id;
    insert into public.opportunity_checklist_items (org_id, opportunity_id, stage_id, key, label, required)
      select new.org_id, new.id, s.id, c ->> 'key', c ->> 'label', coalesce((c ->> 'required')::boolean, false) from jsonb_array_elements(s.checklist) c on conflict do nothing;
  end if;
  foreach f in array array['expected_revenue', 'win_probability', 'expected_close_date', 'forecast', 'owner_id'] loop
    if to_jsonb(new) -> f is distinct from to_jsonb(old) -> f then
      insert into public.opportunity_changes (org_id, opportunity_id, field, old_value, new_value) values (new.org_id, new.id, f, to_jsonb(old) ->> f, to_jsonb(new) ->> f);
    end if;
  end loop;
  -- nhật ký chi tiết: bỏ qua trường do chính luồng đổi giai đoạn ghi (đã có nhật ký riêng và bảng lịch sử giai đoạn)
  v_old := to_jsonb(old); v_new := to_jsonb(new);
  for k in select jsonb_object_keys(v_new) loop
    if k not in ('updated_at', 'version', 'stage', 'stage_id', 'stage_changed_at', 'win_probability', 'forecast', 'lost_reason', 'closed_on') and v_old -> k is distinct from v_new -> k then
      v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
    end if;
  end loop;
  if v_diff <> '{}'::jsonb then
    perform app.write_audit(new.org_id, case when v_diff ? 'deleted_at' then (case when new.deleted_at is null then 'opportunity.restore' else 'opportunity.archive' end)
      when v_diff ? 'owner_id' then 'opportunity.owner_change' when v_diff ? 'expected_revenue' then 'opportunity.value_change' when v_diff ? 'expected_close_date' then 'opportunity.close_date_change' else 'opportunity.update' end,
      'opportunity', new.id, jsonb_build_object('changes', v_diff));
  end if;
  return null;
end $$;
create trigger opportunities_after after insert or update on public.opportunities for each row execute function app.trg_opp_after();
revoke all on function app.trg_opp_before(), app.trg_opp_after(), app.can_see_opp(uuid) from public, anon;
grant execute on function app.can_see_opp(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Dữ liệu cũ: pipeline mặc định, mã OP…, giai đoạn cấu hình, lịch sử khởi tạo
-- ---------------------------------------------------------------------
select app.ensure_pipeline(id) from public.organizations;
do $$ declare r record; begin
  for r in select id, org_id from public.opportunities order by created_at, id loop
    update public.opportunities set code = 'OP' || lpad(app.next_no(r.org_id, 'opportunity')::text, 4, '0') where id = r.id;
  end loop;
end $$;
-- gán pipeline + giai đoạn tương ứng với giai đoạn gốc (xác suất cũ giữ nguyên; chọn giai đoạn gần xác suất nhất)
update public.opportunities o set pipeline_id = p.id from public.sales_pipelines p where p.org_id = o.org_id and p.is_default and o.pipeline_id is null;
update public.opportunities o set stage_id = (
    select s.id from public.pipeline_stages s where s.pipeline_id = o.pipeline_id and s.base_stage = o.stage order by abs(s.default_probability - o.win_probability), s.position limit 1),
  stage_changed_at = o.updated_at, closed_on = case when o.stage in ('won', 'lost') then o.updated_at::date end
  where o.stage_id is null;
alter table public.opportunities alter column code set not null, alter column pipeline_id set not null, alter column stage_id set not null;
alter table public.opportunities add constraint opportunities_org_code_key unique (org_id, code);
insert into public.opportunity_stage_history (org_id, opportunity_id, from_stage_id, to_stage_id, from_base, to_base, from_probability, to_probability, note, changed_by, changed_at)
  select o.org_id, o.id, null, o.stage_id, null, o.stage, null, o.win_probability, 'Khởi tạo từ dữ liệu cũ', o.created_by, o.created_at from public.opportunities o;
insert into public.opportunity_checklist_items (org_id, opportunity_id, stage_id, key, label, required)
  select o.org_id, o.id, s.id, c ->> 'key', c ->> 'label', coalesce((c ->> 'required')::boolean, false) from public.opportunities o join public.pipeline_stages s on s.id = o.stage_id, jsonb_array_elements(s.checklist) c on conflict do nothing;
update public.opportunities set owner_id = owner_id where false;

create index if not exists opportunities_org_stage_idx on public.opportunities(org_id, stage_id) where deleted_at is null;
create index if not exists opportunities_org_owner_idx on public.opportunities(org_id, owner_id) where deleted_at is null;
create index if not exists opportunities_org_close_idx on public.opportunities(org_id, expected_close_date) where deleted_at is null;
create index if not exists opportunities_org_created_idx on public.opportunities(org_id, created_at desc) where deleted_at is null;
create index if not exists opportunities_account_idx on public.opportunities(account_id) where deleted_at is null;
create index if not exists opportunities_name_idx on public.opportunities(org_id, (app.norm_name(name))) where deleted_at is null;

-- ---------------------------------------------------------------------
-- 4. Báo giá: bản chụp điều kiện thương mại khi phát hành, khóa dòng sau khi phát hành
-- ---------------------------------------------------------------------
create or replace function app.trg_quote_snapshot() returns trigger language plpgsql security definer set search_path = '' as $$
declare o public.opportunities%rowtype;
begin
  if new.status is distinct from old.status then
    if new.status = 'sent' then
      select * into o from public.opportunities where id = new.opportunity_id;
      new.sent_at := now();
      new.terms_snapshot := jsonb_build_object('issued_at', now(), 'price_book_id', o.price_book_id, 'payment_terms', o.payment_terms, 'commercial_terms', o.commercial_terms,
        'subtotal', new.subtotal, 'tax', new.tax_amount, 'total', new.total, 'currency', 'VND', 'lines', (select count(*) from public.quote_items where quote_id = new.id),
        'price_book_version', (select version from public.price_books where id = o.price_book_id));
    elsif new.status in ('accepted', 'rejected') then
      new.customer_response := new.status; new.customer_response_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger quotes_snapshot before update on public.quotes for each row execute function app.trg_quote_snapshot();
create or replace function app.trg_quote_items_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status public.quote_status; v_q uuid := coalesce(new.quote_id, old.quote_id);
begin
  if auth.uid() is null then return coalesce(new, old); end if; -- thao tác hệ thống / nạp dữ liệu (không có người dùng); người dùng luôn bị chặn
  select status into v_status from public.quotes where id = v_q;
  if found and v_status <> 'draft' then raise exception 'Báo giá đã phát hành — nội dung và giá được giữ nguyên, hãy tạo phiên bản mới' using errcode = '22023'; end if;
  return coalesce(new, old);
end $$;
create trigger quote_items_guard before insert or update or delete on public.quote_items for each row execute function app.trg_quote_items_guard();
revoke all on function app.trg_quote_snapshot(), app.trg_quote_items_guard() from public, anon;

-- ---------------------------------------------------------------------
-- 5. Báo giá có chiết khấu (bản chụp) — thay thế create_quote / refresh_quote_prices của 0960 (giữ chữ ký)
-- ---------------------------------------------------------------------
create or replace function public.create_quote(p_opportunity uuid, p_expiry date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities%rowtype; v_id uuid; v_code text; v_ver int; v_sub numeric; v_tot numeric;
        ac public.accounts%rowtype; ct public.contacts%rowtype;
begin
  select * into o from public.opportunities where id = p_opportunity and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_opp(o.id) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  if o.stage in ('won', 'lost') then raise exception 'Cơ hội đã đóng — không tạo báo giá được' using errcode = '22023'; end if;
  if not exists (select 1 from public.opportunity_products where opportunity_id = o.id and not is_optional) then
    raise exception 'Cơ hội chưa có sản phẩm / dịch vụ — thêm trước khi báo giá' using errcode = '22023';
  end if;
  if p_expiry is not null and p_expiry < app.today() then raise exception 'Ngày hết hạn báo giá phải từ hôm nay trở đi' using errcode = '22023'; end if;
  select * into ac from public.accounts where id = o.account_id;
  select * into ct from public.contacts where id = o.contact_id;
  select coalesce(max(version), 0) + 1 into v_ver from public.quotes where opportunity_id = o.id;
  v_code := 'BG' || lpad(app.next_no(v_org, 'quote')::text, 4, '0');
  select coalesce(sum(a.net + a.fee_amount), 0), coalesce(sum(a.total), 0) into v_sub, v_tot
  from public.opportunity_products l cross join lateral app.line_calc(l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent) a where l.opportunity_id = o.id and not l.is_optional;
  insert into public.quotes (org_id, code, opportunity_id, version, expiry_date, subtotal, tax_amount, total, recipient_name, billing_address, shipping_address, note)
  values (v_org, v_code, o.id, v_ver, p_expiry, v_sub, v_tot - v_sub, v_tot,
          nullif(trim(coalesce(ct.salutation, '') || ' ' || coalesce(ct.first_name, '') || ' ' || coalesce(ct.last_name, '')), ''),
          ac.billing_address, ac.shipping_address, nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;
  insert into public.quote_items (org_id, quote_id, position, description, unit, quantity, unit_price, fee_percent, tax_percent, amount, product_id, discount_percent)
  select v_org, v_id, row_number() over (order by position, created_at, id), description, unit, quantity, unit_price, fee_percent, tax_percent, total, product_id, discount_percent
  from public.opportunity_products where opportunity_id = o.id and not is_optional;
  perform app.write_audit(v_org, 'quote.create', 'quote', v_id, jsonb_build_object('code', v_code, 'total', v_tot, 'version', v_ver));
  return v_id;
end $$;
create or replace function public.refresh_quote_prices(p_quote uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); q public.quotes%rowtype; o public.opportunities%rowtype; i record; v_pc jsonb; v_n int := 0; v_sub numeric; v_tot numeric;
begin
  perform public.apply_due_price_changes();
  select * into q from public.quotes where id = p_quote and org_id = v_org and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy báo giá' using errcode = 'P0002'; end if;
  if q.status <> 'draft' then raise exception 'Chỉ báo giá nháp được cập nhật giá — báo giá đã gửi giữ nguyên giá đã chào' using errcode = '22023'; end if;
  select * into o from public.opportunities where id = q.opportunity_id;
  if o.price_book_id is null then raise exception 'Cơ hội chưa chọn bảng giá' using errcode = '22023'; end if;
  for i in select * from public.quote_items where quote_id = p_quote and product_id is not null loop
    v_pc := app.price_current(o.price_book_id, i.product_id, app.today());
    if v_pc is null then continue; end if;
    update public.quote_items set unit_price = (v_pc ->> 'unit_price')::numeric, fee_percent = (v_pc ->> 'fee_percent')::numeric, tax_percent = (v_pc ->> 'tax_percent')::numeric,
      amount = (app.line_calc((v_pc ->> 'unit_price')::numeric, i.quantity, i.discount_percent, (v_pc ->> 'fee_percent')::numeric, (v_pc ->> 'tax_percent')::numeric)).total where id = i.id; v_n := v_n + 1;
  end loop;
  select coalesce(sum(a.net + a.fee_amount), 0), coalesce(sum(a.total), 0) into v_sub, v_tot
  from public.quote_items it cross join lateral app.line_calc(it.unit_price, it.quantity, it.discount_percent, it.fee_percent, it.tax_percent) a where it.quote_id = p_quote;
  update public.quotes set subtotal = v_sub, tax_amount = v_tot - v_sub, total = v_tot where id = p_quote;
  perform app.write_audit(v_org, 'quote.refresh_prices', 'quote', p_quote, jsonb_build_object('lines', v_n, 'total', v_tot));
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- 6. Cổng phê duyệt (chiết khấu / giá dưới mức tối thiểu / biên lợi nhuận thấp) — dấu vân tay điều kiện thương mại để kích hoạt lại khi thay đổi
-- ---------------------------------------------------------------------
create or replace function app.opp_fingerprint(p_opp uuid) returns text
language sql stable security definer set search_path = '' as $$
  select md5(coalesce((select string_agg(concat_ws('|', l.id, l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent, l.unit_cost, l.is_optional), ';' order by l.id)
                        from public.opportunity_products l where l.opportunity_id = o.id), '') || '#' || coalesce(o.payment_terms, '') || '#' || coalesce(o.commercial_terms, ''))
  from public.opportunities o where o.id = p_opp
$$;
create or replace function app.opp_settings(p_org uuid) returns public.opportunity_settings
language sql stable security definer set search_path = '' as $$
  select coalesce((select s from public.opportunity_settings s where s.org_id = p_org), row(p_org, null, null, null, null, null, null, null, null, null, null)::public.opportunity_settings)
$$;
-- ngưỡng mặc định khi chưa có cấu hình: lấy giá trị default của cột
create or replace function app.opp_cfg(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'health_weights', coalesce((select health_weights from public.opportunity_settings where org_id = p_org), '{"activity":20,"stage_age":10,"close_date":10,"next_step":8,"decision_maker":10,"budget":8,"need":5,"checklist":8,"quote":6,"response":5,"slip":4,"competitor":2,"approval":2,"finance":2}'::jsonb),
    'health_thresholds', coalesce((select health_thresholds from public.opportunity_settings where org_id = p_org), '{"healthy":80,"progressing":60,"watch":40,"risk":20}'::jsonb),
    'stale_days', coalesce((select stale_days from public.opportunity_settings where org_id = p_org), 14), 'near_close_days', coalesce((select near_close_days from public.opportunity_settings where org_id = p_org), 7),
    'discount_levels', coalesce((select discount_levels from public.opportunity_settings where org_id = p_org), '[{"above":10,"level":1},{"above":25,"level":2}]'::jsonb),
    'min_margin_pct', coalesce((select min_margin_pct from public.opportunity_settings where org_id = p_org), 15), 'big_deal_value', coalesce((select big_deal_value from public.opportunity_settings where org_id = p_org), 500000000))
$$;
-- Trả về danh sách loại phê duyệt đang CẦN nhưng chưa có bản duyệt còn hiệu lực
create or replace function app.opp_needs(p_opp uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare o public.opportunities%rowtype; v_cfg jsonb; v_max numeric; v_fp text; v_needs text[] := '{}'; v_rev numeric; v_cost numeric; v_below boolean;
begin
  select * into o from public.opportunities where id = p_opp;
  if not found then return v_needs; end if;
  v_cfg := app.opp_cfg(o.org_id); v_fp := app.opp_fingerprint(p_opp);
  select coalesce(max(discount_percent), 0) into v_max from public.opportunity_products where opportunity_id = p_opp and not is_optional;
  if exists (select 1 from jsonb_array_elements(v_cfg -> 'discount_levels') d where v_max > (d ->> 'above')::numeric)
     and not exists (select 1 from public.opportunity_approvals a where a.opportunity_id = p_opp and a.kind = 'discount' and a.status = 'approved' and a.fingerprint = v_fp) then v_needs := v_needs || 'discount'::text; end if;
  select exists (select 1 from public.opportunity_products l join public.price_book_products pb on pb.price_book_id = o.price_book_id and pb.product_id = l.product_id
      where l.opportunity_id = p_opp and not l.is_optional and pb.min_unit_price is not null and round(l.unit_price * (1 - l.discount_percent / 100), 2) < pb.min_unit_price) into v_below;
  if v_below and not exists (select 1 from public.opportunity_approvals a where a.opportunity_id = p_opp and a.kind = 'below_min' and a.status = 'approved' and a.fingerprint = v_fp) then v_needs := v_needs || 'below_min'::text; end if;
  select coalesce(sum(a.net + a.fee_amount), 0), coalesce(sum(l.unit_cost * l.quantity), 0) into v_rev, v_cost
    from public.opportunity_products l cross join lateral app.line_calc(l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent) a where l.opportunity_id = p_opp and not l.is_optional;
  v_cost := v_cost + coalesce((select sum(amount) from public.opportunity_costs where opportunity_id = p_opp and basis = 'estimate'), 0);
  if v_cost > 0 and v_rev > 0 and (v_rev - v_cost) / v_rev * 100 < (v_cfg ->> 'min_margin_pct')::numeric
     and not exists (select 1 from public.opportunity_approvals a where a.opportunity_id = p_opp and a.kind = 'low_margin' and a.status = 'approved' and a.fingerprint = v_fp) then v_needs := v_needs || 'low_margin'::text; end if;
  return v_needs;
end $$;
create or replace function app.opp_gate(p_opp uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_needs text[] := app.opp_needs(p_opp);
begin
  if exists (select 1 from public.opportunity_approvals where opportunity_id = p_opp and status = 'pending') then return 'Đang có yêu cầu phê duyệt chờ xử lý — chờ người duyệt quyết định'; end if;
  if array_length(v_needs, 1) > 0 then
    return 'Cần phê duyệt trước: ' || array_to_string(array(select case n when 'discount' then 'chiết khấu' when 'below_min' then 'giá dưới mức tối thiểu' else 'biên lợi nhuận thấp' end from unnest(v_needs) n), ', ')
      || ' (tạo yêu cầu ở tab Phê duyệt; đổi điều kiện thương mại sau khi duyệt sẽ phải duyệt lại)';
  end if;
  return null;
end $$;
create or replace function app.trg_quote_gate() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_msg text;
begin
  if new.status = 'sent' and old.status is distinct from 'sent' then
    v_msg := app.opp_gate(new.opportunity_id);
    if v_msg is not null then raise exception '%', v_msg using errcode = '22023'; end if;
  end if;
  return new;
end $$;
create trigger quotes_gate before update on public.quotes for each row execute function app.trg_quote_gate();
create or replace function app.trg_contract_gate() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_msg text;
begin
  v_msg := app.opp_gate(new.opportunity_id);
  if v_msg is not null then raise exception '%', v_msg using errcode = '22023'; end if;
  return new;
end $$;
create trigger contracts_gate before insert on public.contracts for each row execute function app.trg_contract_gate();
revoke all on function app.opp_fingerprint(uuid), app.opp_settings(uuid), app.opp_cfg(uuid), app.opp_needs(uuid), app.opp_gate(uuid), app.trg_quote_gate(), app.trg_contract_gate() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. RLS các bảng mới (chỉ đọc; ghi qua RPC)
-- ---------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['sales_pipelines', 'pipeline_stages', 'opportunity_stage_history', 'opportunity_changes', 'opportunity_members', 'opportunity_competitors', 'opportunity_checklist_items', 'opportunity_approvals',
    'opportunity_costs', 'opportunity_settings', 'forecast_snapshots', 'forecast_snapshot_lines', 'forecast_adjustments', 'sales_targets', 'commission_rules', 'commission_records'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
create policy sales_pipelines_sel on public.sales_pipelines for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false));
create policy pipeline_stages_sel on public.pipeline_stages for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false));
do $$ declare t text; begin
  foreach t in array array['opportunity_stage_history', 'opportunity_changes', 'opportunity_members', 'opportunity_competitors', 'opportunity_checklist_items', 'opportunity_approvals'] loop
    execute format('create policy %I on public.%I for select to authenticated using (org_id = app.current_org_id() and app.can_see_opp(opportunity_id))', t || '_sel', t);
  end loop;
end $$;
create policy opportunity_costs_sel on public.opportunity_costs for select to authenticated using (org_id = app.current_org_id() and app.can_see_opp(opportunity_id) and app.has_permission('opportunities.view_cost'));
create policy opportunity_settings_sel on public.opportunity_settings for select to authenticated using (org_id = app.current_org_id() and app.can_crm(false));
create policy forecast_snapshots_sel on public.forecast_snapshots for select to authenticated using (org_id = app.current_org_id() and app.has_permission('opportunities.forecast_view'));
create policy forecast_snapshot_lines_sel on public.forecast_snapshot_lines for select to authenticated using (org_id = app.current_org_id() and app.has_permission('opportunities.forecast_view') and app.can_see_opp(opportunity_id));
create policy forecast_adjustments_sel on public.forecast_adjustments for select to authenticated using (org_id = app.current_org_id() and app.has_permission('opportunities.forecast_view'));
create policy sales_targets_sel on public.sales_targets for select to authenticated using (org_id = app.current_org_id() and (app.has_permission('opportunities.forecast_view') or (scope_type = 'user' and scope_id = auth.uid())));
create policy commission_rules_sel on public.commission_rules for select to authenticated using (org_id = app.current_org_id() and app.has_permission('opportunities.view_commission'));
create policy commission_records_sel on public.commission_records for select to authenticated
  using (org_id = app.current_org_id() and app.can_see_opp(opportunity_id) and (app.has_permission('opportunities.view_commission') or user_id = auth.uid()));

-- Kho tệp dùng chung: thêm cơ hội
drop policy crm_files_sel on public.crm_files;
create policy crm_files_sel on public.crm_files for select to authenticated
  using (org_id = app.current_org_id() and deleted_at is null and ((entity_type = 'contact' and app.can_see_contact(entity_id)) or (entity_type = 'account' and app.can_see_account(entity_id)) or (entity_type = 'opportunity' and app.can_see_opp(entity_id)))
         and (kind = 'avatar' or app.has_permission('crm.files')));
