-- =====================================================================
-- 1022 · Contract 360 (ghi): lập từ báo giá, soạn thảo, pháp chế, phê duyệt nhiều bước, chữ ký có bằng chứng, kích hoạt, phụ lục, nghĩa vụ,
--        nghiệm thu, thanh toán, tạm dừng / tranh chấp / chấm dứt, hoàn thành, thanh lý, gia hạn.
-- Không giả lập chữ ký số, không tự ký, không tự gửi ra ngoài. Mọi thao tác ghi nhật ký; kích hoạt / tạo trùng đều idempotent.
-- =====================================================================
alter table public.sales_settings add column strict_contract_activation boolean not null default false;
alter table public.contracts add column renewal_opp_id uuid;
alter table public.contracts add foreign key (org_id, renewal_opp_id) references public.opportunities(org_id, id) on delete set null (renewal_opp_id);
alter table public.tasks drop constraint tasks_related_type_check;
alter table public.tasks add constraint tasks_related_type_check check (related_type in ('lead', 'account', 'contact', 'opportunity', 'project', 'video', 'quote', 'contract', 'order'));

create or replace function app.contract_lock(p_id uuid, p_stamp timestamptz default null) returns public.contracts
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); c public.contracts;
begin
  select * into c from public.contracts where id = p_id and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_contract(p_id) then raise exception 'Không tìm thấy hợp đồng' using errcode = 'P0002'; end if;
  if p_stamp is not null and c.updated_at is distinct from p_stamp then raise exception 'Hợp đồng vừa được người khác cập nhật — hãy tải lại trang rồi thử lại' using errcode = '40001'; end if;
  return c;
end $$;
create or replace function app.contract_strict(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select strict_contract_activation from public.sales_settings where org_id = p_org), false)
$$;
revoke all on function app.contract_lock(uuid, timestamptz), app.contract_strict(uuid) from public, anon, authenticated;

-- Tổng dòng hợp đồng (công thức duy nhất app.line_calc)
create or replace function app.contract_recalc_items(p_id uuid) returns numeric language plpgsql security definer set search_path = '' as $$
declare v numeric;
begin
  update public.contract_items i set amount = (app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent)).total where i.contract_id = p_id;
  select coalesce(sum(amount), 0) into v from public.contract_items where contract_id = p_id;
  return v;
end $$;
revoke all on function app.contract_recalc_items(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Lập hợp đồng từ báo giá (thay bản cũ): kế thừa khách hàng, dòng, điều khoản, lịch thanh toán, thông tin pháp lý
-- ---------------------------------------------------------------------
create or replace function public.create_contract(p_quote uuid, p_effective date default null, p_expiry date default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); q public.quotes%rowtype; v_id uuid; v_code text; v_months int; v_block text[]; a public.accounts; o public.opportunities;
begin
  select * into q from public.quotes where id = p_quote and org_id = v_org and deleted_at is null;
  if not found then raise exception 'Không tìm thấy báo giá' using errcode = 'P0002'; end if;
  if q.status <> 'accepted' then raise exception 'Chỉ lập hợp đồng từ báo giá khách đã chấp nhận' using errcode = '22023'; end if;
  v_block := app.quote_blockers(q.id, 'contract');
  if array_length(v_block, 1) > 0 then raise exception 'Chưa thể lập hợp đồng: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  if p_effective is not null and p_expiry is not null and p_expiry < p_effective then raise exception 'Ngày hết hạn phải sau ngày hiệu lực' using errcode = '22023'; end if;
  if p_effective is not null and p_expiry is not null then v_months := greatest(1, round((p_expiry - p_effective) / 30.0)::int); end if;
  select * into o from public.opportunities where id = q.opportunity_id; select * into a from public.accounts where id = o.account_id;
  v_code := 'HD' || lpad(app.next_no(v_org, 'contract')::text, 4, '0');
  insert into public.contracts (org_id, code, opportunity_id, quote_id, effective_date, expiry_date, duration_months, initial_value, current_value, note, customer_legal_name, customer_tax_code, customer_address, customer_rep_name,
    scope_of_work, acceptance_criteria, payment_terms, delivery_days, revision_limit, deposit_required, deposit_percent, legal_stage, created_by)
  values (v_org, v_code, q.opportunity_id, q.id, p_effective, p_expiry, v_months, q.total, q.total, nullif(trim(coalesce(p_note, '')), ''), a.name, a.tax_code, coalesce(q.billing_address, a.billing_address), a.representative,
    q.scope_of_work, q.acceptance_criteria, q.payment_terms, q.delivery_days, q.revision_limit, exists (select 1 from public.quote_payment_lines l where l.quote_id = q.id and l.due_rule = 'on_signing'),
    (select percent from public.quote_payment_lines l where l.quote_id = q.id and l.due_rule = 'on_signing' order by position limit 1), 'draft', auth.uid())
  returning id into v_id;
  insert into public.contract_items (org_id, contract_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, amount, unit_cost, scope_note, video_spec, source_quote_item_id)
  select v_org, v_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, amount, unit_cost, scope_note, video_spec, id from public.quote_items where quote_id = q.id;
  insert into public.contract_payment_lines (org_id, contract_id, position, label, percent, amount, trigger, due_days)
  select v_org, v_id, position, label, percent, round(q.total * percent / 100, 2), case due_rule when 'on_acceptance' then 'on_acceptance' else due_rule end, due_days from public.quote_payment_lines where quote_id = q.id;
  perform app.write_audit(v_org, 'contract.create', 'contract', v_id, jsonb_build_object('code', v_code, 'value', q.total, 'quote', q.code, 'quote_version', q.version));
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Soạn thảo: thông tin pháp lý, điều khoản, dòng, lịch thanh toán (chỉ khi chưa gửi duyệt)
-- ---------------------------------------------------------------------
create or replace function public.save_contract(p_id uuid, p jsonb default '{}'::jsonb, p_items jsonb default null, p_payments jsonb default null, p_stamp timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id, p_stamp); l jsonb; v_pos int := 0; v_total numeric; v_pid uuid; v_desc text; v_unit text; v_price numeric; v_cost boolean := app.has_permission('contracts.view_cost'); v_olds jsonb; v_disc numeric; v_changed boolean := false;
  v_eff date; v_exp date; v_months int; v_new public.contracts;
begin
  if c.status <> 'draft' or c.legal_stage in ('approval', 'pending_signature', 'signed', 'effective') then raise exception 'Chỉ sửa được hợp đồng trước khi gửi duyệt — hợp đồng đã ký / có hiệu lực dùng phụ lục' using errcode = '22023'; end if;
  v_eff := case when p ? 'effective_date' then nullif(p ->> 'effective_date', '')::date else c.effective_date end; v_exp := case when p ? 'expiry_date' then nullif(p ->> 'expiry_date', '')::date else c.expiry_date end;
  if v_eff is not null and v_exp is not null and v_exp < v_eff then raise exception 'Ngày hết hạn phải sau ngày hiệu lực' using errcode = '22023'; end if;
  if v_eff is not null and v_exp is not null then v_months := greatest(1, round((v_exp - v_eff) / 30.0)::int); end if;
  update public.contracts set
    customer_legal_name = case when p ? 'customer_legal_name' then nullif(trim(p ->> 'customer_legal_name'), '') else customer_legal_name end, customer_tax_code = case when p ? 'customer_tax_code' then nullif(trim(p ->> 'customer_tax_code'), '') else customer_tax_code end,
    customer_address = case when p ? 'customer_address' then nullif(trim(p ->> 'customer_address'), '') else customer_address end, customer_rep_name = case when p ? 'customer_rep_name' then nullif(trim(p ->> 'customer_rep_name'), '') else customer_rep_name end,
    customer_rep_title = case when p ? 'customer_rep_title' then nullif(trim(p ->> 'customer_rep_title'), '') else customer_rep_title end, customer_authorized_by = case when p ? 'customer_authorized_by' then nullif(trim(p ->> 'customer_authorized_by'), '') else customer_authorized_by end,
    company_rep_title = case when p ? 'company_rep_title' then nullif(trim(p ->> 'company_rep_title'), '') else company_rep_title end, company_authorized_by = case when p ? 'company_authorized_by' then nullif(trim(p ->> 'company_authorized_by'), '') else company_authorized_by end,
    scope_of_work = case when p ? 'scope_of_work' then nullif(trim(p ->> 'scope_of_work'), '') else scope_of_work end, acceptance_criteria = case when p ? 'acceptance_criteria' then nullif(trim(p ->> 'acceptance_criteria'), '') else acceptance_criteria end,
    payment_terms = case when p ? 'payment_terms' then nullif(trim(p ->> 'payment_terms'), '') else payment_terms end, delivery_days = case when p ? 'delivery_days' then nullif(p ->> 'delivery_days', '')::int else delivery_days end,
    warranty_months = case when p ? 'warranty_months' then nullif(p ->> 'warranty_months', '')::int else warranty_months end, ip_terms = case when p ? 'ip_terms' then nullif(trim(p ->> 'ip_terms'), '') else ip_terms end,
    termination_terms = case when p ? 'termination_terms' then nullif(trim(p ->> 'termination_terms'), '') else termination_terms end, confidentiality_terms = case when p ? 'confidentiality_terms' then nullif(trim(p ->> 'confidentiality_terms'), '') else confidentiality_terms end,
    deposit_required = case when p ? 'deposit_required' then coalesce((p ->> 'deposit_required')::boolean, false) else deposit_required end, deposit_percent = case when p ? 'deposit_percent' then nullif(p ->> 'deposit_percent', '')::numeric else deposit_percent end,
    revision_limit = case when p ? 'revision_limit' then nullif(p ->> 'revision_limit', '')::int else revision_limit end, effective_date = v_eff, expiry_date = v_exp, duration_months = v_months,
    note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end, internal_note = case when p ? 'internal_note' and v_cost then nullif(trim(p ->> 'internal_note'), '') else internal_note end,
    company_signed_by_id = case when p ? 'company_signed_by_id' then nullif(p ->> 'company_signed_by_id', '')::uuid else company_signed_by_id end,
    legal_stage = case when legal_stage = 'draft' then 'drafting' else legal_stage end
  where id = c.id;
  if p_items is not null then
    if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 300 or jsonb_array_length(p_items) = 0 then raise exception 'Hợp đồng cần từ 1 đến 300 dòng' using errcode = '22023'; end if;
    v_olds := coalesce((select jsonb_object_agg(id::text, unit_cost) from public.contract_items where contract_id = c.id), '{}'::jsonb);
    delete from public.contract_items where contract_id = c.id;
    for l in select * from jsonb_array_elements(p_items) loop
      v_pos := v_pos + 1; v_pid := nullif(l ->> 'product_id', '')::uuid; v_desc := nullif(trim(coalesce(l ->> 'description', '')), ''); v_unit := nullif(trim(coalesce(l ->> 'unit', '')), ''); v_price := nullif(l ->> 'unit_price', '')::numeric;
      if v_desc is null then raise exception 'Dòng %: thiếu nội dung', v_pos using errcode = '22023'; end if;
      if coalesce(nullif(l ->> 'quantity', '')::numeric, 0) <= 0 then raise exception 'Dòng %: số lượng phải lớn hơn 0', v_pos using errcode = '22023'; end if;
      if v_price is null or v_price < 0 then raise exception 'Dòng %: thiếu đơn giá', v_pos using errcode = '22023'; end if;
      v_disc := coalesce(nullif(l ->> 'discount_percent', '')::numeric, 0);
      if v_disc < 0 or v_disc > 100 then raise exception 'Dòng %: chiết khấu phải từ 0 đến 100%%', v_pos using errcode = '22023'; end if;
      insert into public.contract_items (org_id, contract_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, unit_cost, scope_note, source_quote_item_id)
      values (c.org_id, c.id, v_pos, v_pid, v_desc, v_unit, (l ->> 'quantity')::numeric, v_price, v_disc, coalesce(nullif(l ->> 'fee_percent', '')::numeric, 0), coalesce(nullif(l ->> 'tax_percent', '')::numeric, 0),
        case when v_cost then coalesce(nullif(l ->> 'unit_cost', '')::numeric, 0) else coalesce((v_olds ->> coalesce(l ->> 'id', ''))::numeric, 0) end, nullif(trim(coalesce(l ->> 'scope_note', '')), ''), nullif(l ->> 'source_quote_item_id', '')::uuid);
    end loop;
    v_total := app.contract_recalc_items(c.id);
    update public.contracts set initial_value = v_total, current_value = v_total where id = c.id;
    v_changed := true;
  end if;
  if p_payments is not null then
    if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) > 24 then raise exception 'Lịch thanh toán không hợp lệ' using errcode = '22023'; end if;
    delete from public.contract_payment_lines where contract_id = c.id; v_pos := 0;
    for l in select * from jsonb_array_elements(p_payments) loop
      v_pos := v_pos + 1;
      insert into public.contract_payment_lines (org_id, contract_id, position, label, percent, amount, trigger, due_date, due_days, note)
      values (c.org_id, c.id, v_pos, coalesce(nullif(trim(l ->> 'label'), ''), 'Đợt ' || v_pos), nullif(l ->> 'percent', '')::numeric,
        coalesce(nullif(l ->> 'amount', '')::numeric, round((select initial_value from public.contracts where id = c.id) * coalesce(nullif(l ->> 'percent', '')::numeric, 0) / 100, 2)), coalesce(nullif(l ->> 'trigger', ''), 'on_acceptance'),
        nullif(l ->> 'due_date', '')::date, nullif(l ->> 'due_days', '')::int, nullif(trim(coalesce(l ->> 'note', '')), ''));
    end loop;
  end if;
  select * into v_new from public.contracts where id = c.id;
  perform app.write_audit(c.org_id, 'contract.update', 'contract', c.id, jsonb_build_object('code', c.code, 'items', p_items is not null, 'payments', p_payments is not null, 'value', v_new.initial_value));
  return jsonb_build_object('stamp', v_new.updated_at, 'value', v_new.initial_value);
end $$;

-- Pháp chế: chuyển kiểm tra → xác nhận đã kiểm tra (không tự áp dụng nội dung pháp lý chưa được người có thẩm quyền xác nhận)
create or replace function public.contract_send_to_legal(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id);
begin
  if c.status <> 'draft' or c.legal_stage not in ('draft', 'drafting', 'negotiating') then raise exception 'Hợp đồng không ở giai đoạn soạn thảo / đàm phán' using errcode = '22023'; end if;
  update public.contracts set legal_stage = 'legal_review', legal_reviewed_at = null, legal_reviewed_by = null where id = c.id;
  perform app.notify_permission(c.org_id, 'contracts.legal', 'contract_legal', 'Hợp đồng ' || c.code || ' chờ pháp chế kiểm tra', '/hop-dong?chon=' || c.id::text);
  perform app.write_audit(c.org_id, 'contract.legal_request', 'contract', c.id, jsonb_build_object('code', c.code));
end $$;
create or replace function public.contract_legal_review(p_id uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id);
begin
  if not app.has_permission('contracts.legal') then raise exception 'Chỉ pháp chế được xác nhận kiểm tra hợp đồng' using errcode = '42501'; end if;
  if c.status <> 'draft' or c.legal_stage <> 'legal_review' then raise exception 'Hợp đồng không ở giai đoạn pháp chế kiểm tra' using errcode = '22023'; end if;
  if not coalesce(p_ok, false) then
    if nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Cần ghi yêu cầu chỉnh sửa' using errcode = '22023'; end if;
    update public.contracts set legal_stage = 'drafting', legal_note = trim(p_note) where id = c.id;
  else update public.contracts set legal_stage = 'negotiating', legal_reviewed_by = auth.uid(), legal_reviewed_at = now(), legal_note = nullif(trim(coalesce(p_note, '')), '') where id = c.id; end if;
  perform app.write_audit(c.org_id, 'contract.legal_review', 'contract', c.id, jsonb_build_object('code', c.code, 'ok', coalesce(p_ok, false), 'note', nullif(trim(coalesce(p_note, '')), '')));
end $$;

-- ---------------------------------------------------------------------
-- Phê duyệt nhiều bước theo nội dung
-- ---------------------------------------------------------------------
create or replace function public.submit_contract(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); v_block text[]; v_req jsonb; lv jsonb; v_now timestamptz := clock_timestamp(); v_fp text;
begin
  v_block := app.contract_checks(c.id, 'submit');
  if array_length(v_block, 1) > 0 then raise exception 'Chưa thể gửi duyệt: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  v_req := app.contract_required_steps(c.id); v_fp := app.contract_fingerprint(c.id);
  if jsonb_array_length(v_req) = 0 then v_req := jsonb_build_array(jsonb_build_object('level', 1, 'step', 'business', 'perm', 'contracts.approve', 'label', 'Kinh doanh', 'reasons', jsonb_build_array('Bắt buộc theo quy trình'))); end if;
  update public.contract_approvals set status = 'cancelled' where contract_id = c.id and status = 'pending';
  for lv in select * from jsonb_array_elements(v_req) loop
    insert into public.contract_approvals (org_id, contract_id, level, step, perm, label, reasons, fingerprint, requested_at) values (c.org_id, c.id, (lv ->> 'level')::int, lv ->> 'step', lv ->> 'perm', lv ->> 'label', array(select jsonb_array_elements_text(lv -> 'reasons')), v_fp, v_now);
  end loop;
  update public.contracts set legal_stage = 'approval' where id = c.id;
  perform app.notify_permission(c.org_id, (v_req -> 0 ->> 'perm'), 'contract_pending', 'Hợp đồng ' || c.code || ' chờ duyệt — ' || (v_req -> 0 ->> 'label'), '/hop-dong?chon=' || c.id::text);
  perform app.write_audit(c.org_id, 'contract.submit', 'contract', c.id, jsonb_build_object('code', c.code, 'steps', (select jsonb_agg(x ->> 'step') from jsonb_array_elements(v_req) x), 'value', c.initial_value));
  return v_req;
end $$;
create or replace function public.decide_contract_approval(p_id uuid, p_decision text, p_comment text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); s public.contract_approvals; v_next public.contract_approvals;
begin
  if p_decision not in ('approve', 'reject') then raise exception 'Quyết định không hợp lệ' using errcode = '22023'; end if;
  if c.status <> 'draft' or c.legal_stage <> 'approval' then raise exception 'Hợp đồng không ở giai đoạn chờ duyệt' using errcode = '22023'; end if;
  select * into s from public.contract_approvals where contract_id = c.id and status = 'pending' order by level limit 1 for update;
  if not found then raise exception 'Không có bước phê duyệt nào đang chờ' using errcode = '22023'; end if;
  if not app.has_permission(s.perm) then raise exception 'Bạn không có quyền duyệt bước "%"', s.label using errcode = '42501'; end if;
  if s.requested_by is not distinct from auth.uid() and not app.has_permission('contracts.approve_exec') then raise exception 'Người gửi duyệt không tự duyệt hợp đồng của mình — cần người khác hoặc quyền giám đốc' using errcode = '42501'; end if;
  if s.fingerprint is distinct from app.contract_fingerprint(c.id) then raise exception 'Nội dung hợp đồng đã thay đổi sau khi gửi duyệt — hãy gửi duyệt lại' using errcode = '22023'; end if;
  if p_decision = 'reject' then
    if nullif(trim(coalesce(p_comment, '')), '') is null then raise exception 'Cần ghi lý do từ chối' using errcode = '22023'; end if;
    update public.contract_approvals set status = 'rejected', decided_by = auth.uid(), decided_at = now(), comment = trim(p_comment) where id = s.id;
    update public.contract_approvals set status = 'cancelled' where contract_id = c.id and status = 'pending';
    update public.contracts set legal_stage = 'negotiating' where id = c.id;
    perform app.write_audit(c.org_id, 'contract.approval', 'contract', c.id, jsonb_build_object('step', s.step, 'decision', 'reject', 'comment', trim(p_comment)));
    return 'rejected';
  end if;
  update public.contract_approvals set status = 'approved', decided_by = auth.uid(), decided_at = now(), comment = nullif(trim(coalesce(p_comment, '')), '') where id = s.id;
  perform app.write_audit(c.org_id, 'contract.approval', 'contract', c.id, jsonb_build_object('step', s.step, 'decision', 'approve', 'comment', nullif(trim(coalesce(p_comment, '')), '')));
  select * into v_next from public.contract_approvals where contract_id = c.id and status = 'pending' order by level limit 1;
  if v_next.id is null then update public.contracts set legal_stage = 'pending_signature' where id = c.id; perform app.notify_permission(c.org_id, 'contracts.sign_record', 'contract_sign', 'Hợp đồng ' || c.code || ' đã duyệt đủ — chờ ghi nhận chữ ký', '/hop-dong?chon=' || c.id::text); return 'approved'; end if;
  perform app.notify_permission(c.org_id, v_next.perm, 'contract_pending', 'Hợp đồng ' || c.code || ' chờ duyệt — ' || v_next.label, '/hop-dong?chon=' || c.id::text);
  return 'next_step';
end $$;
create or replace function public.withdraw_contract_approval(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id);
begin
  if c.status <> 'draft' or c.legal_stage not in ('approval', 'pending_signature') then raise exception 'Hợp đồng không ở giai đoạn chờ duyệt / chờ ký' using errcode = '22023'; end if;
  if exists (select 1 from public.contract_signatures where contract_id = c.id and amendment_id is null and status <> 'rejected') then raise exception 'Đã có chữ ký được ghi nhận — không rút lại được' using errcode = '22023'; end if;
  update public.contract_approvals set status = 'cancelled' where contract_id = c.id and status in ('pending', 'approved');
  update public.contracts set legal_stage = 'negotiating' where id = c.id;
  perform app.write_audit(c.org_id, 'contract.approval_cancel', 'contract', c.id, jsonb_build_object('code', c.code));
end $$;

-- ---------------------------------------------------------------------
-- Chữ ký: tải bản ký tay / scan / bản ký điện tử từ nhà cung cấp hợp lệ làm BẰNG CHỨNG; xác minh toàn vẹn bằng băm tệp
-- ---------------------------------------------------------------------
create or replace function public.record_contract_signature(p_id uuid, p_party text, p_name text, p_title text, p_on date, p_method text, p_file uuid, p_provider_ref text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); v_id uuid; v_hash text; f public.crm_files;
begin
  if not app.has_permission('contracts.sign_record') then raise exception 'Bạn không có quyền ghi nhận chữ ký' using errcode = '42501'; end if;
  if p_party not in ('customer', 'company') then raise exception 'Bên ký không hợp lệ' using errcode = '22023'; end if;
  if p_method not in ('wet', 'scan', 'esign') then raise exception 'Hình thức ký không hợp lệ' using errcode = '22023'; end if;
  if c.status <> 'draft' or c.legal_stage <> 'pending_signature' then raise exception 'Chỉ ghi nhận chữ ký khi hợp đồng đã duyệt đủ và đang chờ ký (hiện: %)', c.legal_stage using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Cần ghi người ký' using errcode = '22023'; end if;
  if p_on is null or p_on > app.today() then raise exception 'Ngày ký không hợp lệ (không ở tương lai)' using errcode = '22023'; end if;
  if p_file is null then raise exception 'Cần tải tài liệu đã ký làm bằng chứng (bản scan / bản ký điện tử) — hệ thống không ghi nhận chữ ký không có tài liệu' using errcode = '22023'; end if;
  select * into f from public.crm_files where id = p_file and entity_type = 'contract' and entity_id = c.id and deleted_at is null;
  if not found then raise exception 'Tệp bằng chứng không thuộc hợp đồng này' using errcode = '22023'; end if;
  if p_method = 'esign' and nullif(trim(coalesce(p_provider_ref, '')), '') is null then raise exception 'Chữ ký điện tử cần mã giao dịch của nhà cung cấp (hệ thống không tự tạo chữ ký số)' using errcode = '22023'; end if;
  if exists (select 1 from public.contract_signatures where contract_id = c.id and amendment_id is null and party = p_party and status <> 'rejected') then raise exception 'Bên này đã có chữ ký được ghi nhận' using errcode = '22023'; end if;
  select md5(b.content) into v_hash from public.crm_file_blobs b where b.file_id = p_file;
  insert into public.contract_signatures (org_id, contract_id, party, signer_name, signer_title, signed_on, method, provider_ref, evidence_file_id, file_hash, note) values (c.org_id, c.id, p_party, trim(p_name), nullif(trim(coalesce(p_title, '')), ''), p_on, p_method, nullif(trim(coalesce(p_provider_ref, '')), ''), p_file, v_hash, nullif(trim(coalesce(p_note, '')), '')) returning id into v_id;
  if p_party = 'customer' then update public.contracts set customer_signed_by = trim(p_name), customer_signed_date = p_on where id = c.id;
  else update public.contracts set company_signed_date = p_on where id = c.id; end if;
  if (select count(distinct party) from public.contract_signatures where contract_id = c.id and amendment_id is null and status <> 'rejected') = 2 then update public.contracts set legal_stage = 'signed', status = 'pending' where id = c.id; end if;
  perform app.write_audit(c.org_id, 'contract.signature', 'contract', c.id, jsonb_build_object('code', c.code, 'party', p_party, 'method', p_method, 'signer', trim(p_name)));
  return v_id;
end $$;
create or replace function public.verify_contract_signature(p_sig uuid, p_ok boolean default true, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.contract_signatures; c public.contracts; v_hash text;
begin
  select * into s from public.contract_signatures where id = p_sig and org_id = app.current_org_id();
  if not found or not app.can_see_contract(s.contract_id) then raise exception 'Không tìm thấy chữ ký' using errcode = 'P0002'; end if;
  if not app.has_permission('contracts.legal') then raise exception 'Chỉ pháp chế được xác minh chữ ký' using errcode = '42501'; end if;
  select * into c from public.contracts where id = s.contract_id;
  select md5(b.content) into v_hash from public.crm_file_blobs b where b.file_id = s.evidence_file_id;
  if v_hash is distinct from s.file_hash then update public.contract_signatures set status = 'rejected', verified_by = auth.uid(), verified_at = now(), note = 'Tài liệu không khớp mã băm lúc ghi nhận' where id = s.id; perform app.write_audit(c.org_id, 'contract.signature_verify', 'contract', c.id, jsonb_build_object('signature', s.id, 'result', 'integrity_failed')); return 'integrity_failed'; end if;
  update public.contract_signatures set status = case when coalesce(p_ok, true) then 'verified' else 'rejected' end, verified_by = auth.uid(), verified_at = now(), note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note) where id = s.id;
  if not coalesce(p_ok, true) and c.status = 'pending' then update public.contracts set status = 'draft', legal_stage = 'pending_signature' where id = c.id; end if;
  perform app.write_audit(c.org_id, 'contract.signature_verify', 'contract', c.id, jsonb_build_object('signature', s.id, 'result', case when coalesce(p_ok, true) then 'verified' else 'rejected' end));
  return case when coalesce(p_ok, true) then 'verified' else 'rejected' end;
end $$;

-- ---------------------------------------------------------------------
-- Kích hoạt hiệu lực (idempotent): kiểm tra điều kiện → active → cơ hội Thắng → đơn hàng / dự án theo quy trình hiện tại
-- ---------------------------------------------------------------------
create or replace function public.activate_contract(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); v_block text[]; v_order uuid;
begin
  if not app.has_permission('contracts.activate') then raise exception 'Bạn không có quyền kích hoạt hợp đồng' using errcode = '42501'; end if;
  if c.status = 'active' then return jsonb_build_object('already', true); end if;
  v_block := app.contract_checks(c.id, 'activate');
  if array_length(v_block, 1) > 0 then raise exception 'Chưa đủ điều kiện kích hoạt: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  update public.contracts set status = 'active', legal_stage = 'effective', effective_date = coalesce(effective_date, app.today()), activated_at = now(), company_signed_by_id = coalesce(company_signed_by_id, auth.uid()) where id = c.id;
  update public.opportunities set stage = 'won', win_probability = 100, forecast = 'closed' where id = c.opportunity_id and stage <> 'won';
  if to_regprocedure('app.create_order_from_contract(uuid)') is not null then execute 'select app.create_order_from_contract($1)' into v_order using c.id; end if;
  perform app.notify_permission(c.org_id, 'projects.create', 'contract_active', 'Hợp đồng ' || c.code || ' có hiệu lực — có thể tạo / liên kết dự án', '/hop-dong?chon=' || c.id::text);
  perform app.write_audit(c.org_id, 'contract.activate', 'contract', c.id, jsonb_build_object('code', c.code, 'value', c.current_value, 'order', v_order));
  return jsonb_build_object('already', false, 'order_id', v_order);
end $$;

-- set_contract_status (cũ): giữ tương thích; kích hoạt đi qua điều kiện nghiêm ngặt khi doanh nghiệp bật sales_settings.strict_contract_activation
create or replace function public.set_contract_status(p_id uuid, p_status public.contract_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); c public.contracts%rowtype; v_ok boolean;
begin
  select * into c from public.contracts where id = p_id and org_id = v_org and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy hợp đồng' using errcode = 'P0002'; end if;
  if c.status = p_status then return; end if;
  v_ok := (c.status, p_status) in (('draft','pending'), ('pending','draft'), ('pending','active'), ('draft','cancelled'), ('pending','cancelled'), ('active','expired'), ('active','terminated'), ('draft','active'));
  if not v_ok then raise exception 'Không chuyển hợp đồng từ "%" sang "%" được', c.status, p_status using errcode = '22023'; end if;
  if p_status = 'active' then
    if app.contract_strict(v_org) then perform public.activate_contract(p_id); return; end if;
    if not (app.has_permission('projects.manage_all') or app.has_permission('finance.approve')) then raise exception 'Chỉ quản lý được kích hoạt hợp đồng' using errcode = '42501'; end if;
    update public.contracts set status = 'active', legal_stage = 'effective', activated_at = now(), effective_date = coalesce(effective_date, app.today()),
      company_signed_by_id = coalesce(company_signed_by_id, auth.uid()), company_signed_date = coalesce(company_signed_date, app.today()) where id = c.id;
    update public.opportunities set stage = 'won', win_probability = 100, forecast = 'closed' where id = c.opportunity_id;
    perform app.notify_permission(v_org, 'projects.create', 'contract_active', 'Hợp đồng ' || c.code || ' có hiệu lực — có thể tạo dự án', '/hop-dong/' || c.id::text);
    if to_regprocedure('app.create_order_from_contract(uuid)') is not null then execute 'select app.create_order_from_contract($1)' using c.id; end if;
  else
    if p_status = 'pending' and app.contract_strict(v_org) and c.legal_stage <> 'signed' then raise exception 'Cần ghi nhận chữ ký của hai bên trước khi chuyển chờ hiệu lực' using errcode = '22023'; end if;
    update public.contracts set status = p_status, legal_stage = case p_status when 'pending' then 'signed' when 'draft' then 'draft' else legal_stage end where id = c.id;
  end if;
  perform app.write_audit(v_org, 'contract.status', 'contract', c.id, jsonb_build_object('from', c.status, 'to', p_status));
end $$;

-- ---------------------------------------------------------------------
-- Phụ lục: giá trị hiện hành = gốc + phụ lục có hiệu lực (mỗi phụ lục một lần); không sửa nội dung hợp đồng đã ký
-- ---------------------------------------------------------------------
create or replace function public.save_contract_amendment(p_contract uuid, p jsonb, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_contract); a public.contract_amendments; v_kind text := p ->> 'kind'; v_delta numeric := 0; ch jsonb; it public.contract_items; v_new_q numeric; v_no int; v_id uuid;
begin
  if not app.has_permission('contracts.amend') then raise exception 'Bạn không có quyền lập phụ lục' using errcode = '42501'; end if;
  if c.status not in ('active', 'suspended') then raise exception 'Chỉ lập phụ lục cho hợp đồng đang hiệu lực / tạm dừng' using errcode = '22023'; end if;
  if v_kind not in ('price', 'quantity', 'duration', 'scope', 'renewal', 'other') then raise exception 'Loại phụ lục không hợp lệ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p ->> 'title', '')), '') is null then raise exception 'Cần ghi tiêu đề phụ lục' using errcode = '22023'; end if;
  if p_id is not null then select * into a from public.contract_amendments where id = p_id and contract_id = c.id for update; if not found or a.status <> 'draft' then raise exception 'Chỉ sửa được phụ lục nháp' using errcode = '22023'; end if; end if;
  if v_kind = 'quantity' then
    if jsonb_typeof(p -> 'item_changes') <> 'array' or jsonb_array_length(p -> 'item_changes') = 0 then raise exception 'Phụ lục số lượng cần danh sách dòng thay đổi' using errcode = '22023'; end if;
    for ch in select * from jsonb_array_elements(p -> 'item_changes') loop
      select * into it from public.contract_items where id = (ch ->> 'item_id')::uuid and contract_id = c.id;
      if not found then raise exception 'Dòng hợp đồng không tồn tại' using errcode = 'P0002'; end if;
      v_new_q := it.quantity + coalesce((ch ->> 'delta_quantity')::numeric, 0);
      if v_new_q <= 0 then raise exception 'Số lượng dòng "%" sau điều chỉnh phải lớn hơn 0', it.description using errcode = '22023'; end if;
      if v_new_q < (select coalesce(sum(x.quantity) filter (where x.status = 'accepted'), 0) from public.contract_acceptances x where x.contract_item_id = it.id) then raise exception 'Không giảm số lượng dòng "%" xuống dưới số lượng đã nghiệm thu', it.description using errcode = '22023'; end if;
      v_delta := v_delta + (app.line_calc(it.unit_price, v_new_q, it.discount_percent, it.fee_percent, it.tax_percent)).total - (app.line_calc(it.unit_price, it.quantity, it.discount_percent, it.fee_percent, it.tax_percent)).total;
    end loop;
  elsif v_kind = 'duration' then
    if nullif(p ->> 'new_expiry', '') is null or (p ->> 'new_expiry')::date <= coalesce(c.expiry_date, app.today()) and v_kind = 'duration' and false then raise exception 'Cần ngày hết hạn mới' using errcode = '22023'; end if;
    v_delta := coalesce(nullif(p ->> 'delta_value', '')::numeric, 0);
  else v_delta := coalesce(nullif(p ->> 'delta_value', '')::numeric, 0); end if;
  if v_kind in ('duration', 'renewal') and nullif(p ->> 'new_expiry', '') is null then raise exception 'Cần ngày hết hạn mới' using errcode = '22023'; end if;
  if c.initial_value + coalesce((select sum(delta_value) from public.contract_amendments where contract_id = c.id and status = 'effective'), 0) + v_delta < app.contract_accepted_value(c.id) then raise exception 'Giá trị sau phụ lục không được thấp hơn giá trị đã nghiệm thu' using errcode = '22023'; end if;
  if p_id is null then
    select coalesce(max(no), 0) + 1 into v_no from public.contract_amendments where contract_id = c.id;
    insert into public.contract_amendments (org_id, contract_id, no, kind, title, description, delta_value, item_changes, new_expiry) values (c.org_id, c.id, v_no, v_kind, trim(p ->> 'title'), nullif(trim(coalesce(p ->> 'description', '')), ''), v_delta, case when v_kind = 'quantity' then p -> 'item_changes' end, nullif(p ->> 'new_expiry', '')::date) returning id into v_id;
  else
    update public.contract_amendments set kind = v_kind, title = trim(p ->> 'title'), description = nullif(trim(coalesce(p ->> 'description', '')), ''), delta_value = v_delta, item_changes = case when v_kind = 'quantity' then p -> 'item_changes' end, new_expiry = nullif(p ->> 'new_expiry', '')::date, updated_at = now() where id = p_id; v_id := p_id;
  end if;
  perform app.write_audit(c.org_id, 'contract.amendment_save', 'contract', c.id, jsonb_build_object('amendment', v_id, 'kind', v_kind, 'delta', v_delta));
  return v_id;
end $$;
create or replace function public.decide_contract_amendment(p_id uuid, p_action text, p_comment text default null, p_signed_on date default null, p_signed_by text default null, p_file uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.contract_amendments; c public.contracts; it jsonb; v_cur numeric;
begin
  select * into a from public.contract_amendments where id = p_id and org_id = app.current_org_id() for update;
  if not found or not app.can_see_contract(a.contract_id) then raise exception 'Không tìm thấy phụ lục' using errcode = 'P0002'; end if;
  c := app.contract_lock(a.contract_id);
  if p_action = 'submit' then
    if a.status <> 'draft' then raise exception 'Chỉ gửi duyệt phụ lục nháp' using errcode = '22023'; end if;
    update public.contract_amendments set status = 'pending_approval', updated_at = now() where id = a.id;
    perform app.notify_permission(c.org_id, 'contracts.approve', 'contract_amend', 'Phụ lục ' || a.no || ' của ' || c.code || ' chờ duyệt', '/hop-dong?chon=' || c.id::text);
  elsif p_action in ('approve', 'reject') then
    if not app.has_permission('contracts.approve') then raise exception 'Bạn không có quyền duyệt phụ lục' using errcode = '42501'; end if;
    if a.status <> 'pending_approval' then raise exception 'Phụ lục không ở trạng thái chờ duyệt' using errcode = '22023'; end if;
    if a.requested_by is not distinct from auth.uid() and not app.has_permission('contracts.approve_exec') then raise exception 'Người lập phụ lục không tự duyệt phụ lục của mình' using errcode = '42501'; end if;
    if p_action = 'reject' and nullif(trim(coalesce(p_comment, '')), '') is null then raise exception 'Cần ghi lý do từ chối' using errcode = '22023'; end if;
    update public.contract_amendments set status = case when p_action = 'approve' then 'approved' else 'rejected' end, approved_by = auth.uid(), approved_at = now(), updated_at = now() where id = a.id;
  elsif p_action = 'sign' then
    if a.status <> 'approved' then raise exception 'Chỉ ghi nhận ký phụ lục đã duyệt' using errcode = '22023'; end if;
    if not app.has_permission('contracts.sign_record') then raise exception 'Bạn không có quyền ghi nhận chữ ký' using errcode = '42501'; end if;
    if p_file is null or not exists (select 1 from public.crm_files f where f.id = p_file and f.entity_type = 'contract' and f.entity_id = c.id and f.deleted_at is null) then raise exception 'Cần tải bản phụ lục đã ký của hai bên làm bằng chứng' using errcode = '22023'; end if;
    if p_signed_on is null or p_signed_on > app.today() then raise exception 'Ngày ký không hợp lệ' using errcode = '22023'; end if;
    if nullif(trim(coalesce(p_signed_by, '')), '') is null then raise exception 'Cần ghi người ký' using errcode = '22023'; end if;
    update public.contract_amendments set status = 'signed', signed_on = p_signed_on, signed_by_name = trim(p_signed_by), evidence_file_id = p_file, updated_at = now() where id = a.id;
  elsif p_action = 'effective' then
    if not app.has_permission('contracts.activate') then raise exception 'Bạn không có quyền đưa phụ lục vào hiệu lực' using errcode = '42501'; end if;
    if a.effective_at is not null then return; end if; -- idempotent: không cộng giá trị lần thứ hai
    if a.status <> 'signed' then raise exception 'Phụ lục phải được ký trước khi có hiệu lực' using errcode = '22023'; end if;
    v_cur := c.initial_value + coalesce((select sum(delta_value) from public.contract_amendments where contract_id = c.id and status = 'effective'), 0) + a.delta_value;
    if v_cur < app.contract_accepted_value(c.id) then raise exception 'Giá trị sau phụ lục không được thấp hơn giá trị đã nghiệm thu' using errcode = '22023'; end if;
    if a.kind = 'quantity' then
      perform set_config('app.contract_amend', '1', true);
      for it in select * from jsonb_array_elements(a.item_changes) loop
        update public.contract_items set quantity = quantity + coalesce((it ->> 'delta_quantity')::numeric, 0) where id = (it ->> 'item_id')::uuid and contract_id = c.id;
      end loop;
      perform app.contract_recalc_items(c.id);
      perform set_config('app.contract_amend', '', true);
    end if;
    update public.contract_amendments set status = 'effective', effective_date = coalesce(effective_date, app.today()), effective_at = now(), updated_at = now() where id = a.id;
    perform app.contract_recalc(c.id);
  elsif p_action = 'cancel' then
    if a.status in ('effective') then raise exception 'Phụ lục đã có hiệu lực — không hủy được' using errcode = '22023'; end if;
    update public.contract_amendments set status = 'cancelled', updated_at = now() where id = a.id;
  else raise exception 'Thao tác không hợp lệ' using errcode = '22023'; end if;
  perform app.write_audit(c.org_id, 'contract.amendment', 'contract', c.id, jsonb_build_object('amendment', a.id, 'no', a.no, 'action', p_action, 'comment', nullif(trim(coalesce(p_comment, '')), '')));
end $$;

-- ---------------------------------------------------------------------
-- Nghĩa vụ (đồng bộ Công việc: tạo việc, hoàn thành việc → hoàn thành nghĩa vụ)
-- ---------------------------------------------------------------------
create or replace function public.save_contract_obligation(p_contract uuid, p jsonb, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_contract); v_id uuid; v_task uuid; v_owner uuid := nullif(p ->> 'owner_id', '')::uuid;
begin
  if c.status in ('cancelled', 'terminated', 'liquidated') then raise exception 'Hợp đồng đã đóng — không thêm nghĩa vụ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p ->> 'title', '')), '') is null then raise exception 'Cần ghi nội dung nghĩa vụ' using errcode = '22023'; end if;
  if (p ->> 'kind') not in ('brief', 'resources', 'production', 'delivery', 'payment', 'acceptance', 'warranty', 'other') then raise exception 'Loại nghĩa vụ không hợp lệ' using errcode = '22023'; end if;
  if v_owner is not null and not exists (select 1 from public.profiles where id = v_owner and org_id = c.org_id) then raise exception 'Người phụ trách không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.contract_obligations (org_id, contract_id, source_clause, party, owner_id, kind, title, description, due_date, priority) values (c.org_id, c.id, nullif(trim(coalesce(p ->> 'source_clause', '')), ''), coalesce(nullif(p ->> 'party', ''), 'company'),
      v_owner, p ->> 'kind', trim(p ->> 'title'), nullif(trim(coalesce(p ->> 'description', '')), ''), nullif(p ->> 'due_date', '')::date, coalesce(nullif(p ->> 'priority', ''), 'normal')) returning id into v_id;
    if v_owner is not null and coalesce(nullif(p ->> 'party', ''), 'company') = 'company' and coalesce((p ->> 'create_task')::boolean, true) then
      insert into public.tasks (org_id, title, task_type, priority, scheduled_at, content, related_type, related_id, created_by)
      values (c.org_id, left('[' || c.code || '] ' || trim(p ->> 'title'), 200), 'to_do', case coalesce(nullif(p ->> 'priority', ''), 'normal') when 'urgent' then 'urgent' when 'high' then 'high' when 'low' then 'low' else 'normal' end::public.task_priority,
        case when nullif(p ->> 'due_date', '') is not null then ((p ->> 'due_date')::date + time '17:00') at time zone 'Asia/Ho_Chi_Minh' end, nullif(trim(coalesce(p ->> 'description', '')), ''), 'contract', c.id, auth.uid()) returning id into v_task;
      insert into public.task_assignees (org_id, task_id, user_id) values (c.org_id, v_task, v_owner);
      update public.contract_obligations set task_id = v_task where id = v_id;
    end if;
  else
    update public.contract_obligations set source_clause = nullif(trim(coalesce(p ->> 'source_clause', '')), ''), party = coalesce(nullif(p ->> 'party', ''), party), owner_id = v_owner, kind = p ->> 'kind', title = trim(p ->> 'title'),
      description = nullif(trim(coalesce(p ->> 'description', '')), ''), due_date = nullif(p ->> 'due_date', '')::date, priority = coalesce(nullif(p ->> 'priority', ''), priority), updated_at = now() where id = p_id and contract_id = c.id returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy nghĩa vụ' using errcode = 'P0002'; end if;
  end if;
  perform app.write_audit(c.org_id, 'contract.obligation', 'contract', c.id, jsonb_build_object('obligation', v_id, 'title', trim(p ->> 'title')));
  return v_id;
end $$;
create or replace function public.set_contract_obligation_status(p_id uuid, p_status text, p_file uuid default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.contract_obligations; c public.contracts;
begin
  select * into o from public.contract_obligations where id = p_id and org_id = app.current_org_id();
  if not found or not app.can_see_contract(o.contract_id) then raise exception 'Không tìm thấy nghĩa vụ' using errcode = 'P0002'; end if;
  c := app.contract_lock(o.contract_id);
  if p_status not in ('open', 'in_progress', 'done', 'waived') then raise exception 'Trạng thái không hợp lệ' using errcode = '22023'; end if;
  if p_status = 'waived' and not app.has_permission('contracts.approve') then raise exception 'Chỉ quản lý được miễn nghĩa vụ' using errcode = '42501'; end if;
  if p_status = 'done' and o.party = 'company' and p_file is null and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Cần ghi bằng chứng hoặc ghi chú xác nhận hoàn thành' using errcode = '22023'; end if;
  if p_file is not null and not exists (select 1 from public.crm_files f where f.id = p_file and f.entity_type = 'contract' and f.entity_id = c.id and f.deleted_at is null) then raise exception 'Tệp bằng chứng không thuộc hợp đồng này' using errcode = '22023'; end if;
  update public.contract_obligations set status = p_status, evidence_file_id = coalesce(p_file, evidence_file_id), confirmed_by = case when p_status in ('done', 'waived') then auth.uid() end, confirmed_at = case when p_status in ('done', 'waived') then now() end, updated_at = now() where id = o.id;
  if o.task_id is not null and p_status = 'done' then update public.tasks set status = 'completed' where id = o.task_id and status <> 'completed'; end if;
  perform app.write_audit(c.org_id, 'contract.obligation_status', 'contract', c.id, jsonb_build_object('obligation', o.id, 'to', p_status, 'note', nullif(trim(coalesce(p_note, '')), '')));
end $$;
create or replace function app.trg_task_obligation() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.related_type = 'contract' then
    update public.contract_obligations set status = 'done', confirmed_by = auth.uid(), confirmed_at = now(), updated_at = now() where task_id = new.id and status in ('open', 'in_progress');
  end if;
  return new;
end $$;
create trigger tasks_obligation_sync after update of status on public.tasks for each row execute function app.trg_task_obligation();

-- ---------------------------------------------------------------------
-- Nghiệm thu: MỘT nơi ghi nhận; không vượt số lượng / giá trị hợp đồng hiện hành; không tính trùng cùng một dòng / sản phẩm
-- ---------------------------------------------------------------------
create or replace function public.record_contract_acceptance(p_contract uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_contract); v_id uuid; it public.contract_items; v_item uuid := nullif(p ->> 'contract_item_id', '')::uuid; v_qty numeric := coalesce(nullif(p ->> 'quantity', '')::numeric, 0); v_val numeric := coalesce(nullif(p ->> 'value', '')::numeric, 0);
  v_status text := coalesce(nullif(p ->> 'status', ''), 'accepted'); v_scope text := p ->> 'scope'; v_ms uuid := nullif(p ->> 'milestone_id', '')::uuid; v_file uuid := nullif(p ->> 'minutes_file_id', '')::uuid; v_acc_q numeric; v_acc_v numeric;
begin
  if not app.has_permission('orders.accept') then raise exception 'Bạn không có quyền nghiệm thu' using errcode = '42501'; end if;
  if c.status <> 'active' then raise exception 'Chỉ nghiệm thu hợp đồng đang hiệu lực' using errcode = '22023'; end if;
  if v_scope not in ('video', 'service', 'stage', 'milestone', 'full') then raise exception 'Phạm vi nghiệm thu không hợp lệ' using errcode = '22023'; end if;
  if v_status not in ('accepted', 'rejected', 'revision') then raise exception 'Kết quả nghiệm thu không hợp lệ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p ->> 'subject', '')), '') is null then raise exception 'Cần ghi đối tượng nghiệm thu' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p ->> 'confirmed_by_name', '')), '') is null then raise exception 'Cần ghi người xác nhận phía khách hàng' using errcode = '22023'; end if;
  if v_qty < 0 or v_val < 0 then raise exception 'Số lượng / giá trị không được âm' using errcode = '22023'; end if;
  if v_status in ('rejected', 'revision') and nullif(trim(coalesce(p ->> 'note', '')), '') is null then raise exception 'Cần ghi lý do / yêu cầu chỉnh sửa' using errcode = '22023'; end if;
  if v_file is not null and not exists (select 1 from public.crm_files f where f.id = v_file and f.entity_type = 'contract' and f.entity_id = c.id and f.deleted_at is null) then raise exception 'Biên bản không thuộc hợp đồng này' using errcode = '22023'; end if;
  if v_status = 'accepted' then
    if v_item is not null then
      select * into it from public.contract_items where id = v_item and contract_id = c.id;
      if not found then raise exception 'Dòng hợp đồng không tồn tại' using errcode = 'P0002'; end if;
      select coalesce(sum(quantity), 0), coalesce(sum(value), 0) into v_acc_q, v_acc_v from public.contract_acceptances where contract_item_id = v_item and status = 'accepted';
      if v_qty <= 0 then raise exception 'Nghiệm thu theo dòng cần số lượng lớn hơn 0' using errcode = '22023'; end if;
      if v_acc_q + v_qty > it.quantity then raise exception 'Nghiệm thu vượt số lượng cam kết của dòng "%" (đã nghiệm thu %, cam kết %)', it.description, v_acc_q, it.quantity using errcode = '22023'; end if;
      if v_val = 0 then v_val := round(it.amount * v_qty / it.quantity, 2); end if;
    end if;
    if v_val <= 0 and v_scope in ('full', 'stage', 'milestone') then raise exception 'Cần ghi giá trị nghiệm thu' using errcode = '22023'; end if;
    if app.contract_accepted_value(c.id) + v_val > c.current_value then raise exception 'Nghiệm thu vượt giá trị hợp đồng hiện hành — cần phụ lục hợp lệ (đã nghiệm thu %, hiện hành %)', app.contract_accepted_value(c.id), c.current_value using errcode = '22023'; end if;
  end if;
  insert into public.contract_acceptances (org_id, contract_id, contract_item_id, order_item_id, scope, subject, quantity, value, status, accepted_on, confirmed_by_name, minutes_file_id, milestone_id, note)
  values (c.org_id, c.id, v_item, nullif(p ->> 'order_item_id', '')::uuid, v_scope, trim(p ->> 'subject'), v_qty, v_val, v_status, coalesce(nullif(p ->> 'accepted_on', '')::date, app.today()), trim(p ->> 'confirmed_by_name'), v_file, v_ms, nullif(trim(coalesce(p ->> 'note', '')), '')) returning id into v_id;
  if v_ms is not null and v_status = 'accepted' then
    update public.project_milestones m set acceptance = 'accepted', accepted_at = now(), accepted_by = auth.uid() from public.projects pj where m.id = v_ms and pj.id = m.project_id and pj.contract_id = c.id and m.acceptance <> 'accepted';
  end if;
  perform app.write_audit(c.org_id, 'contract.acceptance', 'contract', c.id, jsonb_build_object('acceptance', v_id, 'scope', v_scope, 'status', v_status, 'value', v_val, 'quantity', v_qty));
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Thanh toán: ghi nhận trạng thái đợt thanh toán (liên kết mốc dự án để đối soát với Finance). Không tạo bút toán / phiếu thu.
-- ---------------------------------------------------------------------
create or replace function public.update_contract_payment(p_line uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.contract_payment_lines; c public.contracts; v_status text := p ->> 'status'; v_ms uuid := nullif(p ->> 'milestone_id', '')::uuid;
begin
  select * into l from public.contract_payment_lines where id = p_line and org_id = app.current_org_id();
  if not found or not app.can_see_contract(l.contract_id) then raise exception 'Không tìm thấy đợt thanh toán' using errcode = 'P0002'; end if;
  if not app.has_permission('finance.manage') then raise exception 'Chỉ bộ phận tài chính được cập nhật trạng thái thanh toán' using errcode = '42501'; end if;
  select * into c from public.contracts where id = l.contract_id and deleted_at is null for update; -- tài chính không cần quyền ghi CRM
  if c.status not in ('active', 'completed', 'suspended', 'expired') and v_status <> 'planned' and not (c.status = 'pending' and l.trigger = 'on_signing') and not (c.status in ('draft', 'pending') and l.trigger = 'on_signing') then raise exception 'Chỉ cập nhật thanh toán cho hợp đồng đã ký / có hiệu lực' using errcode = '22023'; end if;
  if v_status is not null and v_status not in ('planned', 'due', 'invoiced', 'paid', 'cancelled') then raise exception 'Trạng thái không hợp lệ' using errcode = '22023'; end if;
  if v_ms is not null and not exists (select 1 from public.project_milestones m join public.projects pj on pj.id = m.project_id where m.id = v_ms and pj.contract_id = c.id) then raise exception 'Mốc không thuộc dự án của hợp đồng này' using errcode = '22023'; end if;
  if v_status = 'paid' and coalesce(nullif(p ->> 'paid_amount', '')::numeric, l.amount) <= 0 then raise exception 'Số tiền đã thu phải lớn hơn 0' using errcode = '22023'; end if;
  if v_status = 'paid' and coalesce(nullif(p ->> 'paid_amount', '')::numeric, l.amount) > l.amount then raise exception 'Số tiền đã thu vượt số tiền của đợt' using errcode = '22023'; end if;
  update public.contract_payment_lines set status = coalesce(v_status, status), invoice_no = case when p ? 'invoice_no' then nullif(trim(p ->> 'invoice_no'), '') else invoice_no end, invoiced_on = case when v_status = 'invoiced' then coalesce(nullif(p ->> 'invoiced_on', '')::date, app.today()) else invoiced_on end,
    paid_on = case when v_status = 'paid' then coalesce(nullif(p ->> 'paid_on', '')::date, app.today()) else paid_on end, paid_amount = case when v_status = 'paid' then coalesce(nullif(p ->> 'paid_amount', '')::numeric, amount) else paid_amount end,
    milestone_id = case when p ? 'milestone_id' then v_ms else milestone_id end, due_date = case when p ? 'due_date' then nullif(p ->> 'due_date', '')::date else due_date end where id = l.id;
  perform app.write_audit(c.org_id, 'contract.payment', 'contract', c.id, jsonb_build_object('line', l.id, 'label', l.label, 'to', v_status, 'invoice_no', nullif(p ->> 'invoice_no', '')));
end $$;

-- ---------------------------------------------------------------------
-- Vòng đời: tạm dừng / tranh chấp / chấm dứt / hoàn thành / thanh lý
-- ---------------------------------------------------------------------
create or replace function public.contract_lifecycle(p_id uuid, p_action text, p_reason text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); v_block text[]; v_to text;
begin
  if p_action = 'suspend' then
    if c.status <> 'active' then raise exception 'Chỉ tạm dừng hợp đồng đang hiệu lực' using errcode = '22023'; end if;
    if not app.has_permission('contracts.terminate') then raise exception 'Bạn không có quyền tạm dừng hợp đồng' using errcode = '42501'; end if;
    if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi lý do' using errcode = '22023'; end if;
    update public.contracts set status = 'suspended', suspended_reason = trim(p_reason) where id = c.id; v_to := 'suspended';
  elsif p_action = 'resume' then
    if c.status not in ('suspended', 'disputed') then raise exception 'Chỉ tiếp tục hợp đồng đang tạm dừng / tranh chấp' using errcode = '22023'; end if;
    if not app.has_permission('contracts.terminate') then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
    update public.contracts set status = 'active', suspended_reason = null, dispute_note = null where id = c.id; v_to := 'active';
  elsif p_action = 'dispute' then
    if c.status not in ('active', 'suspended') then raise exception 'Chỉ ghi nhận tranh chấp cho hợp đồng đang hiệu lực / tạm dừng' using errcode = '22023'; end if;
    if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi nội dung tranh chấp' using errcode = '22023'; end if;
    update public.contracts set status = 'disputed', dispute_note = trim(p_reason) where id = c.id; v_to := 'disputed';
  elsif p_action = 'terminate' then
    if c.status not in ('active', 'suspended', 'disputed') then raise exception 'Chỉ chấm dứt hợp đồng đang hiệu lực / tạm dừng / tranh chấp' using errcode = '22023'; end if;
    if not app.has_permission('contracts.terminate') then raise exception 'Bạn không có quyền chấm dứt hợp đồng' using errcode = '42501'; end if;
    if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi lý do chấm dứt' using errcode = '22023'; end if;
    update public.contracts set status = 'terminated', terminated_at = now(), termination_reason = trim(p_reason) where id = c.id; v_to := 'terminated';
  elsif p_action = 'cancel' then
    if c.status <> 'draft' then raise exception 'Chỉ hủy hợp đồng nháp (hợp đồng đã ký dùng chấm dứt)' using errcode = '22023'; end if;
    update public.contracts set status = 'cancelled' where id = c.id; v_to := 'cancelled';
    update public.contract_approvals set status = 'cancelled' where contract_id = c.id and status = 'pending';
  elsif p_action = 'complete' then
    v_block := app.contract_checks(c.id, 'complete');
    if array_length(v_block, 1) > 0 then raise exception 'Chưa thể hoàn thành: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
    update public.contracts set status = 'completed', completed_at = now() where id = c.id; v_to := 'completed';
  elsif p_action = 'liquidate' then
    if not app.has_permission('contracts.terminate') then raise exception 'Bạn không có quyền thanh lý hợp đồng' using errcode = '42501'; end if;
    v_block := app.contract_checks(c.id, 'liquidate');
    if array_length(v_block, 1) > 0 then raise exception 'Chưa thể thanh lý: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
    update public.contracts set status = 'liquidated', liquidated_at = now() where id = c.id; v_to := 'liquidated';
  else raise exception 'Thao tác không hợp lệ' using errcode = '22023'; end if;
  perform app.write_audit(c.org_id, 'contract.' || p_action, 'contract', c.id, jsonb_build_object('code', c.code, 'from', c.status, 'to', v_to, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
  return v_to;
end $$;

-- Hết hạn không đồng nghĩa hoàn thành: đánh dấu hết hạn theo ngày (idempotent), không đụng nghĩa vụ / nghiệm thu
create or replace function public.expire_contracts() returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); n int;
begin
  if v_org is null or not app.can_crm(true) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  with u as (update public.contracts set status = 'expired' where org_id = v_org and status = 'active' and expiry_date < app.today() and deleted_at is null returning id, code)
  select count(*) into n from u;
  if n > 0 then perform app.write_audit(v_org, 'contract.expire_batch', 'contract', null, jsonb_build_object('count', n)); end if;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Gia hạn: cơ hội gia hạn (idempotent) / phụ lục gia hạn / hợp đồng mới kế thừa
-- ---------------------------------------------------------------------
create or replace function public.contract_renewal(p_id uuid, p_kind text, p_months int default 12) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); o public.opportunities; v_id uuid; v_code text; n int; v_exp date;
begin
  if c.status not in ('active', 'expired', 'completed') then raise exception 'Chỉ gia hạn hợp đồng đang hiệu lực / hết hạn / hoàn thành' using errcode = '22023'; end if;
  select * into o from public.opportunities where id = c.opportunity_id;
  if p_kind = 'opportunity' then
    if c.renewal_opp_id is not null then return c.renewal_opp_id; end if;
    insert into public.opportunities (org_id, name, account_id, contact_id, owner_id, stage, win_probability, forecast, expected_close_date, opp_type, needs)
    values (c.org_id, 'Gia hạn ' || c.code || ' — ' || o.name, o.account_id, o.contact_id, o.owner_id, 'needs_analysis', 20, 'pipeline', coalesce(c.expiry_date, app.today() + 30), 'renewal', 'Gia hạn hợp đồng ' || c.code) returning id into v_id;
    update public.contracts set renewal_opp_id = v_id where id = c.id;
  elsif p_kind = 'amendment' then
    if not app.has_permission('contracts.amend') then raise exception 'Bạn không có quyền lập phụ lục' using errcode = '42501'; end if;
    if c.status = 'completed' then raise exception 'Hợp đồng đã hoàn thành — tạo hợp đồng mới' using errcode = '22023'; end if;
    v_exp := coalesce(c.expiry_date, app.today()) + (greatest(coalesce(p_months, 12), 1) * 30);
    select coalesce(max(no), 0) + 1 into n from public.contract_amendments where contract_id = c.id;
    insert into public.contract_amendments (org_id, contract_id, no, kind, title, new_expiry) values (c.org_id, c.id, n, 'renewal', 'Gia hạn ' || p_months || ' tháng', v_exp) returning id into v_id;
  elsif p_kind = 'contract' then
    if exists (select 1 from public.contracts where renewal_of = c.id and deleted_at is null and status not in ('cancelled')) then raise exception 'Hợp đồng này đã có hợp đồng gia hạn' using errcode = '22023'; end if;
    if exists (select 1 from public.contracts where opportunity_id = c.opportunity_id and status in ('draft', 'pending', 'active', 'suspended', 'disputed') and deleted_at is null and id <> c.id) then raise exception 'Cơ hội đã có hợp đồng đang mở' using errcode = '22023'; end if;
    if c.status = 'active' then raise exception 'Hợp đồng còn hiệu lực — dùng phụ lục gia hạn, hoặc chờ hết hạn / hoàn thành' using errcode = '22023'; end if;
    v_code := 'HD' || lpad(app.next_no(c.org_id, 'contract')::text, 4, '0');
    insert into public.contracts (org_id, code, opportunity_id, quote_id, initial_value, current_value, customer_legal_name, customer_tax_code, customer_address, customer_rep_name, customer_rep_title, scope_of_work, acceptance_criteria, payment_terms, delivery_days, warranty_months,
      ip_terms, termination_terms, confidentiality_terms, revision_limit, renewal_of, created_by, legal_stage, effective_date, expiry_date)
    values (c.org_id, v_code, c.opportunity_id, null, c.current_value, c.current_value, c.customer_legal_name, c.customer_tax_code, c.customer_address, c.customer_rep_name, c.customer_rep_title, c.scope_of_work, c.acceptance_criteria, c.payment_terms, c.delivery_days, c.warranty_months,
      c.ip_terms, c.termination_terms, c.confidentiality_terms, c.revision_limit, c.id, auth.uid(), 'draft', coalesce(c.expiry_date, app.today()) + 1, coalesce(c.expiry_date, app.today()) + 1 + (greatest(coalesce(p_months, 12), 1) * 30)) returning id into v_id;
    insert into public.contract_items (org_id, contract_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, amount, unit_cost, scope_note) select org_id, v_id, position, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, amount, unit_cost, scope_note from public.contract_items where contract_id = c.id;
    perform app.contract_recalc_items(v_id);
    update public.contracts set initial_value = (select coalesce(sum(amount), 0) from public.contract_items where contract_id = v_id), current_value = (select coalesce(sum(amount), 0) from public.contract_items where contract_id = v_id) where id = v_id;
  else raise exception 'Hình thức gia hạn không hợp lệ' using errcode = '22023'; end if;
  perform app.write_audit(c.org_id, 'contract.renewal', 'contract', c.id, jsonb_build_object('kind', p_kind, 'result', v_id));
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Mẫu hợp đồng và thư viện điều khoản (có phiên bản + phê duyệt; chưa duyệt thì chưa được áp dụng)
-- ---------------------------------------------------------------------
create or replace function public.save_contract_template(p_kind text, p_name text, p_body text, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_id uuid; t public.contract_templates; v_ver int;
begin
  if v_org is null or not app.has_permission('contracts.config') then raise exception 'Bạn không có quyền quản lý mẫu hợp đồng' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Cần ghi tên mẫu' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.contract_templates (org_id, kind, name, body) values (v_org, p_kind, trim(p_name), coalesce(p_body, '')) returning id into v_id;
  else
    select * into t from public.contract_templates where id = p_id and org_id = v_org for update;
    if not found then raise exception 'Không tìm thấy mẫu' using errcode = 'P0002'; end if;
    if t.status = 'draft' then update public.contract_templates set name = trim(p_name), body = coalesce(p_body, '') where id = p_id; v_id := p_id;
    else select max(version) + 1 into v_ver from public.contract_templates where org_id = v_org and kind = t.kind and name = t.name;
      insert into public.contract_templates (org_id, kind, name, body, version) values (v_org, t.kind, t.name, coalesce(p_body, ''), v_ver) returning id into v_id; end if;
  end if;
  perform app.write_audit(v_org, 'contract.template_save', 'contract_template', v_id, jsonb_build_object('name', trim(p_name)));
  return v_id;
end $$;
create or replace function public.approve_contract_template(p_id uuid, p_retire boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.contract_templates;
begin
  if not app.has_permission('contracts.legal') then raise exception 'Chỉ pháp chế được phê duyệt mẫu hợp đồng' using errcode = '42501'; end if;
  select * into t from public.contract_templates where id = p_id and org_id = app.current_org_id() for update;
  if not found then raise exception 'Không tìm thấy mẫu' using errcode = 'P0002'; end if;
  update public.contract_templates set status = case when p_retire then 'retired' else 'approved' end, approved_by = auth.uid(), approved_at = now() where id = p_id;
  perform app.write_audit(t.org_id, 'contract.template_approve', 'contract_template', t.id, jsonb_build_object('name', t.name, 'retire', p_retire));
end $$;
create or replace function public.save_contract_clause(p_code text, p_title text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_ver int; v_id uuid;
begin
  if v_org is null or not app.has_permission('contracts.config') then raise exception 'Bạn không có quyền quản lý điều khoản' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_code, '')), '') is null or nullif(trim(coalesce(p_title, '')), '') is null or nullif(trim(coalesce(p_body, '')), '') is null then raise exception 'Cần mã, tiêu đề và nội dung điều khoản' using errcode = '22023'; end if;
  select coalesce(max(version), 0) + 1 into v_ver from public.contract_clauses where org_id = v_org and code = trim(p_code);
  insert into public.contract_clauses (org_id, code, title, body, version) values (v_org, trim(p_code), trim(p_title), trim(p_body), v_ver) returning id into v_id;
  perform app.write_audit(v_org, 'contract.clause_save', 'contract_clause', v_id, jsonb_build_object('code', trim(p_code), 'version', v_ver));
  return v_id;
end $$;
create or replace function public.approve_contract_clause(p_id uuid, p_retire boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_permission('contracts.legal') then raise exception 'Chỉ pháp chế được phê duyệt điều khoản' using errcode = '42501'; end if;
  update public.contract_clauses set status = case when p_retire then 'retired' else 'approved' end, approved_by = auth.uid(), approved_at = now() where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy điều khoản' using errcode = 'P0002'; end if;
end $$;
create or replace function public.apply_contract_template(p_id uuid, p_template uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts := app.contract_lock(p_id); t public.contract_templates;
begin
  select * into t from public.contract_templates where id = p_template and org_id = c.org_id;
  if not found then raise exception 'Không tìm thấy mẫu' using errcode = 'P0002'; end if;
  if t.status <> 'approved' then raise exception 'Mẫu chưa được pháp chế phê duyệt — không áp dụng nội dung pháp lý chưa xác nhận' using errcode = '22023'; end if;
  if c.status <> 'draft' or c.legal_stage in ('approval', 'pending_signature', 'signed', 'effective') then raise exception 'Chỉ áp dụng mẫu khi hợp đồng đang soạn thảo' using errcode = '22023'; end if;
  update public.contracts set template_id = t.id, termination_terms = coalesce(termination_terms, t.body) where id = c.id;
  perform app.write_audit(c.org_id, 'contract.template_apply', 'contract', c.id, jsonb_build_object('template', t.name, 'version', t.version));
end $$;

-- Bật / tắt kích hoạt nghiêm ngặt (cấu hình bán hàng)
create or replace function public.set_contract_strict(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_permission('sales.config') then raise exception 'Bạn không có quyền cấu hình bán hàng' using errcode = '42501'; end if;
  insert into public.sales_settings (org_id, strict_contract_activation, updated_by) values (v_org, coalesce(p_on, false), auth.uid()) on conflict (org_id) do update set strict_contract_activation = coalesce(p_on, false), updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'sales.settings', 'sales_settings', null, jsonb_build_object('strict_contract_activation', coalesce(p_on, false)));
end $$;

-- Cấu hình chuỗi phê duyệt hợp đồng (quyền sales.config): tối đa 5 bước, tăng dần, chỉ dùng các quyền duyệt hợp lệ
create or replace function public.save_contract_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_steps jsonb := p -> 'contract_approval'; s jsonb; v_prev int := 0; k text;
begin
  if v_org is null or not app.has_permission('sales.config') then raise exception 'Bạn không có quyền cấu hình bán hàng' using errcode = '42501'; end if;
  if jsonb_typeof(v_steps) <> 'array' or jsonb_array_length(v_steps) not between 1 and 5 then raise exception 'Cần từ 1 đến 5 bước phê duyệt hợp đồng' using errcode = '22023'; end if;
  for s in select * from jsonb_array_elements(v_steps) loop
    if (s ->> 'level')::int <= v_prev then raise exception 'Các bước phê duyệt phải tăng dần' using errcode = '22023'; end if;
    v_prev := (s ->> 'level')::int;
    if (s ->> 'step') not in ('business', 'production', 'legal', 'finance', 'executive') then raise exception 'Bước phê duyệt "%" không hợp lệ', s ->> 'step' using errcode = '22023'; end if;
    if (s ->> 'perm') not in ('contracts.approve', 'orders.manage', 'contracts.legal', 'contracts.approve_finance', 'contracts.approve_exec') then raise exception 'Quyền duyệt của bước % không hợp lệ', v_prev using errcode = '22023'; end if;
    for k in select jsonb_object_keys(s) loop
      if k not in ('level', 'step', 'perm', 'label', 'always', 'total_above', 'changed_terms') then raise exception 'Tham số "%" không hợp lệ', k using errcode = '22023'; end if;
    end loop;
    if s ? 'total_above' and (s ->> 'total_above')::numeric < 0 then raise exception 'Ngưỡng giá trị không được âm' using errcode = '22023'; end if;
  end loop;
  insert into public.sales_settings (org_id, contract_approval, updated_by) values (v_org, v_steps, auth.uid())
  on conflict (org_id) do update set contract_approval = excluded.contract_approval, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'sales.settings', 'sales_settings', null, jsonb_build_object('contract_steps', jsonb_array_length(v_steps)));
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['create_contract', 'save_contract', 'contract_send_to_legal', 'contract_legal_review', 'submit_contract', 'decide_contract_approval',
    'withdraw_contract_approval', 'record_contract_signature', 'verify_contract_signature', 'activate_contract', 'set_contract_status', 'save_contract_amendment', 'decide_contract_amendment', 'save_contract_obligation', 'set_contract_obligation_status',
    'record_contract_acceptance', 'update_contract_payment', 'contract_lifecycle', 'expire_contracts', 'contract_renewal', 'save_contract_template', 'approve_contract_template', 'save_contract_clause', 'approve_contract_clause', 'apply_contract_template', 'set_contract_strict', 'save_contract_settings']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
