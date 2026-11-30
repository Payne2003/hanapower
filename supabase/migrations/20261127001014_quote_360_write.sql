-- =====================================================================
-- 1014 · Quotation 360 (ghi): chi tiết, lưu bản nháp (Quote Builder), xem trước giá ở backend, gửi duyệt / duyệt nhiều cấp theo phiên bản,
--        phát hành, phản hồi của khách hàng, phiên bản mới (revise), thu hồi. set_quote_status / create_quote cũ giữ nguyên chữ ký (bao tương thích).
-- Mọi phép tính tiền chạy ở CSDL (numeric, app.line_calc); trạng thái chuyển bằng RPC, ghi nhật ký.
-- =====================================================================

create or replace function app.quote_lock(p_id uuid, p_stamp timestamptz default null) returns public.quotes
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); q public.quotes;
begin
  select * into q from public.quotes where id = p_id and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_quote(p_id) then raise exception 'Không tìm thấy báo giá' using errcode = 'P0002'; end if;
  if p_stamp is not null and q.updated_at is distinct from p_stamp then raise exception 'Báo giá vừa được người khác cập nhật — hãy tải lại trang rồi thử lại' using errcode = '40001'; end if;
  return q;
end $$;
revoke all on function app.quote_lock(uuid, timestamptz) from public, anon, authenticated;

-- Kiểm tra trước khi gửi duyệt / phát hành / lập hợp đồng: trả về danh sách lý do chưa đủ điều kiện (rỗng = được)
create or replace function app.quote_blockers(p_id uuid, p_step text) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes; o public.opportunities; v_out text[] := '{}'; v_sum numeric; t record; v_gate text; a public.accounts; v_fp text; v_appr_fp text;
begin
  select * into q from public.quotes where id = p_id;
  if not found then return array['Không tìm thấy báo giá']; end if;
  select * into o from public.opportunities where id = q.opportunity_id;
  select * into t from app.quote_totals(p_id);
  if p_step in ('submit', 'release') then
    if not exists (select 1 from public.quote_items where quote_id = p_id) then v_out := v_out || 'Báo giá chưa có dòng sản phẩm / dịch vụ'::text; end if;
    if t.total <= 0 then v_out := v_out || 'Tổng giá trị phải lớn hơn 0'::text; end if;
    if q.expiry_date is null then v_out := v_out || 'Chưa có ngày hết hạn'::text; elsif q.expiry_date < app.today() then v_out := v_out || 'Ngày hết hạn đã qua'::text; end if;
    select coalesce(sum(percent), 0) into v_sum from public.quote_payment_lines where quote_id = p_id;
    if v_sum <> 0 and v_sum <> 100 then v_out := v_out || ('Lịch thanh toán cộng ' || v_sum::text || '% (phải đúng 100%)')::text; end if;
    if exists (select 1 from public.quote_items where quote_id = p_id and quantity <= 0) then v_out := v_out || 'Có dòng số lượng ≤ 0'::text; end if;
    if exists (select 1 from public.pipeline_stages s where s.id = o.stage_id and s.kind in ('won', 'lost')) then v_out := v_out || 'Cơ hội đã đóng'::text; end if;
  end if;
  if p_step = 'release' then
    if q.status <> 'approved' then v_out := v_out || 'Báo giá chưa được duyệt'::text; end if;
    select fingerprint into v_appr_fp from public.quote_approvals where quote_id = p_id and status = 'approved' order by decided_at desc limit 1;
    v_fp := app.quote_fingerprint(p_id);
    if v_appr_fp is not null and v_appr_fp <> v_fp then v_out := v_out || 'Nội dung đã thay đổi sau khi duyệt — gửi duyệt lại'::text; end if;
    v_gate := app.opp_gate(q.opportunity_id);
    if v_gate is not null then v_out := v_out || v_gate; end if;
  end if;
  if p_step = 'contract' then
    select * into a from public.accounts where id = o.account_id;
    if q.status <> 'accepted' then v_out := v_out || 'Khách hàng chưa chấp nhận báo giá'::text; end if;
    if not app.quote_is_latest(p_id) then v_out := v_out || 'Không phải phiên bản mới nhất của báo giá'::text; end if;
    if not exists (select 1 from public.quote_acceptances where quote_id = p_id and response = 'accepted') then v_out := v_out || 'Chưa có bản ghi phản hồi chấp nhận của khách'::text; end if;
    if exists (select 1 from public.contracts where opportunity_id = q.opportunity_id and status in ('draft', 'pending', 'active', 'suspended', 'disputed') and deleted_at is null) then v_out := v_out || 'Cơ hội đã có hợp đồng đang mở'::text; end if;
    if nullif(trim(coalesce(a.billing_address, '')), '') is null then v_out := v_out || 'Khách hàng thiếu địa chỉ xuất hóa đơn (thông tin pháp lý)'::text; end if;
  end if;
  return v_out;
end $$;
revoke all on function app.quote_blockers(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Tạo báo giá từ cơ hội (bản gốc v1) — giữ chữ ký cũ, bổ sung giá vốn dòng / điều khoản
-- ---------------------------------------------------------------------
create or replace function public.create_quote(p_opportunity uuid, p_expiry date default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.opportunities%rowtype; v_id uuid; v_code text; v_sub numeric; v_tot numeric; ac public.accounts%rowtype; ct public.contacts%rowtype;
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
  v_code := 'BG' || lpad(app.next_no(v_org, 'quote')::text, 4, '0');
  select coalesce(sum(a.net + a.fee_amount), 0), coalesce(sum(a.total), 0) into v_sub, v_tot
  from public.opportunity_products l cross join lateral app.line_calc(l.unit_price, l.quantity, l.discount_percent, l.fee_percent, l.tax_percent) a where l.opportunity_id = o.id and not l.is_optional;
  insert into public.quotes (org_id, code, opportunity_id, version, owner_id, expiry_date, subtotal, tax_amount, total, recipient_name, billing_address, shipping_address, note, scope_of_work, payment_terms, valid_from)
  values (v_org, v_code, o.id, 1, coalesce(o.owner_id, auth.uid()), coalesce(p_expiry, app.today() + 30), v_sub, v_tot - v_sub, v_tot,
          nullif(trim(coalesce(ct.salutation, '') || ' ' || coalesce(ct.first_name, '') || ' ' || coalesce(ct.last_name, '')), ''),
          ac.billing_address, ac.shipping_address, nullif(trim(coalesce(p_note, '')), ''), nullif(trim(coalesce(o.scope, '')), ''), nullif(trim(coalesce(o.payment_terms, '')), ''), app.today())
  returning id into v_id;
  insert into public.quote_items (org_id, quote_id, position, description, unit, quantity, unit_price, fee_percent, tax_percent, amount, product_id, discount_percent, unit_cost)
  select v_org, v_id, row_number() over (order by position, created_at, id), description, unit, quantity, unit_price, fee_percent, tax_percent, total, product_id, discount_percent, unit_cost
  from public.opportunity_products where opportunity_id = o.id and not is_optional;
  perform app.write_audit(v_org, 'quote.create', 'quote', v_id, jsonb_build_object('code', v_code, 'total', v_tot, 'version', 1));
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Xem trước giá (không ghi): backend tính theo app.line_calc để Quote Builder hiển thị — không tính tiền ở trình duyệt
-- ---------------------------------------------------------------------
create or replace function public.quote_price_preview(p_lines jsonb, p_opportunity uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_cost boolean := app.has_permission('quotes.view_cost'); v_res jsonb; o public.opportunities; v_min jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem báo giá' using errcode = '42501'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then raise exception 'Danh sách dòng không hợp lệ' using errcode = '22023'; end if;
  if p_opportunity is not null then select * into o from public.opportunities where id = p_opportunity and org_id = v_org; end if;
  with l as (select x.ord, (x.v ->> 'product_id')::uuid pid, coalesce((x.v ->> 'quantity')::numeric, 0) qty, coalesce((x.v ->> 'unit_price')::numeric, 0) price, coalesce((x.v ->> 'discount_percent')::numeric, 0) disc,
      coalesce((x.v ->> 'fee_percent')::numeric, 0) fee, coalesce((x.v ->> 'tax_percent')::numeric, 0) tax, coalesce((x.v ->> 'unit_cost')::numeric, 0) cost from jsonb_array_elements(p_lines) with ordinality x(v, ord)),
  c as (select l.*, a.gross, a.discount, a.net, a.fee_amount, a.tax_amount, a.total, pb.min_unit_price, (pb.min_unit_price is not null and round(l.price * (1 - l.disc / 100), 2) < pb.min_unit_price) below_min
    from l cross join lateral app.line_calc(l.price, l.qty, l.disc, l.fee, l.tax) a left join public.price_book_products pb on pb.price_book_id = o.price_book_id and pb.product_id = l.pid)
  select jsonb_build_object('lines', coalesce(jsonb_agg(jsonb_build_object('ord', c.ord, 'gross', c.gross, 'discount', c.discount, 'net', c.net, 'tax', c.tax_amount, 'total', c.total, 'below_min', c.below_min, 'min_unit_price', c.min_unit_price) order by c.ord), '[]'::jsonb),
      'subtotal', coalesce(sum(c.net + c.fee_amount), 0), 'discount', coalesce(sum(c.discount), 0), 'tax', coalesce(sum(c.tax_amount), 0), 'total', coalesce(sum(c.total), 0), 'gross', coalesce(sum(c.gross), 0),
      'cost', case when v_cost then coalesce(sum(c.cost * c.qty), 0) end,
      'profit', case when v_cost and sum(c.cost * c.qty) > 0 then sum(c.net + c.fee_amount) - sum(c.cost * c.qty) end,
      'margin_pct', case when v_cost and sum(c.cost * c.qty) > 0 and sum(c.net + c.fee_amount) > 0 then round((sum(c.net + c.fee_amount) - sum(c.cost * c.qty)) / sum(c.net + c.fee_amount) * 100, 2) end,
      'any_below_min', coalesce(bool_or(c.below_min), false)) into v_res from c;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- Lưu bản nháp: điều khoản + toàn bộ dòng + lịch thanh toán trong một giao dịch (khóa lạc quan theo updated_at)
-- ---------------------------------------------------------------------
create or replace function public.save_quote(p_id uuid, p jsonb default '{}'::jsonb, p_lines jsonb default null, p_payments jsonb default null, p_stamp timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id, p_stamp); v_org uuid := q.org_id; l jsonb; n int := 0; v_cost boolean := app.has_permission('quotes.view_cost'); v_disc_ok boolean := app.has_permission('opportunities.discount');
  v_olds jsonb; v_unit_cost numeric; v_disc numeric; v_price numeric; v_pid uuid; o public.opportunities; v_desc text; v_unit text; v_qty numeric; r jsonb; v_pos int := 0; v_tot numeric; v_new_stamp timestamptz;
begin
  if q.status <> 'draft' then raise exception 'Chỉ sửa được báo giá ở trạng thái nháp — dùng “Tạo phiên bản mới” để chỉnh báo giá đã phát hành' using errcode = '22023'; end if;
  select * into o from public.opportunities where id = q.opportunity_id;
  if p ? 'expiry_date' and nullif(p ->> 'expiry_date', '') is not null and (p ->> 'expiry_date')::date < app.today() then raise exception 'Ngày hết hạn phải từ hôm nay trở đi' using errcode = '22023'; end if;
  if p ? 'delivery_days' and nullif(p ->> 'delivery_days', '') is not null and ((p ->> 'delivery_days')::int < 1 or (p ->> 'delivery_days')::int > 3650) then raise exception 'Thời gian thực hiện không hợp lệ' using errcode = '22023'; end if;
  update public.quotes set
    scope_of_work = case when p ? 'scope_of_work' then nullif(trim(p ->> 'scope_of_work'), '') else scope_of_work end,
    acceptance_criteria = case when p ? 'acceptance_criteria' then nullif(trim(p ->> 'acceptance_criteria'), '') else acceptance_criteria end,
    payment_terms = case when p ? 'payment_terms' then nullif(trim(p ->> 'payment_terms'), '') else payment_terms end,
    delivery_days = case when p ? 'delivery_days' then nullif(p ->> 'delivery_days', '')::int else delivery_days end,
    revision_limit = case when p ? 'revision_limit' then nullif(p ->> 'revision_limit', '')::int else revision_limit end,
    special_payment = case when p ? 'special_payment' then coalesce((p ->> 'special_payment')::boolean, false) else special_payment end,
    expiry_date = case when p ? 'expiry_date' then nullif(p ->> 'expiry_date', '')::date else expiry_date end,
    valid_from = case when p ? 'valid_from' then nullif(p ->> 'valid_from', '')::date else valid_from end,
    recipient_name = case when p ? 'recipient_name' then nullif(trim(p ->> 'recipient_name'), '') else recipient_name end,
    billing_address = case when p ? 'billing_address' then nullif(trim(p ->> 'billing_address'), '') else billing_address end,
    shipping_address = case when p ? 'shipping_address' then nullif(trim(p ->> 'shipping_address'), '') else shipping_address end,
    note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end,
    internal_note = case when p ? 'internal_note' and v_cost then nullif(trim(p ->> 'internal_note'), '') else internal_note end,
    video_spec = case when p ? 'video_spec' and jsonb_typeof(p -> 'video_spec') = 'object' then p -> 'video_spec' else video_spec end
  where id = q.id;
  if p_lines is not null then
    if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then raise exception 'Danh sách dòng không hợp lệ' using errcode = '22023'; end if;
    v_olds := coalesce((select jsonb_object_agg(id::text, jsonb_build_object('d', discount_percent, 'c', unit_cost)) from public.quote_items where quote_id = q.id), '{}'::jsonb);
    delete from public.quote_items where quote_id = q.id;
    for l in select * from jsonb_array_elements(p_lines) loop
      v_pos := v_pos + 1; v_pid := nullif(l ->> 'product_id', '')::uuid; v_qty := coalesce(nullif(l ->> 'quantity', '')::numeric, 0);
      if v_qty <= 0 or v_qty > 1000000 then raise exception 'Dòng % : số lượng phải lớn hơn 0', v_pos using errcode = '22023'; end if;
      v_desc := nullif(trim(coalesce(l ->> 'description', '')), ''); v_unit := nullif(trim(coalesce(l ->> 'unit', '')), '');
      v_price := nullif(l ->> 'unit_price', '')::numeric;
      if v_pid is not null then
        select coalesce(v_desc, p2.name), coalesce(v_unit, (select u.name from public.product_units u where u.id = p2.unit_id)) into v_desc, v_unit from public.products p2 where p2.id = v_pid and p2.org_id = v_org;
        if v_desc is null then raise exception 'Dòng %: không tìm thấy sản phẩm', v_pos using errcode = 'P0002'; end if;
        if v_price is null then select pb.unit_price into v_price from public.price_book_products pb where pb.price_book_id = o.price_book_id and pb.product_id = v_pid; end if;
      end if;
      if v_desc is null then raise exception 'Dòng %: thiếu nội dung', v_pos using errcode = '22023'; end if;
      if v_price is null or v_price < 0 then raise exception 'Dòng %: thiếu đơn giá (chọn bảng giá cho cơ hội hoặc nhập giá)', v_pos using errcode = '22023'; end if;
      v_disc := coalesce(nullif(l ->> 'discount_percent', '')::numeric, 0);
      if v_disc < 0 or v_disc > 100 then raise exception 'Dòng %: chiết khấu phải từ 0 đến 100%%', v_pos using errcode = '22023'; end if;
      if v_disc > 0 and not v_disc_ok and coalesce((v_olds -> coalesce(l ->> 'id', '') ->> 'd')::numeric, -1) <> v_disc then raise exception 'Bạn không có quyền đặt chiết khấu' using errcode = '42501'; end if;
      v_unit_cost := case when v_cost then coalesce(nullif(l ->> 'unit_cost', '')::numeric, 0) else coalesce((v_olds -> coalesce(l ->> 'id', '') ->> 'c')::numeric, 0) end;
      if v_unit_cost < 0 then raise exception 'Dòng %: giá vốn không hợp lệ', v_pos using errcode = '22023'; end if;
      insert into public.quote_items (org_id, quote_id, position, description, unit, quantity, unit_price, fee_percent, tax_percent, amount, product_id, discount_percent, unit_cost, scope_note, video_spec)
      values (v_org, q.id, v_pos, v_desc, v_unit, v_qty, v_price, coalesce(nullif(l ->> 'fee_percent', '')::numeric, 0), coalesce(nullif(l ->> 'tax_percent', '')::numeric, 0), 0, v_pid, v_disc, v_unit_cost,
        nullif(trim(coalesce(l ->> 'scope_note', '')), ''), case when jsonb_typeof(l -> 'video_spec') = 'object' then l -> 'video_spec' end);
    end loop;
  end if;
  if p_payments is not null then
    if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) > 24 then raise exception 'Lịch thanh toán không hợp lệ' using errcode = '22023'; end if;
    delete from public.quote_payment_lines where quote_id = q.id;
    v_pos := 0;
    for r in select * from jsonb_array_elements(p_payments) loop
      v_pos := v_pos + 1;
      insert into public.quote_payment_lines (org_id, quote_id, position, label, percent, due_rule, due_days, note)
      values (v_org, q.id, v_pos, coalesce(nullif(trim(r ->> 'label'), ''), 'Đợt ' || v_pos), (r ->> 'percent')::numeric, coalesce(nullif(r ->> 'due_rule', ''), 'on_acceptance'), nullif(r ->> 'due_days', '')::int, nullif(trim(coalesce(r ->> 'note', '')), ''));
    end loop;
  end if;
  perform app.quote_recalc(q.id);
  select total, updated_at into v_tot, v_new_stamp from public.quotes where id = q.id;
  perform app.write_audit(v_org, 'quote.update', 'quote', q.id, jsonb_build_object('code', q.code, 'version', q.version, 'total', v_tot, 'lines', p_lines is not null, 'payments', p_payments is not null));
  return jsonb_build_object('total', v_tot, 'stamp', v_new_stamp);
end $$;

-- ---------------------------------------------------------------------
-- Gửi duyệt → chuỗi phê duyệt theo PHIÊN BẢN; duyệt tuần tự từng cấp; từ chối → trả về nháp kèm lý do
-- ---------------------------------------------------------------------
create or replace function public.submit_quote(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id); v_org uuid := q.org_id; v_block text[]; v_req jsonb; lv jsonb; v_now timestamptz := clock_timestamp(); v_fp text;
begin
  if q.status <> 'draft' then raise exception 'Chỉ gửi duyệt báo giá ở trạng thái nháp' using errcode = '22023'; end if;
  v_block := app.quote_blockers(q.id, 'submit');
  if array_length(v_block, 1) > 0 then raise exception 'Chưa thể gửi duyệt: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  v_req := app.quote_required_levels(q.id); v_fp := app.quote_fingerprint(q.id);
  if jsonb_array_length(v_req) = 0 then v_req := jsonb_build_array(jsonb_build_object('level', 1, 'perm', 'quotes.approve_l1', 'label', 'Trưởng nhóm kinh doanh', 'reasons', jsonb_build_array('Bắt buộc theo quy trình'))); end if;
  update public.quote_approvals set status = 'cancelled' where quote_id = q.id and status = 'pending';
  for lv in select * from jsonb_array_elements(v_req) loop
    insert into public.quote_approvals (org_id, quote_id, level, perm, label, reasons, fingerprint, requested_at) values (v_org, q.id, (lv ->> 'level')::int, lv ->> 'perm', lv ->> 'label', array(select jsonb_array_elements_text(lv -> 'reasons')), v_fp, v_now);
  end loop;
  update public.quotes set status = 'pending_approval' where id = q.id;
  perform app.notify_permission(v_org, (v_req -> 0 ->> 'perm'), 'quote_pending', 'Báo giá ' || q.code || ' (v' || q.version || ') chờ duyệt — ' || (v_req -> 0 ->> 'label'), '/bao-gia?chon=' || q.id::text);
  perform app.write_audit(v_org, 'quote.submit', 'quote', q.id, jsonb_build_object('code', q.code, 'version', q.version, 'levels', (select jsonb_agg(x ->> 'level') from jsonb_array_elements(v_req) x), 'total', q.total));
  return v_req;
end $$;

create or replace function public.decide_quote_approval(p_quote uuid, p_decision text, p_comment text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_quote); v_org uuid := q.org_id; s public.quote_approvals; v_next public.quote_approvals; v_ok boolean; v_fp text;
begin
  if p_decision not in ('approve', 'reject') then raise exception 'Quyết định không hợp lệ' using errcode = '22023'; end if;
  if q.status <> 'pending_approval' then raise exception 'Báo giá không ở trạng thái chờ duyệt' using errcode = '22023'; end if;
  select * into s from public.quote_approvals where quote_id = q.id and status = 'pending' order by level limit 1 for update;
  if not found then raise exception 'Không có bước phê duyệt nào đang chờ' using errcode = '22023'; end if;
  v_ok := app.has_permission(s.perm) or (s.level = 1 and (app.has_permission('projects.manage_all') or app.has_permission('finance.approve')));
  if not v_ok then raise exception 'Bạn không có quyền duyệt cấp % (%)', s.level, s.label using errcode = '42501'; end if;
  if s.requested_by is not distinct from auth.uid() and not (app.has_permission('quotes.approve_l2') or app.has_permission('quotes.approve_finance') or app.has_permission('quotes.approve_exec')) then
    raise exception 'Người gửi duyệt không tự duyệt báo giá của mình — cần quản lý hoặc cấp cao hơn duyệt' using errcode = '42501';
  end if;
  v_fp := app.quote_fingerprint(q.id);
  if s.fingerprint is distinct from v_fp then raise exception 'Nội dung báo giá đã thay đổi sau khi gửi duyệt — hãy gửi duyệt lại' using errcode = '22023'; end if;
  if p_decision = 'reject' then
    if nullif(trim(coalesce(p_comment, '')), '') is null then raise exception 'Cần ghi lý do từ chối' using errcode = '22023'; end if;
    update public.quote_approvals set status = 'rejected', decided_by = auth.uid(), decided_at = now(), comment = trim(p_comment) where id = s.id;
    update public.quote_approvals set status = 'cancelled' where quote_id = q.id and status = 'pending';
    update public.quotes set status = 'draft' where id = q.id;
    if q.owner_id is not null then perform app.notify_direct(v_org, q.owner_id, 'quote_rejected', 'Báo giá ' || q.code || ' bị từ chối duyệt: ' || trim(p_comment), '/bao-gia?chon=' || q.id::text); end if;
    perform app.write_audit(v_org, 'quote.approval', 'quote', q.id, jsonb_build_object('level', s.level, 'decision', 'reject', 'comment', trim(p_comment)));
    return 'rejected';
  end if;
  update public.quote_approvals set status = 'approved', decided_by = auth.uid(), decided_at = now(), comment = nullif(trim(coalesce(p_comment, '')), '') where id = s.id;
  select * into v_next from public.quote_approvals where quote_id = q.id and status = 'pending' order by level limit 1;
  perform app.write_audit(v_org, 'quote.approval', 'quote', q.id, jsonb_build_object('level', s.level, 'decision', 'approve', 'comment', nullif(trim(coalesce(p_comment, '')), '')));
  if v_next.id is null then
    update public.quotes set status = 'approved' where id = q.id;
    if q.owner_id is not null then perform app.notify_direct(v_org, q.owner_id, 'quote_approved', 'Báo giá ' || q.code || ' đã được duyệt đủ các cấp — có thể gửi khách', '/bao-gia?chon=' || q.id::text); end if;
    return 'approved';
  end if;
  perform app.notify_permission(v_org, v_next.perm, 'quote_pending', 'Báo giá ' || q.code || ' (v' || q.version || ') chờ duyệt — ' || v_next.label, '/bao-gia?chon=' || q.id::text);
  return 'next_level';
end $$;

create or replace function public.cancel_quote_approval(p_quote uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_quote);
begin
  if q.status not in ('pending_approval', 'approved') then raise exception 'Báo giá không ở trạng thái chờ duyệt / đã duyệt' using errcode = '22023'; end if;
  if not (q.owner_id = auth.uid() or q.created_by = auth.uid() or app.has_permission('projects.manage_all')) then raise exception 'Chỉ người phụ trách hoặc quản lý được rút lại' using errcode = '42501'; end if;
  update public.quote_approvals set status = 'cancelled' where quote_id = q.id and status in ('pending', 'approved');
  update public.quotes set status = 'draft', approved_at = null where id = q.id;
  perform app.write_audit(q.org_id, 'quote.approval_cancel', 'quote', q.id, jsonb_build_object('code', q.code, 'from', q.status));
end $$;

-- ---------------------------------------------------------------------
-- Phát hành (gửi khách) — chỉ khi đã duyệt, nội dung khớp bản đã duyệt, qua cổng phê duyệt cơ hội; trigger chụp bản điều kiện bất biến
-- ---------------------------------------------------------------------
create or replace function public.release_quote(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id); v_block text[];
begin
  if q.status <> 'approved' then raise exception 'Chỉ phát hành báo giá đã duyệt' using errcode = '22023'; end if;
  v_block := app.quote_blockers(q.id, 'release');
  if array_length(v_block, 1) > 0 then raise exception 'Chưa thể phát hành: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  update public.quotes set status = 'sent' where id = q.id;
  perform app.write_audit(q.org_id, 'quote.release', 'quote', q.id, jsonb_build_object('code', q.code, 'version', q.version, 'total', q.total));
end $$;

-- ---------------------------------------------------------------------
-- Phản hồi của khách hàng (chấp nhận / từ chối / thương lượng) có bản ghi + bằng chứng; chỉ phiên bản mới nhất còn hiệu lực
-- ---------------------------------------------------------------------
create or replace function public.record_quote_response(p_id uuid, p_response text, p_by text default null, p_on date default null, p_method text default 'other', p_note text default null, p_file uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id); v_id uuid; v_on date := coalesce(p_on, app.today());
begin
  if p_response not in ('accepted', 'rejected', 'negotiating') then raise exception 'Phản hồi không hợp lệ' using errcode = '22023'; end if;
  if p_method not in ('email', 'meeting', 'phone', 'signed_copy', 'portal', 'other') then raise exception 'Hình thức phản hồi không hợp lệ' using errcode = '22023'; end if;
  if q.status not in ('sent', 'negotiating') then raise exception 'Chỉ ghi nhận phản hồi cho báo giá đã gửi / đang thương lượng (hiện: %)', q.status using errcode = '22023'; end if;
  if not app.quote_is_latest(q.id) then raise exception 'Báo giá này đã được thay bằng phiên bản mới — không chấp nhận phiên bản cũ' using errcode = '22023'; end if;
  if v_on > app.today() then raise exception 'Ngày phản hồi không được ở tương lai' using errcode = '22023'; end if;
  if p_response = 'accepted' and q.expiry_date is not null and q.expiry_date < v_on then raise exception 'Báo giá đã hết hạn (%) — tạo phiên bản mới để khách xác nhận lại', to_char(q.expiry_date, 'DD/MM/YYYY') using errcode = '22023'; end if;
  if p_response in ('rejected', 'negotiating') and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Cần ghi nội dung phản hồi / lý do' using errcode = '22023'; end if;
  if p_response = 'accepted' and p_method <> 'other' and nullif(trim(coalesce(p_by, '')), '') is null then raise exception 'Cần ghi người xác nhận phía khách hàng' using errcode = '22023'; end if;
  if p_file is not null and not exists (select 1 from public.crm_files f where f.id = p_file and f.entity_type = 'quote' and f.entity_id = q.id and f.deleted_at is null) then raise exception 'Tệp bằng chứng không thuộc báo giá này' using errcode = '22023'; end if;
  insert into public.quote_acceptances (org_id, quote_id, response, responded_by_name, responded_on, method, note, evidence_file_id, fingerprint)
  values (q.org_id, q.id, p_response, nullif(trim(coalesce(p_by, '')), ''), v_on, p_method, nullif(trim(coalesce(p_note, '')), ''), p_file, app.quote_fingerprint(q.id)) returning id into v_id;
  update public.quotes set status = p_response::public.quote_status, accepted_at = case when p_response = 'accepted' then now() else null end where id = q.id;
  perform app.write_audit(q.org_id, 'quote.response', 'quote', q.id, jsonb_build_object('code', q.code, 'version', q.version, 'response', p_response, 'method', p_method));
  if q.owner_id is not null and q.owner_id is distinct from auth.uid() then perform app.notify_direct(q.org_id, q.owner_id, 'quote_response', 'Khách ' || (case p_response when 'accepted' then 'chấp nhận' when 'rejected' then 'từ chối' else 'thương lượng' end) || ' báo giá ' || q.code, '/bao-gia?chon=' || q.id::text); end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Phiên bản mới (v2, v3…): sao chép dòng / điều khoản / lịch thanh toán; phiên bản cũ đang hiệu lực chuyển “bị thay thế”
-- ---------------------------------------------------------------------
create or replace function public.revise_quote(p_id uuid, p_reason text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id); v_new uuid; v_ver int; v_code text;
begin
  if q.status not in ('approved', 'sent', 'negotiating', 'rejected', 'expired') then raise exception 'Chỉ tạo phiên bản mới từ báo giá đã duyệt / đã gửi / thương lượng / bị từ chối / hết hạn (hiện: %)', q.status using errcode = '22023'; end if;
  if not app.quote_is_latest(q.id) then raise exception 'Chỉ tạo phiên bản mới từ phiên bản mới nhất' using errcode = '22023'; end if;
  if exists (select 1 from public.contracts where quote_id = q.id and deleted_at is null and status not in ('cancelled')) then raise exception 'Báo giá đã có hợp đồng — dùng phụ lục hợp đồng để thay đổi' using errcode = '22023'; end if;
  if exists (select 1 from public.pipeline_stages s join public.opportunities o on o.stage_id = s.id where o.id = q.opportunity_id and s.kind in ('won', 'lost')) then raise exception 'Cơ hội đã đóng' using errcode = '22023'; end if;
  select max(version) + 1 into v_ver from public.quotes where root_id = q.root_id;
  v_code := (select code from public.quotes where id = q.root_id) || '-V' || v_ver;
  insert into public.quotes (org_id, code, opportunity_id, version, root_id, parent_id, owner_id, expiry_date, subtotal, tax_amount, total, recipient_name, billing_address, shipping_address, note, scope_of_work, delivery_days,
    acceptance_criteria, payment_terms, valid_from, revision_limit, special_payment, internal_note, video_spec)
  values (q.org_id, v_code, q.opportunity_id, v_ver, q.root_id, q.id, q.owner_id, greatest(coalesce(q.expiry_date, app.today()), app.today()) + case when q.expiry_date is null or q.expiry_date < app.today() then 30 else 0 end,
    q.subtotal, q.tax_amount, q.total, q.recipient_name, q.billing_address, q.shipping_address, q.note, q.scope_of_work, q.delivery_days, q.acceptance_criteria, q.payment_terms, app.today(), q.revision_limit, q.special_payment, q.internal_note, q.video_spec)
  returning id into v_new;
  insert into public.quote_items (org_id, quote_id, position, description, unit, quantity, unit_price, fee_percent, tax_percent, amount, product_id, discount_percent, unit_cost, scope_note, video_spec)
  select org_id, v_new, position, description, unit, quantity, unit_price, fee_percent, tax_percent, amount, product_id, discount_percent, unit_cost, scope_note, video_spec from public.quote_items where quote_id = q.id;
  insert into public.quote_payment_lines (org_id, quote_id, position, label, percent, due_rule, due_days, note) select org_id, v_new, position, label, percent, due_rule, due_days, note from public.quote_payment_lines where quote_id = q.id;
  if q.status in ('approved', 'sent', 'negotiating') then
    update public.quote_approvals set status = 'cancelled' where quote_id = q.id and status = 'pending';
    update public.quotes set status = 'superseded' where id = q.id;
  end if;
  perform app.write_audit(q.org_id, 'quote.revise', 'quote', v_new, jsonb_build_object('from', q.code, 'from_version', q.version, 'version', v_ver, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
  return v_new;
end $$;

create or replace function public.revoke_quote(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id);
begin
  if not app.has_permission('quotes.revoke') then raise exception 'Bạn không có quyền thu hồi báo giá' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi lý do thu hồi' using errcode = '22023'; end if;
  if q.status in ('revoked', 'superseded') then raise exception 'Báo giá đã thu hồi / đã bị thay thế' using errcode = '22023'; end if;
  if exists (select 1 from public.contracts where quote_id = q.id and deleted_at is null and status not in ('cancelled')) then raise exception 'Báo giá đã có hợp đồng — không thu hồi được' using errcode = '22023'; end if;
  update public.quote_approvals set status = 'cancelled' where quote_id = q.id and status = 'pending';
  update public.quotes set status = 'revoked', revoked_reason = trim(p_reason), revoked_at = now(), revoked_by = auth.uid() where id = q.id;
  perform app.write_audit(q.org_id, 'quote.revoke', 'quote', q.id, jsonb_build_object('code', q.code, 'version', q.version, 'reason', trim(p_reason), 'from', q.status));
end $$;

-- ---------------------------------------------------------------------
-- set_quote_status (cũ) → bao tương thích: mọi đường chuyển trạng thái đi qua các RPC chuẩn ở trên
-- ---------------------------------------------------------------------
create or replace function public.set_quote_status(p_id uuid, p_status public.quote_status) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes := app.quote_lock(p_id);
begin
  if q.status = p_status then return; end if;
  if q.status = 'draft' and p_status = 'pending_approval' then perform public.submit_quote(p_id);
  elsif q.status = 'pending_approval' and p_status = 'approved' then perform public.decide_quote_approval(p_id, 'approve', null);
  elsif q.status = 'pending_approval' and p_status = 'draft' then perform public.cancel_quote_approval(p_id);
  elsif q.status = 'approved' and p_status = 'draft' then perform public.cancel_quote_approval(p_id);
  elsif q.status = 'approved' and p_status = 'sent' then perform public.release_quote(p_id);
  elsif q.status in ('sent', 'negotiating') and p_status = 'accepted' then perform public.record_quote_response(p_id, 'accepted', null, null, 'other', 'Ghi nhận nhanh (không kèm bằng chứng)');
  elsif q.status in ('sent', 'negotiating') and p_status = 'rejected' then perform public.record_quote_response(p_id, 'rejected', null, null, 'other', 'Ghi nhận nhanh: khách từ chối');
  elsif q.status = 'sent' and p_status = 'negotiating' then perform public.record_quote_response(p_id, 'negotiating', null, null, 'other', 'Khách đề nghị thương lượng');
  elsif q.status in ('sent', 'negotiating') and p_status = 'expired' then update public.quotes set status = 'expired' where id = p_id; perform app.write_audit(q.org_id, 'quote.status', 'quote', q.id, jsonb_build_object('from', q.status, 'to', 'expired'));
  elsif q.status in ('rejected', 'expired') and p_status = 'draft' then update public.quotes set status = 'draft' where id = p_id; perform app.write_audit(q.org_id, 'quote.status', 'quote', q.id, jsonb_build_object('from', q.status, 'to', 'draft'));
  else raise exception 'Không chuyển báo giá từ "%" sang "%" được', q.status, p_status using errcode = '22023'; end if;
end $$;

-- Lập hợp đồng chỉ từ phiên bản mới nhất, đã được khách chấp nhận hợp lệ, đủ thông tin pháp lý / thương mại
create or replace function public.create_contract(p_quote uuid, p_effective date default null, p_expiry date default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); q public.quotes%rowtype; v_id uuid; v_code text; v_months int; v_block text[]; v_gate text;
begin
  select * into q from public.quotes where id = p_quote and org_id = v_org and deleted_at is null;
  if not found then raise exception 'Không tìm thấy báo giá' using errcode = 'P0002'; end if;
  if q.status <> 'accepted' then raise exception 'Chỉ lập hợp đồng từ báo giá khách đã chấp nhận' using errcode = '22023'; end if;
  v_block := app.quote_blockers(q.id, 'contract');
  if array_length(v_block, 1) > 0 then raise exception 'Chưa thể lập hợp đồng: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  if p_effective is not null and p_expiry is not null and p_expiry < p_effective then raise exception 'Ngày hết hạn phải sau ngày hiệu lực' using errcode = '22023'; end if;
  if p_effective is not null and p_expiry is not null then v_months := greatest(1, round((p_expiry - p_effective) / 30.0)::int); end if;
  v_code := 'HD' || lpad(app.next_no(v_org, 'contract')::text, 4, '0');
  insert into public.contracts (org_id, code, opportunity_id, quote_id, effective_date, expiry_date, duration_months, initial_value, current_value, note)
  values (v_org, v_code, q.opportunity_id, q.id, p_effective, p_expiry, v_months, q.total, q.total, nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;
  perform app.write_audit(v_org, 'contract.create', 'contract', v_id, jsonb_build_object('code', v_code, 'value', q.total, 'quote', q.code, 'quote_version', q.version));
  return v_id;
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['create_quote', 'quote_price_preview', 'save_quote', 'submit_quote', 'decide_quote_approval', 'cancel_quote_approval',
    'release_quote', 'record_quote_response', 'revise_quote', 'revoke_quote', 'set_quote_status', 'create_contract']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
