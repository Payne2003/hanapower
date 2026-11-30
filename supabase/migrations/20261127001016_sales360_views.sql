-- =====================================================================
-- 1016 · Chế độ xem đã lưu dùng chung cho Báo giá / Hợp đồng / Đơn hàng / Báo cáo
-- =====================================================================
alter table public.saved_views drop constraint saved_views_scope_check;
alter table public.saved_views add constraint saved_views_scope_check check (scope in ('project', 'finance', 'account', 'contact', 'opportunity', 'quote', 'contract', 'order', 'report'));

create or replace function public.save_sales_view(p_scope text, p_name text, p_params text, p_shared boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_scope not in ('quote', 'contract', 'order', 'report') then raise exception 'Loại góc nhìn không hợp lệ' using errcode = '22023'; end if;
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên góc nhìn' using errcode = '22023'; end if;
  if coalesce(p_shared, false) and not app.can_crm(true) then raise exception 'Chỉ người quản lý mới lưu góc nhìn dùng chung' using errcode = '42501'; end if;
  insert into public.saved_views (org_id, user_id, scope, name, params, shared) values (app.current_org_id(), auth.uid(), p_scope, trim(p_name), coalesce(p_params, ''), coalesce(p_shared, false))
  on conflict (user_id, scope, name) do update set params = excluded.params, shared = excluded.shared returning id into v_id;
  return v_id;
end $$;
revoke all on function public.save_sales_view(text, text, text, boolean) from public, anon;
grant execute on function public.save_sales_view(text, text, text, boolean) to authenticated, service_role;

create or replace function public.log_sales_export(p_module text, p_count int, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_module not in ('quote', 'contract', 'order', 'report') then raise exception 'Loại dữ liệu không hợp lệ' using errcode = '22023'; end if;
  if app.current_org_id() is null or not app.has_permission('crm.export') then raise exception 'Bạn không có quyền xuất dữ liệu' using errcode = '42501'; end if;
  perform app.write_audit(app.current_org_id(), p_module || '.export', p_module, null, jsonb_build_object('count', p_count, 'note', left(coalesce(p_note, ''), 300)));
end $$;
revoke all on function public.log_sales_export(text, int, text) from public, anon;
grant execute on function public.log_sales_export(text, int, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Cấu hình bán hàng (ngưỡng phê duyệt báo giá nhiều cấp, hạn cảnh báo…)
-- ---------------------------------------------------------------------
create or replace function public.save_sales_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); lv jsonb; v_prev int := 0; v_levels jsonb := p -> 'quote_approval'; v_days int[]; k text;
begin
  if v_org is null or not app.has_permission('sales.config') then raise exception 'Bạn không có quyền cấu hình bán hàng' using errcode = '42501'; end if;
  if jsonb_typeof(v_levels) <> 'array' or jsonb_array_length(v_levels) not between 1 and 6 then raise exception 'Cần từ 1 đến 6 cấp phê duyệt' using errcode = '22023'; end if;
  for lv in select * from jsonb_array_elements(v_levels) loop
    if (lv ->> 'level')::int <= v_prev then raise exception 'Các cấp phê duyệt phải tăng dần' using errcode = '22023'; end if;
    v_prev := (lv ->> 'level')::int;
    if (lv ->> 'perm') not in ('quotes.approve_l1', 'quotes.approve_l2', 'quotes.approve_finance', 'quotes.approve_exec') then raise exception 'Quyền duyệt của cấp % không hợp lệ', v_prev using errcode = '22023'; end if;
    for k in select jsonb_object_keys(lv) loop
      if k not in ('level', 'perm', 'label', 'always', 'discount_above', 'margin_below', 'total_above', 'revisions_above', 'special_payment') then raise exception 'Tham số "%" không hợp lệ', k using errcode = '22023'; end if;
    end loop;
    if lv ? 'discount_above' and ((lv ->> 'discount_above')::numeric < 0 or (lv ->> 'discount_above')::numeric > 100) then raise exception 'Ngưỡng chiết khấu phải từ 0 đến 100%%' using errcode = '22023'; end if;
    if lv ? 'margin_below' and ((lv ->> 'margin_below')::numeric < 0 or (lv ->> 'margin_below')::numeric > 100) then raise exception 'Ngưỡng biên lợi nhuận phải từ 0 đến 100%%' using errcode = '22023'; end if;
    if lv ? 'total_above' and (lv ->> 'total_above')::numeric < 0 then raise exception 'Ngưỡng giá trị không được âm' using errcode = '22023'; end if;
  end loop;
  v_days := array(select (x)::int from jsonb_array_elements_text(coalesce(p -> 'contract_expiry_days', '[7,30,60,90]'::jsonb)) x);
  if coalesce(array_length(v_days, 1), 0) not between 1 and 6 or exists (select 1 from unnest(v_days) d where d < 1 or d > 365) then raise exception 'Ngưỡng nhắc hợp đồng sắp hết hạn: 1–6 mốc, mỗi mốc 1–365 ngày' using errcode = '22023'; end if;
  insert into public.sales_settings (org_id, quote_approval, standard_free_revisions, quote_expiry_warn_days, contract_expiry_days, deposit_percent_default, updated_by)
  values (v_org, v_levels, coalesce((p ->> 'free_revisions')::int, 2), coalesce((p ->> 'quote_expiry_warn_days')::int, 7), v_days, coalesce((p ->> 'deposit_percent_default')::numeric, 30), auth.uid())
  on conflict (org_id) do update set quote_approval = excluded.quote_approval, standard_free_revisions = excluded.standard_free_revisions, quote_expiry_warn_days = excluded.quote_expiry_warn_days,
    contract_expiry_days = excluded.contract_expiry_days, deposit_percent_default = excluded.deposit_percent_default, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'sales.settings', 'sales_settings', null, jsonb_build_object('levels', jsonb_array_length(v_levels), 'warn_days', p ->> 'quote_expiry_warn_days'));
end $$;
revoke all on function public.save_sales_settings(jsonb) from public, anon;
grant execute on function public.save_sales_settings(jsonb) to authenticated, service_role;
