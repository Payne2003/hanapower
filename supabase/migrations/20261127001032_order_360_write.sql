-- =====================================================================
-- Order 360 — ghi: tạo đơn từ hợp đồng (phân bổ không vượt cam kết, idempotent), xác nhận, kế hoạch (WBS), nguồn lực, QC, chỉnh sửa, bàn giao, nghiệm thu (sổ chung với hợp đồng), video, tạm dừng / hủy / hoàn thành
-- =====================================================================
create or replace function app.order_lock(p_id uuid, p_stamp timestamptz default null) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); o public.orders;
begin
  select * into o from public.orders where id = p_id and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_order(p_id) then raise exception 'Không tìm thấy đơn hàng' using errcode = 'P0002'; end if;
  if p_stamp is not null and o.updated_at is distinct from p_stamp then raise exception 'Đơn hàng vừa được người khác cập nhật — hãy tải lại trang rồi thử lại' using errcode = '40001'; end if;
  return o;
end $$;
revoke all on function app.order_lock(uuid, timestamptz) from public, anon, authenticated;

-- Đồng bộ trạng thái đơn hàng từ trạng thái các dòng (chỉ khi đơn đang trong chuỗi thực hiện)
create or replace function app.order_sync(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_to public.order_status;
begin
  select * into o from public.orders where id = p_id;
  if not found or o.status in ('draft', 'cancelled', 'on_hold', 'completed') then return; end if;
  v_to := app.order_derive(p_id);
  if v_to is not null and v_to is distinct from o.status then
    update public.orders set status = v_to, delivered_at = case when v_to in ('delivered', 'accepted') then coalesce(delivered_at, now()) else delivered_at end,
      accepted_at = case when v_to = 'accepted' then coalesce(accepted_at, now()) else null end, updated_at = now() where id = p_id;
    perform app.write_audit(o.org_id, 'order.status', 'order', o.id, jsonb_build_object('code', o.code, 'from', o.status, 'to', v_to, 'auto', true));
  end if;
end $$;
revoke all on function app.order_sync(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Tạo đơn hàng từ hợp đồng: phân bổ theo dòng, KHÔNG vượt số lượng cam kết (trigger khóa dòng hợp đồng), idempotent theo khóa yêu cầu
-- ---------------------------------------------------------------------
create or replace function public.create_order_from_contract(p_contract uuid, p_items jsonb default null, p_due date default null, p_note text default null, p_key text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); c public.contracts; v_id uuid; v_code text; l jsonb; ci public.contract_items; v_q numeric; v_pos int := 0; v_used numeric; v_proj uuid; v_key text := nullif(trim(coalesce(p_key, '')), '');
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền tạo đơn hàng' using errcode = '42501'; end if;
  if v_key is not null then
    select id into v_id from public.orders where org_id = v_org and request_key = v_key and deleted_at is null;
    if found then return v_id; end if; -- gửi lại cùng yêu cầu: trả về đơn đã tạo, không tạo thêm
  end if;
  select * into c from public.contracts where id = p_contract and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_contract(p_contract) then raise exception 'Không tìm thấy hợp đồng' using errcode = 'P0002'; end if;
  if c.status <> 'active' then raise exception 'Chỉ tạo đơn hàng từ hợp đồng đang hiệu lực' using errcode = '22023'; end if;
  if p_items is not null and (jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 300) then raise exception 'Danh sách dòng phân bổ không hợp lệ' using errcode = '22023'; end if;
  select id into v_proj from public.projects where contract_id = c.id and deleted_at is null order by created_at limit 1;
  v_code := 'DH' || lpad(app.next_no(v_org, 'order')::text, 4, '0');
  insert into public.orders (org_id, code, contract_id, total, note, due_date, project_id, request_key, start_date) values (v_org, v_code, c.id, 0, nullif(trim(coalesce(p_note, '')), ''), p_due, v_proj, v_key, app.today()) returning id into v_id;
  if p_items is null then
    for ci in select * from public.contract_items where contract_id = c.id order by position loop
      select ci.quantity - coalesce(sum(x.quantity), 0) into v_q from public.order_items x join public.orders ox on ox.id = x.order_id where x.contract_item_id = ci.id and x.status <> 'cancelled' and ox.status <> 'cancelled' and ox.deleted_at is null and ox.id <> v_id;
      if v_q > 0 then
        v_pos := v_pos + 1;
        insert into public.order_items (org_id, order_id, contract_item_id, position, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, unit_cost, due_date)
        values (v_org, v_id, ci.id, v_pos, ci.description, ci.unit, v_q, ci.unit_price, ci.discount_percent, ci.fee_percent, ci.tax_percent, ci.unit_cost, p_due);
      end if;
    end loop;
    if v_pos = 0 then raise exception 'Hợp đồng đã được phân bổ hết số lượng vào các đơn hàng khác' using errcode = '22023'; end if;
  else
    for l in select * from jsonb_array_elements(p_items) loop
      select * into ci from public.contract_items where id = nullif(l ->> 'contract_item_id', '')::uuid and contract_id = c.id;
      if not found then raise exception 'Dòng hợp đồng không thuộc hợp đồng này' using errcode = '22023'; end if;
      v_q := nullif(l ->> 'quantity', '')::numeric;
      if v_q is null or v_q <= 0 then raise exception 'Số lượng phân bổ dòng "%" phải lớn hơn 0', ci.description using errcode = '22023'; end if;
      if exists (select 1 from public.order_items x where x.order_id = v_id and x.contract_item_id = ci.id) then raise exception 'Dòng hợp đồng "%" bị lặp trong yêu cầu', ci.description using errcode = '22023'; end if;
      v_pos := v_pos + 1;
      insert into public.order_items (org_id, order_id, contract_item_id, position, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, unit_cost, due_date)
      values (v_org, v_id, ci.id, v_pos, ci.description, ci.unit, v_q, ci.unit_price, ci.discount_percent, ci.fee_percent, ci.tax_percent, ci.unit_cost, p_due); -- trigger chặn vượt cam kết
    end loop;
  end if;
  perform app.write_audit(v_org, 'order.create', 'order', v_id, jsonb_build_object('code', v_code, 'contract', c.code, 'items', v_pos));
  return v_id;
end $$;

-- create_order (cũ): giữ chữ ký; phân bổ toàn bộ số lượng còn lại. Tổng tuỳ ý thấp hơn không còn hỗ trợ (dùng phân bổ theo dòng).
create or replace function public.create_order(p_contract uuid, p_total numeric default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sum numeric;
begin
  v_id := public.create_order_from_contract(p_contract, null, null, p_note, null);
  select total into v_sum from public.orders where id = v_id;
  if p_total is not null and p_total > 0 and abs(p_total - v_sum) > 0.5 then
    if p_total > v_sum then raise exception 'Giá trị đơn hàng phải lớn hơn 0 và không vượt giá trị hợp đồng' using errcode = '22023'; end if;
    raise exception 'Đơn hàng được phân bổ theo dòng hợp đồng — dùng “Tạo đơn hàng” để chọn dòng / số lượng thay vì nhập tổng' using errcode = '22023';
  end if;
  return v_id;
end $$;

create or replace function public.save_order(p_id uuid, p jsonb, p_stamp timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_id, p_stamp); v_cost boolean := app.has_permission('orders.view_cost'); v_start date; v_due date; v_pri text; v_new public.orders; v_lead uuid;
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền sửa đơn hàng' using errcode = '42501'; end if;
  if o.status in ('cancelled', 'completed') then raise exception 'Đơn hàng đã đóng — không sửa được' using errcode = '22023'; end if;
  v_start := case when p ? 'start_date' then nullif(p ->> 'start_date', '')::date else o.start_date end; v_due := case when p ? 'due_date' then nullif(p ->> 'due_date', '')::date else o.due_date end;
  if v_start is not null and v_due is not null and v_due < v_start then raise exception 'Hạn giao phải sau ngày bắt đầu' using errcode = '22023'; end if;
  v_pri := coalesce(nullif(p ->> 'priority', ''), o.priority); if v_pri not in ('low', 'normal', 'high', 'urgent') then raise exception 'Mức ưu tiên không hợp lệ' using errcode = '22023'; end if;
  v_lead := case when p ? 'production_lead_id' then nullif(p ->> 'production_lead_id', '')::uuid else o.production_lead_id end;
  if v_lead is not null and not exists (select 1 from public.profiles where id = v_lead and org_id = o.org_id) then raise exception 'Người phụ trách sản xuất không hợp lệ' using errcode = '22023'; end if;
  update public.orders set start_date = v_start, due_date = v_due, priority = v_pri, production_lead_id = v_lead,
    note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end, customer_note = case when p ? 'customer_note' then nullif(trim(p ->> 'customer_note'), '') else customer_note end,
    internal_note = case when p ? 'internal_note' and v_cost then nullif(trim(p ->> 'internal_note'), '') else internal_note end,
    shipping_address = case when p ? 'shipping_address' then nullif(trim(p ->> 'shipping_address'), '') else shipping_address end, updated_at = clock_timestamp() where id = o.id returning * into v_new;
  perform app.write_audit(o.org_id, 'order.update', 'order', o.id, jsonb_build_object('code', o.code));
  return jsonb_build_object('stamp', v_new.updated_at);
end $$;

-- Phân bổ lại số lượng theo dòng (đơn chưa vào sản xuất): thêm / đổi số lượng / bỏ dòng; vẫn không vượt cam kết
create or replace function public.order_set_items(p_order uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_order); l jsonb; ci public.contract_items; it public.order_items; v_q numeric; v_pos int; v_del numeric; v_acc numeric;
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền phân bổ đơn hàng' using errcode = '42501'; end if;
  if o.status not in ('draft', 'active', 'ready', 'in_production', 'quality_check', 'customer_review', 'revision', 'partial_delivery', 'on_hold') then raise exception 'Đơn hàng ở trạng thái này không đổi phân bổ được' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 300 then raise exception 'Danh sách dòng phân bổ không hợp lệ' using errcode = '22023'; end if;
  select coalesce(max(position), 0) into v_pos from public.order_items where order_id = o.id;
  for l in select * from jsonb_array_elements(p_items) loop
    select * into ci from public.contract_items where id = nullif(l ->> 'contract_item_id', '')::uuid and contract_id = o.contract_id;
    if not found then raise exception 'Dòng hợp đồng không thuộc hợp đồng của đơn này' using errcode = '22023'; end if;
    v_q := coalesce(nullif(l ->> 'quantity', '')::numeric, 0);
    select * into it from public.order_items where order_id = o.id and contract_item_id = ci.id for update;
    if found then
      select coalesce(sum(quantity) filter (where status <> 'rejected'), 0) into v_del from public.order_deliveries where order_item_id = it.id;
      select coalesce(sum(quantity) filter (where status = 'accepted'), 0) into v_acc from public.contract_acceptances where order_item_id = it.id;
      if v_q <= 0 then
        if it.status not in ('planned', 'cancelled') or v_del > 0 or v_acc > 0 then raise exception 'Dòng "%" đã sản xuất / bàn giao / nghiệm thu — không bỏ phân bổ được', it.description using errcode = '22023'; end if;
        update public.order_items set status = 'cancelled' where id = it.id;
      else
        if v_q < greatest(v_del, v_acc) then raise exception 'Số lượng dòng "%" không được thấp hơn số đã bàn giao / nghiệm thu (%)', it.description, greatest(v_del, v_acc) using errcode = '22023'; end if;
        update public.order_items set quantity = v_q, status = case when status = 'cancelled' then 'planned' else status end where id = it.id; -- trigger kiểm không vượt cam kết
      end if;
    elsif v_q > 0 then
      v_pos := v_pos + 1;
      insert into public.order_items (org_id, order_id, contract_item_id, position, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, unit_cost, due_date)
      values (o.org_id, o.id, ci.id, v_pos, ci.description, ci.unit, v_q, ci.unit_price, ci.discount_percent, ci.fee_percent, ci.tax_percent, ci.unit_cost, o.due_date);
    end if;
  end loop;
  if not exists (select 1 from public.order_items where order_id = o.id and status <> 'cancelled') then raise exception 'Đơn hàng phải còn ít nhất một dòng — dùng “Hủy đơn hàng” nếu không còn thực hiện' using errcode = '22023'; end if;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.allocate', 'order', o.id, jsonb_build_object('code', o.code));
end $$;

-- Xác nhận đơn hàng (chuyển từ chờ xác nhận sang thực hiện)
create or replace function app.order_confirm(p_id uuid, p_legacy boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_id); v_block text[]; v_to public.order_status;
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền xác nhận đơn hàng' using errcode = '42501'; end if;
  if o.status = 'active' and p_legacy then return; end if;
  v_block := app.order_checks(o.id, 'confirm');
  if p_legacy then v_block := array(select x from unnest(v_block) x where x not like 'Chưa có hạn giao%'); end if;
  if coalesce(array_length(v_block, 1), 0) > 0 then raise exception 'Chưa đủ điều kiện xác nhận: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  update public.orders set status = 'active', activated_at = now(), confirmed_at = now(), updated_at = clock_timestamp() where id = o.id;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.confirm', 'order', o.id, jsonb_build_object('code', o.code));
  perform app.notify_permission(o.org_id, 'orders.assign', 'order_confirm', 'Đơn hàng ' || o.code || ' đã xác nhận — cần phân công và lập kế hoạch', '/don-hang?chon=' || o.id::text);
end $$;
create or replace function public.order_confirm(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.order_confirm(p_id, false); end $$;

create or replace function public.order_hold(p_id uuid, p_reason text, p_resume boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_id);
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền tạm dừng / tiếp tục đơn hàng' using errcode = '42501'; end if;
  if not p_resume then
    if o.status not in ('active', 'ready', 'in_production', 'quality_check', 'customer_review', 'revision') then raise exception 'Đơn hàng ở trạng thái này không tạm dừng được' using errcode = '22023'; end if;
    if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi lý do tạm dừng' using errcode = '22023'; end if;
    update public.orders set status_before_hold = o.status, status = 'on_hold', hold_reason = trim(p_reason), updated_at = clock_timestamp() where id = o.id;
    perform app.write_audit(o.org_id, 'order.hold', 'order', o.id, jsonb_build_object('code', o.code, 'reason', trim(p_reason)));
  else
    if o.status <> 'on_hold' then raise exception 'Đơn hàng không ở trạng thái tạm dừng' using errcode = '22023'; end if;
    update public.orders set status = coalesce(status_before_hold, 'active'), status_before_hold = null, hold_reason = null, updated_at = clock_timestamp() where id = o.id;
    perform app.order_sync(o.id);
    perform app.write_audit(o.org_id, 'order.resume', 'order', o.id, jsonb_build_object('code', o.code));
  end if;
end $$;

create or replace function app.order_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_id); v_block text[];
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền hủy đơn hàng' using errcode = '42501'; end if;
  if o.status = 'cancelled' then return; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi lý do hủy đơn hàng' using errcode = '22023'; end if;
  v_block := app.order_checks(o.id, 'cancel');
  if coalesce(array_length(v_block, 1), 0) > 0 then raise exception 'Không hủy được đơn hàng: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  update public.order_items set status = 'cancelled' where order_id = o.id and status <> 'cancelled'; -- giải phóng số lượng đã phân bổ cho đơn khác
  update public.orders set status = 'cancelled', cancel_reason = trim(p_reason), updated_at = clock_timestamp() where id = o.id;
  perform app.write_audit(o.org_id, 'order.cancel', 'order', o.id, jsonb_build_object('code', o.code, 'reason', trim(p_reason)));
end $$;
create or replace function public.order_cancel(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.order_cancel(p_id, p_reason); end $$;

create or replace function public.order_complete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_id); v_block text[];
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền hoàn thành đơn hàng' using errcode = '42501'; end if;
  if o.status = 'completed' then return; end if;
  v_block := app.order_checks(o.id, 'complete');
  if coalesce(array_length(v_block, 1), 0) > 0 then raise exception 'Chưa đủ điều kiện hoàn thành: %', array_to_string(v_block, '; ') using errcode = '22023'; end if;
  update public.orders set status = 'completed', completed_at = now(), updated_at = clock_timestamp() where id = o.id;
  perform app.write_audit(o.org_id, 'order.complete', 'order', o.id, jsonb_build_object('code', o.code));
end $$;

-- set_order_status (cũ): tương thích; kích hoạt = xác nhận, hủy = hủy có lý do mặc định; các trạng thái khác do hệ thống suy ra từ dòng
create or replace function public.set_order_status(p_id uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status = 'active' then perform app.order_confirm(p_id, true);
  elsif p_status = 'cancelled' then perform app.order_cancel(p_id, 'Hủy từ màn hình cũ');
  elsif p_status = 'completed' then perform public.order_complete(p_id);
  else raise exception 'Trạng thái này do hệ thống suy ra từ tiến độ các dòng — dùng thao tác trên đơn hàng (xác nhận / tạm dừng / hủy / hoàn thành)' using errcode = '22023'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Phân công, kế hoạch (WBS), nguồn lực
-- ---------------------------------------------------------------------
create or replace function app.order_task(p_order public.orders, p_title text, p_owner uuid, p_due date, p_content text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_task uuid;
begin
  if p_owner is null then return null; end if;
  insert into public.tasks (org_id, title, task_type, priority, scheduled_at, content, related_type, related_id, created_by)
  values (p_order.org_id, left('[' || p_order.code || '] ' || p_title, 200), 'to_do', case p_order.priority when 'urgent' then 'urgent' when 'high' then 'high' when 'low' then 'low' else 'normal' end::public.task_priority,
    case when p_due is not null then (p_due + time '17:00') at time zone 'Asia/Ho_Chi_Minh' end, p_content, 'order', p_order.id, auth.uid()) returning id into v_task;
  insert into public.task_assignees (org_id, task_id, user_id) values (p_order.org_id, v_task, p_owner);
  return v_task;
end $$;
revoke all on function app.order_task(public.orders, text, uuid, date, text) from public, anon, authenticated;

create or replace function public.order_assign_item(p_item uuid, p_owner uuid, p_due date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders;
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id);
  if not app.has_permission('orders.assign') then raise exception 'Bạn không có quyền phân công' using errcode = '42501'; end if;
  if o.status in ('cancelled', 'completed') then raise exception 'Đơn hàng đã đóng' using errcode = '22023'; end if;
  if p_owner is not null and not exists (select 1 from public.profiles where id = p_owner and org_id = o.org_id) then raise exception 'Người phụ trách không hợp lệ' using errcode = '22023'; end if;
  if p_due is not null and o.due_date is not null and p_due > o.due_date then raise exception 'Hạn của dòng không được sau hạn giao đơn hàng (%)', to_char(o.due_date, 'DD/MM/YYYY') using errcode = '22023'; end if;
  update public.order_items set owner_id = p_owner, due_date = coalesce(p_due, due_date) where id = i.id;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.assign', 'order', o.id, jsonb_build_object('item', i.id, 'owner', p_owner, 'due', p_due));
end $$;

-- Lập WBS mặc định cho các dòng chưa có kế hoạch (idempotent): 5 đầu việc + bảng kiểm QC chuẩn; tạo công việc cho người phụ trách
create or replace function public.order_generate_wbs(p_order uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_order); i public.order_items; v_n int := 0; v_s date; v_e date; v_span int; k int; step jsonb; v_pos int; v_task uuid; v_w uuid;
  v_tpl jsonb := '[{"n":"Tiếp nhận brief & kịch bản","k":"preproduction","w":1},{"n":"Quay / thu thập tư liệu","k":"production","w":3},{"n":"Dựng & hậu kỳ","k":"post","w":3},{"n":"Duyệt nội bộ & QC","k":"qc","w":1},{"n":"Bàn giao cho khách","k":"delivery","w":1}]'::jsonb;
  v_qc text[] := array['Hình ảnh / âm thanh đạt chuẩn', 'Đúng brief và kịch bản đã duyệt', 'Phụ đề, chính tả, tên riêng chính xác', 'Đúng định dạng và thời lượng cam kết'];
begin
  if not app.has_permission('orders.assign') then raise exception 'Bạn không có quyền lập kế hoạch' using errcode = '42501'; end if;
  if o.status in ('draft', 'cancelled', 'completed') then raise exception 'Cần xác nhận đơn hàng trước khi lập kế hoạch' using errcode = '22023'; end if;
  for i in select * from public.order_items where order_id = o.id and status <> 'cancelled' and not exists (select 1 from public.order_wbs w where w.order_item_id = order_items.id) order by position loop
    v_s := coalesce(o.start_date, app.today()); v_e := coalesce(i.due_date, o.due_date, v_s + 14); if v_e < v_s then v_e := v_s; end if; v_span := greatest(v_e - v_s, 0);
    v_pos := 0; k := 0;
    for step in select * from jsonb_array_elements(v_tpl) loop
      v_pos := v_pos + 1;
      insert into public.order_wbs (org_id, order_id, order_item_id, position, name, kind, weight, owner_id, planned_start, planned_end)
      values (o.org_id, o.id, i.id, v_pos, step ->> 'n', step ->> 'k', (step ->> 'w')::numeric, i.owner_id, v_s + (v_span * k / 5), v_s + (v_span * (k + 1) / 5)) returning id into v_w;
      if i.owner_id is not null then
        v_task := app.order_task(o, (step ->> 'n') || ' — ' || i.description, i.owner_id, v_s + (v_span * (k + 1) / 5), null);
        update public.order_wbs set task_id = v_task where id = v_w;
      end if;
      k := k + 1;
    end loop;
    insert into public.order_qc_checks (org_id, order_id, order_item_id, label) select o.org_id, o.id, i.id, x from unnest(v_qc) x where not exists (select 1 from public.order_qc_checks q where q.order_item_id = i.id);
    v_n := v_n + 1;
  end loop;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.wbs', 'order', o.id, jsonb_build_object('code', o.code, 'items', v_n));
  return v_n;
end $$;

create or replace function public.save_order_wbs(p_order uuid, p jsonb, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_order); v_id uuid; v_owner uuid := nullif(p ->> 'owner_id', '')::uuid; v_item uuid := nullif(p ->> 'order_item_id', '')::uuid; v_ps date := nullif(p ->> 'planned_start', '')::date; v_pe date := nullif(p ->> 'planned_end', '')::date; v_pos int; v_task uuid;
begin
  if not app.has_permission('orders.assign') then raise exception 'Bạn không có quyền lập kế hoạch' using errcode = '42501'; end if;
  if o.status in ('cancelled', 'completed') then raise exception 'Đơn hàng đã đóng' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p ->> 'name', '')), '') is null then raise exception 'Cần ghi tên đầu việc' using errcode = '22023'; end if;
  if (p ->> 'kind') not in ('preproduction', 'production', 'post', 'qc', 'delivery', 'other') then raise exception 'Loại đầu việc không hợp lệ' using errcode = '22023'; end if;
  if v_ps is not null and v_pe is not null and v_pe < v_ps then raise exception 'Ngày kết thúc phải sau ngày bắt đầu' using errcode = '22023'; end if;
  if v_pe is not null and o.due_date is not null and v_pe > o.due_date then raise exception 'Đầu việc kết thúc sau hạn giao đơn hàng (%)', to_char(o.due_date, 'DD/MM/YYYY') using errcode = '22023'; end if;
  if v_item is not null and not exists (select 1 from public.order_items where id = v_item and order_id = o.id) then raise exception 'Dòng không thuộc đơn hàng này' using errcode = '22023'; end if;
  if v_owner is not null and not exists (select 1 from public.profiles where id = v_owner and org_id = o.org_id) then raise exception 'Người phụ trách không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    select coalesce(max(position), 0) + 1 into v_pos from public.order_wbs where order_id = o.id and order_item_id is not distinct from v_item;
    insert into public.order_wbs (org_id, order_id, order_item_id, position, name, kind, weight, owner_id, planned_start, planned_end, note)
    values (o.org_id, o.id, v_item, v_pos, trim(p ->> 'name'), p ->> 'kind', coalesce(nullif(p ->> 'weight', '')::numeric, 1), v_owner, v_ps, v_pe, nullif(trim(coalesce(p ->> 'note', '')), '')) returning id into v_id;
    v_task := app.order_task(o, trim(p ->> 'name'), v_owner, v_pe, nullif(trim(coalesce(p ->> 'note', '')), ''));
    if v_task is not null then update public.order_wbs set task_id = v_task where id = v_id; end if;
  else
    update public.order_wbs set name = trim(p ->> 'name'), kind = p ->> 'kind', weight = coalesce(nullif(p ->> 'weight', '')::numeric, weight), owner_id = v_owner, planned_start = v_ps, planned_end = v_pe, note = nullif(trim(coalesce(p ->> 'note', '')), '')
    where id = p_id and order_id = o.id returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy đầu việc' using errcode = 'P0002'; end if;
  end if;
  perform app.order_sync(o.id);
  return v_id;
end $$;

create or replace function public.set_order_wbs_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.order_wbs; o public.orders;
begin
  select * into w from public.order_wbs where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy đầu việc' using errcode = 'P0002'; end if;
  o := app.order_lock(w.order_id);
  if p_status not in ('todo', 'doing', 'done', 'blocked') then raise exception 'Trạng thái không hợp lệ' using errcode = '22023'; end if;
  if not (app.has_permission('orders.assign') or app.has_permission('orders.manage') or w.owner_id = auth.uid()) then raise exception 'Chỉ người phụ trách hoặc quản lý được cập nhật đầu việc' using errcode = '42501'; end if;
  if o.status in ('draft', 'cancelled', 'completed') then raise exception 'Đơn hàng ở trạng thái này không cập nhật đầu việc được' using errcode = '22023'; end if;
  if p_status = 'blocked' and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Cần ghi lý do vướng mắc' using errcode = '22023'; end if;
  update public.order_wbs set status = p_status, note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note) where id = w.id;
  if w.task_id is not null and p_status = 'done' then update public.tasks set status = 'completed' where id = w.task_id and status <> 'completed'; end if;
  perform app.write_audit(o.org_id, 'order.wbs_status', 'order', o.id, jsonb_build_object('wbs', w.id, 'name', w.name, 'to', p_status));
end $$;

create or replace function public.delete_order_wbs(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.order_wbs; o public.orders;
begin
  select * into w from public.order_wbs where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy đầu việc' using errcode = 'P0002'; end if;
  o := app.order_lock(w.order_id);
  if not app.has_permission('orders.assign') then raise exception 'Bạn không có quyền sửa kế hoạch' using errcode = '42501'; end if;
  if w.status = 'done' then raise exception 'Đầu việc đã hoàn thành — không xóa' using errcode = '22023'; end if;
  delete from public.order_wbs where id = w.id;
  if w.task_id is not null then update public.tasks set deleted_at = now() where id = w.task_id and status <> 'completed'; end if;
  perform app.write_audit(o.org_id, 'order.wbs_delete', 'order', o.id, jsonb_build_object('name', w.name));
end $$;

create or replace function public.save_order_resource(p_order uuid, p jsonb, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_order); v_id uuid; v_user uuid := nullif(p ->> 'user_id', '')::uuid; v_h numeric := nullif(p ->> 'planned_hours', '')::numeric; v_s date := nullif(p ->> 'start_date', '')::date; v_e date := nullif(p ->> 'end_date', '')::date;
begin
  if not app.has_permission('orders.assign') then raise exception 'Bạn không có quyền phân bổ nguồn lực' using errcode = '42501'; end if;
  if o.status in ('cancelled', 'completed') then raise exception 'Đơn hàng đã đóng' using errcode = '22023'; end if;
  if v_user is null or not exists (select 1 from public.profiles where id = v_user and org_id = o.org_id) then raise exception 'Người được phân bổ không hợp lệ' using errcode = '22023'; end if;
  if v_h is null or v_h <= 0 then raise exception 'Số giờ kế hoạch phải lớn hơn 0' using errcode = '22023'; end if;
  if v_s is null or v_e is null or v_e < v_s then raise exception 'Khoảng thời gian không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.order_resources (org_id, order_id, user_id, role, planned_hours, start_date, end_date, note) values (o.org_id, o.id, v_user, coalesce(nullif(trim(p ->> 'role'), ''), 'member'), v_h, v_s, v_e, nullif(trim(coalesce(p ->> 'note', '')), '')) returning id into v_id;
  else
    update public.order_resources set user_id = v_user, role = coalesce(nullif(trim(p ->> 'role'), ''), role), planned_hours = v_h, start_date = v_s, end_date = v_e, note = nullif(trim(coalesce(p ->> 'note', '')), '') where id = p_id and order_id = o.id returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy phân bổ' using errcode = 'P0002'; end if;
  end if;
  perform app.write_audit(o.org_id, 'order.resource', 'order', o.id, jsonb_build_object('user', v_user, 'hours', v_h));
  return v_id;
end $$;
create or replace function public.delete_order_resource(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.order_resources; o public.orders;
begin
  select * into r from public.order_resources where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy phân bổ' using errcode = 'P0002'; end if;
  o := app.order_lock(r.order_id);
  if not app.has_permission('orders.assign') then raise exception 'Bạn không có quyền phân bổ nguồn lực' using errcode = '42501'; end if;
  delete from public.order_resources where id = r.id;
  perform app.write_audit(o.org_id, 'order.resource_delete', 'order', o.id, jsonb_build_object('user', r.user_id));
end $$;

-- ---------------------------------------------------------------------
-- Sản xuất: trạng thái dòng, video (dùng lại mô-đun Video), QC
-- ---------------------------------------------------------------------
create or replace function public.order_item_status(p_item uuid, p_to text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders; v_n int;
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id);
  if o.status in ('draft', 'cancelled', 'completed', 'on_hold') then raise exception 'Đơn hàng chưa xác nhận, đang tạm dừng hoặc đã đóng — không chuyển dòng sản xuất được (cần xác nhận / tiếp tục)' using errcode = '22023'; end if;
  if not (app.has_permission('orders.manage') or app.has_permission('orders.assign') or i.owner_id = auth.uid()) then raise exception 'Chỉ người phụ trách hoặc quản lý được chuyển trạng thái dòng' using errcode = '42501'; end if;
  if p_to = 'in_production' then
    if i.status <> 'planned' then raise exception 'Chỉ bắt đầu sản xuất dòng đang ở trạng thái Đã lên kế hoạch' using errcode = '22023'; end if;
    if i.owner_id is null then raise exception 'Cần phân công người phụ trách trước khi bắt đầu sản xuất' using errcode = '22023'; end if;
  elsif p_to = 'qc' then
    if i.status <> 'in_production' then raise exception 'Chỉ chuyển kiểm tra chất lượng từ trạng thái Đang sản xuất' using errcode = '22023'; end if;
    select count(*) into v_n from public.order_wbs where order_item_id = i.id and kind in ('preproduction', 'production', 'post') and status <> 'done';
    if v_n > 0 then raise exception 'Còn % đầu việc sản xuất chưa hoàn thành — hoàn thành trước khi chuyển kiểm tra chất lượng', v_n using errcode = '22023'; end if;
    update public.order_qc_checks set result = 'pending', checked_by = null, checked_at = null where order_item_id = i.id and result = 'failed';
  elsif p_to = 'review' then
    if i.status <> 'qc' then raise exception 'Chỉ gửi khách duyệt dòng đã qua kiểm tra chất lượng' using errcode = '22023'; end if;
    if not app.has_permission('orders.qc') then raise exception 'Bạn không có quyền xác nhận chất lượng' using errcode = '42501'; end if;
    select count(*) into v_n from public.order_qc_checks where order_item_id = i.id and required and result <> 'passed';
    if v_n > 0 then raise exception 'Còn % mục kiểm tra bắt buộc chưa đạt — không gửi khách duyệt', v_n using errcode = '22023'; end if;
  elsif p_to = 'cancelled' then
    if i.status not in ('planned', 'in_production') then raise exception 'Chỉ hủy dòng chưa kiểm tra chất lượng' using errcode = '22023'; end if;
    if exists (select 1 from public.order_deliveries where order_item_id = i.id and status <> 'rejected') or exists (select 1 from public.contract_acceptances where order_item_id = i.id and status = 'accepted') then raise exception 'Dòng đã bàn giao / nghiệm thu — không hủy được' using errcode = '22023'; end if;
    if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền hủy dòng' using errcode = '42501'; end if;
  else raise exception 'Chuyển trạng thái không hợp lệ' using errcode = '22023'; end if;
  update public.order_items set status = p_to where id = i.id;
  if p_to = 'in_production' then update public.order_wbs set status = 'doing' where order_item_id = i.id and status = 'todo' and position = (select min(position) from public.order_wbs where order_item_id = i.id and status = 'todo'); end if;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.item_status', 'order', o.id, jsonb_build_object('item', i.id, 'from', i.status, 'to', p_to, 'note', nullif(trim(coalesce(p_note, '')), '')));
end $$;

create or replace function public.order_item_video(p_item uuid, p_action text, p_video uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders; v_vid uuid := p_video; v jsonb; v_proj uuid;
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id);
  if not (app.has_permission('orders.assign') or app.has_permission('orders.manage')) then raise exception 'Bạn không có quyền liên kết video' using errcode = '42501'; end if;
  if o.status in ('draft', 'cancelled', 'completed') then raise exception 'Đơn hàng ở trạng thái này không liên kết video được' using errcode = '22023'; end if;
  if p_action = 'unlink' then
    update public.order_items set video_id = null where id = i.id;
  elsif p_action = 'link' then
    if v_vid is null or not exists (select 1 from public.videos where id = v_vid and org_id = o.org_id) then raise exception 'Không tìm thấy video' using errcode = 'P0002'; end if;
    if exists (select 1 from public.order_items where video_id = v_vid and id <> i.id) then raise exception 'Video này đã gắn với một dòng đơn hàng khác' using errcode = '22023'; end if;
    update public.order_items set video_id = v_vid where id = i.id;
  elsif p_action = 'create' then
    if i.video_id is not null then raise exception 'Dòng này đã có video' using errcode = '22023'; end if;
    v := public.create_video(left(i.description, 200), 'Từ đơn hàng ' || o.code, null, null, null, coalesce(i.due_date, o.due_date), 'medium'); -- dùng lại mô-đun Video (kiểm quyền videos.create)
    v_vid := (v ->> 'id')::uuid;
    update public.order_items set video_id = v_vid where id = i.id;
  else raise exception 'Thao tác không hợp lệ' using errcode = '22023'; end if;
  select coalesce(o.project_id, (select p.id from public.projects p where p.contract_id = o.contract_id and p.deleted_at is null order by p.created_at limit 1)) into v_proj;
  if v_vid is not null and v_proj is not null and p_action <> 'unlink' then update public.videos set project_id = coalesce(project_id, v_proj) where id = v_vid; end if;
  perform app.write_audit(o.org_id, 'order.video', 'order', o.id, jsonb_build_object('item', i.id, 'action', p_action, 'video', v_vid));
  return v_vid;
end $$;

create or replace function public.order_link_project(p_order uuid, p_project uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := app.order_lock(p_order);
begin
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền liên kết dự án' using errcode = '42501'; end if;
  if p_project is not null and not exists (select 1 from public.projects where id = p_project and org_id = o.org_id and contract_id = o.contract_id and deleted_at is null) then raise exception 'Dự án phải thuộc cùng hợp đồng với đơn hàng' using errcode = '22023'; end if;
  update public.orders set project_id = p_project, updated_at = clock_timestamp() where id = o.id;
  perform app.write_audit(o.org_id, 'order.project', 'order', o.id, jsonb_build_object('project', p_project));
end $$;

create or replace function public.order_qc_add(p_item uuid, p_label text, p_required boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders; v_id uuid;
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id);
  if not app.has_permission('orders.qc') then raise exception 'Bạn không có quyền quản lý kiểm tra chất lượng' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_label, '')), '') is null then raise exception 'Cần ghi nội dung mục kiểm tra' using errcode = '22023'; end if;
  insert into public.order_qc_checks (org_id, order_id, order_item_id, label, required) values (o.org_id, o.id, i.id, trim(p_label), coalesce(p_required, true)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.order_qc_set(p_check uuid, p_result text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.order_qc_checks; o public.orders; i public.order_items;
begin
  select * into q from public.order_qc_checks where id = p_check and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy mục kiểm tra' using errcode = 'P0002'; end if;
  o := app.order_lock(q.order_id); select * into i from public.order_items where id = q.order_item_id;
  if not app.has_permission('orders.qc') then raise exception 'Bạn không có quyền xác nhận chất lượng' using errcode = '42501'; end if;
  if p_result not in ('pending', 'passed', 'failed') then raise exception 'Kết quả không hợp lệ' using errcode = '22023'; end if;
  if i.status not in ('qc', 'in_production') then raise exception 'Chỉ kiểm tra chất lượng khi dòng đang sản xuất / kiểm tra chất lượng' using errcode = '22023'; end if;
  if p_result = 'failed' and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Cần ghi lý do không đạt' using errcode = '22023'; end if;
  update public.order_qc_checks set result = p_result, checked_by = case when p_result = 'pending' then null else auth.uid() end, checked_at = case when p_result = 'pending' then null else now() end, note = nullif(trim(coalesce(p_note, '')), '') where id = q.id;
  if p_result = 'failed' and i.status = 'qc' then update public.order_items set status = 'in_production' where id = i.id; perform app.order_sync(o.id); end if; -- không đạt → quay lại sản xuất
  perform app.write_audit(o.org_id, 'order.qc', 'order', o.id, jsonb_build_object('item', i.id, 'check', q.label, 'result', p_result));
end $$;

-- ---------------------------------------------------------------------
-- Chỉnh sửa theo yêu cầu khách (so với số lần cam kết trong hợp đồng)
-- ---------------------------------------------------------------------
create or replace function public.add_order_revision(p_item uuid, p_by text, p_content text, p_on date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders; c public.contracts; v_seq int; v_id uuid; v_charge boolean;
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id); select * into c from public.contracts where id = o.contract_id;
  if not (app.has_permission('orders.qc') or app.has_permission('orders.manage') or i.owner_id = auth.uid()) then raise exception 'Chỉ người phụ trách hoặc quản lý ghi nhận yêu cầu chỉnh sửa' using errcode = '42501'; end if;
  if i.status not in ('review', 'delivered') then raise exception 'Chỉ ghi nhận chỉnh sửa khi dòng đang chờ khách duyệt hoặc đã bàn giao chưa nghiệm thu' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_by, '')), '') is null or nullif(trim(coalesce(p_content, '')), '') is null then raise exception 'Cần ghi người yêu cầu và nội dung chỉnh sửa' using errcode = '22023'; end if;
  select coalesce(max(seq), 0) + 1 into v_seq from public.order_revisions where order_item_id = i.id;
  v_charge := c.revision_limit is not null and v_seq > c.revision_limit;
  insert into public.order_revisions (org_id, order_id, order_item_id, seq, requested_on, requested_by_name, content, chargeable) values (o.org_id, o.id, i.id, v_seq, coalesce(p_on, app.today()), trim(p_by), trim(p_content), v_charge) returning id into v_id;
  update public.order_items set status = 'revision' where id = i.id;
  perform app.order_sync(o.id);
  if v_charge then perform app.notify_permission(o.org_id, 'orders.manage', 'order_revision', 'Đơn ' || o.code || ': lần chỉnh sửa thứ ' || v_seq || ' vượt cam kết (' || c.revision_limit || ') — cân nhắc phụ lục phát sinh', '/don-hang?chon=' || o.id::text); end if;
  perform app.write_audit(o.org_id, 'order.revision', 'order', o.id, jsonb_build_object('item', i.id, 'seq', v_seq, 'chargeable', v_charge));
  return v_id;
end $$;

create or replace function public.resolve_order_revision(p_id uuid, p_status text, p_resolution text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.order_revisions; o public.orders; i public.order_items; v_open int;
begin
  select * into r from public.order_revisions where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy yêu cầu chỉnh sửa' using errcode = 'P0002'; end if;
  o := app.order_lock(r.order_id); select * into i from public.order_items where id = r.order_item_id;
  if not (app.has_permission('orders.qc') or app.has_permission('orders.manage') or i.owner_id = auth.uid()) then raise exception 'Chỉ người phụ trách hoặc quản lý xử lý chỉnh sửa' using errcode = '42501'; end if;
  if p_status not in ('in_progress', 'done', 'rejected') then raise exception 'Trạng thái không hợp lệ' using errcode = '22023'; end if;
  if r.status in ('done', 'rejected') then raise exception 'Yêu cầu chỉnh sửa đã đóng' using errcode = '22023'; end if;
  if p_status in ('done', 'rejected') and nullif(trim(coalesce(p_resolution, '')), '') is null then raise exception 'Cần ghi kết quả xử lý / lý do từ chối' using errcode = '22023'; end if;
  update public.order_revisions set status = p_status, resolution = coalesce(nullif(trim(coalesce(p_resolution, '')), ''), resolution), resolved_at = case when p_status in ('done', 'rejected') then now() end where id = r.id;
  select count(*) into v_open from public.order_revisions where order_item_id = i.id and status in ('open', 'in_progress');
  if v_open = 0 and i.status = 'revision' then
    if p_status = 'done' then
      update public.order_items set status = 'qc' where id = i.id; -- chỉnh sửa xong phải qua kiểm tra chất lượng lại
      update public.order_qc_checks set result = 'pending', checked_by = null, checked_at = null where order_item_id = i.id;
    else update public.order_items set status = 'review' where id = i.id; end if;
  end if;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.revision_status', 'order', o.id, jsonb_build_object('revision', r.id, 'to', p_status));
end $$;

-- ---------------------------------------------------------------------
-- Bàn giao (Delivery Center) và nghiệm thu (ghi vào sổ nghiệm thu chung của hợp đồng — không lập sổ riêng, không cộng trùng)
-- ---------------------------------------------------------------------
create or replace function public.record_order_delivery(p_item uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders; v_q numeric := nullif(p ->> 'quantity', '')::numeric; v_del numeric; v_file uuid := nullif(p ->> 'file_id', '')::uuid; v_id uuid; v_method text := coalesce(nullif(p ->> 'method', ''), 'link');
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id);
  if not (app.has_permission('orders.manage') or app.has_permission('orders.qc') or i.owner_id = auth.uid()) then raise exception 'Chỉ người phụ trách hoặc quản lý ghi nhận bàn giao' using errcode = '42501'; end if;
  if i.status <> 'review' then raise exception 'Chỉ bàn giao dòng đã qua kiểm tra chất lượng và gửi khách duyệt' using errcode = '22023'; end if;
  if v_q is null or v_q <= 0 then raise exception 'Số lượng bàn giao phải lớn hơn 0' using errcode = '22023'; end if;
  if v_method not in ('link', 'file', 'meeting', 'other') then raise exception 'Hình thức bàn giao không hợp lệ' using errcode = '22023'; end if;
  select coalesce(sum(quantity) filter (where status <> 'rejected'), 0) into v_del from public.order_deliveries where order_item_id = i.id;
  if v_del + v_q > i.quantity then raise exception 'Bàn giao vượt số lượng của dòng (đã bàn giao %, thêm %, tổng %)', v_del, v_q, i.quantity using errcode = '22023'; end if;
  if v_method = 'link' and nullif(trim(coalesce(p ->> 'url', '')), '') is null then raise exception 'Cần ghi liên kết bàn giao' using errcode = '22023'; end if;
  if v_file is not null and not exists (select 1 from public.crm_files f where f.id = v_file and f.entity_type = 'order' and f.entity_id = o.id and f.deleted_at is null) then raise exception 'Tệp bàn giao không thuộc đơn hàng này' using errcode = '22023'; end if;
  if v_method = 'file' and v_file is null then raise exception 'Cần chọn tệp bàn giao đã tải lên' using errcode = '22023'; end if;
  insert into public.order_deliveries (org_id, order_id, order_item_id, quantity, delivered_on, method, url, note, file_id) values (o.org_id, o.id, i.id, v_q, coalesce(nullif(p ->> 'delivered_on', '')::date, app.today()), v_method, nullif(trim(coalesce(p ->> 'url', '')), ''), nullif(trim(coalesce(p ->> 'note', '')), ''), v_file) returning id into v_id;
  if v_del + v_q >= i.quantity then update public.order_items set status = 'delivered' where id = i.id; end if;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.delivery', 'order', o.id, jsonb_build_object('item', i.id, 'quantity', v_q));
  return v_id;
end $$;

create or replace function public.reject_order_delivery(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.order_deliveries; o public.orders; i public.order_items;
begin
  select * into d from public.order_deliveries where id = p_id and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy bàn giao' using errcode = 'P0002'; end if;
  o := app.order_lock(d.order_id); select * into i from public.order_items where id = d.order_item_id;
  if not app.has_permission('orders.manage') then raise exception 'Bạn không có quyền hủy bàn giao' using errcode = '42501'; end if;
  if d.status = 'rejected' then return; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Cần ghi lý do' using errcode = '22023'; end if;
  if (select coalesce(sum(quantity), 0) from public.contract_acceptances where order_item_id = i.id and status = 'accepted') > (select coalesce(sum(quantity) filter (where status <> 'rejected' and id <> d.id), 0) from public.order_deliveries where order_item_id = i.id)
    then raise exception 'Đã nghiệm thu vượt số lượng còn lại sau khi hủy bàn giao này' using errcode = '22023'; end if;
  update public.order_deliveries set status = 'rejected', note = trim(p_reason) where id = d.id;
  if i.status = 'delivered' then update public.order_items set status = 'review' where id = i.id; end if;
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.delivery_reject', 'order', o.id, jsonb_build_object('delivery', d.id, 'reason', trim(p_reason)));
end $$;

create or replace function public.accept_order_item(p_item uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders; c public.contracts; v_q numeric := nullif(p ->> 'quantity', '')::numeric; v_del numeric; v_acc numeric; v_id uuid; v_val numeric := nullif(p ->> 'value', '')::numeric; v_pl jsonb;
begin
  select * into i from public.order_items where id = p_item and org_id = app.current_org_id();
  if not found then raise exception 'Không tìm thấy dòng đơn hàng' using errcode = 'P0002'; end if;
  o := app.order_lock(i.order_id); select * into c from public.contracts where id = o.contract_id;
  if not app.has_permission('orders.accept') then raise exception 'Bạn không có quyền nghiệm thu' using errcode = '42501'; end if;
  if i.status not in ('review', 'delivered') then raise exception 'Chỉ nghiệm thu dòng đã được bàn giao cho khách' using errcode = '22023'; end if;
  if v_q is null or v_q <= 0 then raise exception 'Số lượng nghiệm thu phải lớn hơn 0' using errcode = '22023'; end if;
  select coalesce(sum(quantity) filter (where status <> 'rejected'), 0) into v_del from public.order_deliveries where order_item_id = i.id;
  select coalesce(sum(quantity) filter (where status = 'accepted'), 0) into v_acc from public.contract_acceptances where order_item_id = i.id;
  if v_acc + v_q > v_del then raise exception 'Nghiệm thu vượt số lượng đã bàn giao (đã nghiệm thu %, bàn giao %, thêm %)', v_acc, v_del, v_q using errcode = '22023'; end if;
  if v_acc + v_q > i.quantity then raise exception 'Nghiệm thu vượt số lượng của dòng đơn hàng' using errcode = '22023'; end if;
  if i.contract_item_id is null and v_val is null then v_val := round(i.amount * v_q / i.quantity, 2); end if;
  -- MỘT sổ nghiệm thu: ghi vào contract_acceptances (kèm order_item_id); hàm hợp đồng tự chặn vượt cam kết / giá trị hợp đồng
  v_pl := jsonb_build_object('scope', case when i.legacy then 'service' else 'video' end, 'subject', trim(coalesce(nullif(p ->> 'subject', ''), left(i.description, 150))), 'quantity', v_q, 'status', 'accepted',
    'accepted_on', p ->> 'accepted_on', 'confirmed_by_name', p ->> 'confirmed_by_name', 'minutes_file_id', p ->> 'minutes_file_id', 'note', p ->> 'note', 'order_item_id', i.id);
  if i.contract_item_id is not null then v_pl := v_pl || jsonb_build_object('contract_item_id', i.contract_item_id); end if;
  if v_val is not null then v_pl := v_pl || jsonb_build_object('value', v_val); end if;
  v_id := public.record_contract_acceptance(o.contract_id, v_pl);
  if v_acc + v_q >= i.quantity then update public.order_items set status = 'accepted' where id = i.id; end if;
  update public.order_deliveries set status = 'confirmed' where order_item_id = i.id and status = 'delivered' and (select coalesce(sum(quantity) filter (where status = 'accepted'), 0) from public.contract_acceptances where order_item_id = i.id) >= (select coalesce(sum(d2.quantity), 0) from public.order_deliveries d2 where d2.order_item_id = i.id and d2.status <> 'rejected');
  perform app.order_sync(o.id);
  perform app.write_audit(o.org_id, 'order.accept', 'order', o.id, jsonb_build_object('item', i.id, 'quantity', v_q, 'acceptance', v_id));
  return v_id;
end $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['create_order_from_contract', 'create_order', 'save_order', 'order_set_items', 'order_confirm', 'order_hold', 'order_cancel', 'order_complete', 'set_order_status',
    'order_assign_item', 'order_generate_wbs', 'save_order_wbs', 'set_order_wbs_status', 'delete_order_wbs', 'save_order_resource', 'delete_order_resource', 'order_item_status', 'order_item_video', 'order_link_project', 'order_qc_add', 'order_qc_set',
    'add_order_revision', 'resolve_order_revision', 'record_order_delivery', 'reject_order_delivery', 'accept_order_item']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
