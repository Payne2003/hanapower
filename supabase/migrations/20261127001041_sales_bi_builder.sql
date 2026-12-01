-- =====================================================================
-- Sales Intelligence — Trình tạo báo cáo (Report Builder) có kiểm soát + Metric Registry cho BI
--   KHÔNG cho SQL tùy ý: người dùng chỉ chọn NGUỒN / CHIỀU / CHỈ SỐ trong danh sách trắng; câu lệnh do máy chủ ghép từ biểu thức cố định của danh sách trắng,
--   mọi giá trị lọc truyền qua tham số; nguồn dữ liệu là các hàm hàng chung đã kiểm quyền xem (cùng nguồn với danh sách / KPI).
-- =====================================================================
create or replace function app.bi_registry() returns jsonb language sql immutable set search_path = '' as $$
select $j$
{
 "contracts": {"label":"Hợp đồng","from":"app.contract_rows(null)","date":"created_at::date","date_label":"Ngày tạo",
  "dims":{"status":["Trạng thái","status"],"legal_stage":["Giai đoạn pháp lý","legal_stage"],"approval_state":["Phê duyệt","approval_state"],"delivery_state":["Triển khai","delivery_state"],"acceptance_state":["Nghiệm thu","acceptance_state"],"payment_state":["Thanh toán","payment_state"],"risk_level":["Mức rủi ro","risk_level"],"account_name":["Khách hàng","account_name"],"owner_name":["Người phụ trách","owner_name"],"dept_name":["Phòng ban","dept_name"],"created_month":["Tháng tạo","to_char(created_at, 'YYYY-MM')"],"expiry_month":["Tháng hết hạn","to_char(expiry_date, 'YYYY-MM')"]},
  "measures":{"current_value":["Giá trị hiện hành",null],"initial_value":["Giá trị ban đầu",null],"amendment_value":["Giá trị phụ lục",null],"accepted_value":["Đã nghiệm thu",null],"invoiced_value":["Đã xuất hóa đơn","sales.view_finance"],"paid_value":["Đã thu","sales.view_finance"],"receivable":["Công nợ","sales.view_finance"],"planned_profit":["Lợi nhuận dự kiến","contracts.view_cost"],"risk_score":["Điểm rủi ro",null]}},
 "orders": {"label":"Đơn hàng","from":"app.order_rows(null)","date":"created_at::date","date_label":"Ngày tạo",
  "dims":{"status":["Trạng thái","status"],"priority":["Ưu tiên","priority"],"account_name":["Khách hàng","account_name"],"owner_name":["Người phụ trách","owner_name"],"lead_name":["Phụ trách sản xuất","lead_name"],"dept_name":["Phòng ban","dept_name"],"due_month":["Tháng hạn giao","to_char(due_date, 'YYYY-MM')"],"created_month":["Tháng tạo","to_char(created_at, 'YYYY-MM')"]},
  "measures":{"total":["Giá trị đơn",null],"accepted_value":["Đã nghiệm thu",null],"remaining_value":["Còn lại",null],"progress":["Tiến độ WBS (%)",null],"delivered_pct":["Đã bàn giao (%)",null],"item_count":["Số dòng",null],"open_revisions":["Chỉnh sửa đang mở",null],"planned_profit":["Lợi nhuận dự kiến","orders.view_cost"],"cost":["Chi phí thực tế gắn đơn","orders.view_cost"]}},
 "quotes": {"label":"Báo giá (bản mới nhất)","from":"(select * from app.quote_rows(null) where is_latest)","date":"created_at::date","date_label":"Ngày tạo",
  "dims":{"status":["Trạng thái","status"],"approval_state":["Phê duyệt","approval_state"],"account_name":["Khách hàng","account_name"],"owner_name":["Người phụ trách","owner_name"],"dept_name":["Phòng ban","dept_name"],"created_month":["Tháng tạo","to_char(created_at, 'YYYY-MM')"]},
  "measures":{"total":["Tổng giá trị",null],"subtotal":["Trước thuế",null],"discount_total":["Chiết khấu",null],"tax_amount":["Thuế",null],"profit":["Lợi nhuận dự kiến","quotes.view_cost"],"margin_pct":["Biên lợi nhuận (%)","quotes.view_cost"]}},
 "opportunities": {"label":"Cơ hội","from":"(select * from app.opportunity_rows(false, null) where deleted_at is null)","date":"created_at::date","date_label":"Ngày tạo",
  "dims":{"stage_name":["Giai đoạn","stage_name"],"stage_kind":["Nhóm giai đoạn","stage_kind"],"owner_name":["Người phụ trách","owner_name"],"dept_name":["Phòng ban","dept_name"],"source_name":["Nguồn","source_name"],"account_name":["Khách hàng","account_name"],"forecast":["Danh mục dự báo","forecast"],"close_month":["Tháng dự kiến chốt","to_char(expected_close_date, 'YYYY-MM')"],"created_month":["Tháng tạo","to_char(created_at, 'YYYY-MM')"]},
  "measures":{"value":["Giá trị",null],"weighted":["Theo xác suất",null],"probability":["Xác suất (%)",null],"days_in_stage":["Ngày trong giai đoạn",null],"cycle_days":["Chu kỳ (ngày)",null],"gross_profit":["Lợi nhuận gộp","opportunities.view_cost"],"est_cost":["Giá vốn ước tính","opportunities.view_cost"]}}
}
$j$::jsonb
$$;
revoke all on function app.bi_registry() from public, anon, authenticated;

-- Danh sách nguồn / chiều / chỉ số mà người dùng HIỆN TẠI được dùng (chỉ số cần quyền riêng bị ẩn nếu không có quyền)
create or replace function public.bi_report_sources() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); reg jsonb := app.bi_registry(); src text; out jsonb := '[]'::jsonb; ds jsonb; ms jsonb;
begin
  if v_org is null or not app.can_crm(false) or not app.has_permission('sales.report_builder') then raise exception 'Bạn không có quyền dùng trình tạo báo cáo' using errcode = '42501'; end if;
  for src in select jsonb_object_keys(reg) order by 1 loop
    select coalesce(jsonb_agg(jsonb_build_object('key', k, 'label', reg -> src -> 'dims' -> k ->> 0) order by k), '[]'::jsonb) into ds from jsonb_object_keys(reg -> src -> 'dims') k;
    select coalesce(jsonb_agg(jsonb_build_object('key', k, 'label', reg -> src -> 'measures' -> k ->> 0) order by k), '[]'::jsonb) into ms
      from jsonb_object_keys(reg -> src -> 'measures') k where (reg -> src -> 'measures' -> k ->> 1) is null or app.has_permission(reg -> src -> 'measures' -> k ->> 1);
    out := out || jsonb_build_object('key', src, 'label', reg -> src ->> 'label', 'date_label', reg -> src ->> 'date_label', 'dims', ds, 'measures', ms);
  end loop;
  return out;
end $$;

create or replace function public.bi_report_run(p_source text, p_dims text[] default '{}', p_measures jsonb default '[]'::jsonb, p_filters jsonb default '{}'::jsonb, p_limit int default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); reg jsonb := app.bi_registry(); s jsonb; d text; m jsonb; v_sel text[] := '{}'; v_grp text[] := '{}'; v_where text[] := '{}'; v_params text[] := '{}'; v_cols jsonb := '[]'::jsonb; v_sql text; v_rows jsonb; v_i int := 0;
  v_key text; v_agg text; v_perm text; v_lim int := least(greatest(coalesce(p_limit, 200), 1), 1000); f text; v_dfrom text := nullif(p_filters ->> 'from', ''); v_dto text := nullif(p_filters ->> 'to', ''); v_expr text; v_fv text;
begin
  if v_org is null or not app.can_crm(false) or not app.has_permission('sales.report_builder') then raise exception 'Bạn không có quyền dùng trình tạo báo cáo' using errcode = '42501'; end if;
  s := reg -> p_source;
  if s is null then raise exception 'Nguồn dữ liệu không hợp lệ' using errcode = '22023'; end if;
  if coalesce(array_length(p_dims, 1), 0) > 2 then raise exception 'Nhóm theo tối đa 2 chiều' using errcode = '22023'; end if;
  if jsonb_typeof(p_measures) <> 'array' or jsonb_array_length(p_measures) > 6 then raise exception 'Chọn tối đa 6 chỉ số' using errcode = '22023'; end if;
  foreach d in array coalesce(p_dims, '{}') loop
    if s -> 'dims' -> d is null then raise exception 'Chiều "%" không thuộc nguồn này', d using errcode = '22023'; end if;
    v_i := v_i + 1; v_sel := v_sel || format('%s as d%s', s -> 'dims' -> d ->> 1, v_i); v_grp := v_grp || v_i::text;
    v_cols := v_cols || jsonb_build_object('key', d, 'label', s -> 'dims' -> d ->> 0, 'type', 'dim');
  end loop;
  v_i := 0;
  for m in select * from jsonb_array_elements(p_measures) loop
    v_key := m ->> 'key'; v_agg := coalesce(nullif(m ->> 'agg', ''), 'sum');
    if v_key = 'count' then v_sel := v_sel || format('count(*)::numeric as m%s', v_i); v_cols := v_cols || jsonb_build_object('key', 'count', 'label', 'Số lượng bản ghi', 'type', 'measure', 'agg', 'count');
    else
      if s -> 'measures' -> v_key is null then raise exception 'Chỉ số "%" không thuộc nguồn này', v_key using errcode = '22023'; end if;
      if v_agg not in ('sum', 'avg', 'min', 'max') then raise exception 'Phép tính không hợp lệ' using errcode = '22023'; end if;
      v_perm := s -> 'measures' -> v_key ->> 1;
      if v_perm is not null and not app.has_permission(v_perm) then raise exception 'Bạn không có quyền xem chỉ số "%"', s -> 'measures' -> v_key ->> 0 using errcode = '42501'; end if;
      v_sel := v_sel || format('%s(%I)::numeric as m%s', v_agg, v_key, v_i);
      v_cols := v_cols || jsonb_build_object('key', v_key, 'label', (s -> 'measures' -> v_key ->> 0) || case v_agg when 'sum' then '' when 'avg' then ' (TB)' when 'min' then ' (nhỏ nhất)' else ' (lớn nhất)' end, 'type', 'measure', 'agg', v_agg);
    end if;
    v_i := v_i + 1;
  end loop;
  if v_i = 0 then raise exception 'Chọn ít nhất một chỉ số' using errcode = '22023'; end if;
  if v_dfrom is not null then if v_dfrom !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Ngày bắt đầu không hợp lệ' using errcode = '22023'; end if; v_params := v_params || v_dfrom; v_where := v_where || format('%s >= ($1)[%s]::date', s ->> 'date', array_length(v_params, 1)); end if;
  if v_dto is not null then if v_dto !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Ngày kết thúc không hợp lệ' using errcode = '22023'; end if; v_params := v_params || v_dto; v_where := v_where || format('%s <= ($1)[%s]::date', s ->> 'date', array_length(v_params, 1)); end if;
  for f in select jsonb_object_keys(p_filters) loop
    if f in ('from', 'to') then continue; end if;
    if f !~ '^dim_' or s -> 'dims' -> substr(f, 5) is null then raise exception 'Bộ lọc "%" không hợp lệ', f using errcode = '22023'; end if;
    v_fv := nullif(trim(p_filters ->> f), '');
    if v_fv is null then continue; end if;
    if length(v_fv) > 120 then raise exception 'Giá trị lọc quá dài' using errcode = '22023'; end if;
    v_expr := s -> 'dims' -> substr(f, 5) ->> 1; v_params := v_params || v_fv; v_where := v_where || format('(%s)::text = ($1)[%s]', v_expr, array_length(v_params, 1));
  end loop;
  v_sql := format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select %s from %s src %s %s order by %s limit %s) t', array_to_string(v_sel, ', '), s ->> 'from',
    case when array_length(v_where, 1) > 0 then 'where ' || array_to_string(v_where, ' and ') else '' end, case when array_length(v_grp, 1) > 0 then 'group by ' || array_to_string(v_grp, ', ') else '' end,
    case when array_length(v_grp, 1) > 0 then 'm0 desc nulls last, d1' else '1' end, v_lim);
  execute v_sql into v_rows using v_params;
  perform app.write_audit(v_org, 'report.run', 'report', null, jsonb_build_object('source', p_source, 'dims', p_dims, 'measures', (select jsonb_agg(x ->> 'key') from jsonb_array_elements(p_measures) x), 'rows', jsonb_array_length(v_rows)));
  return jsonb_build_object('source', p_source, 'source_label', s ->> 'label', 'columns', v_cols, 'rows', v_rows, 'truncated', jsonb_array_length(v_rows) >= v_lim);
end $$;

-- Metric Registry: chỉ số báo cáo điều hành (domain sales)
insert into public.metric_definitions (code, domain, name, kind, definition, formula, source, period, permission, exclusions, drilldown, sort_order) values
 ('sales.bookings', 'sales', 'Doanh số ký', 'money', 'Giá trị ban đầu của hợp đồng được KÍCH HOẠT trong kỳ. Khác với giá trị nghiệm thu và thực thu.', 'Σ contracts.initial_value theo ngày kích hoạt', 'contracts', 'Kỳ chọn', null, 'Hợp đồng nháp / hủy / chưa hiệu lực; phụ lục tính riêng', 'contracts', 1),
 ('sales.amendments', 'sales', 'Phụ lục có hiệu lực', 'money', 'Giá trị điều chỉnh của phụ lục có hiệu lực trong kỳ (tăng / giảm).', 'Σ contract_amendments.delta_value theo ngày hiệu lực', 'contract_amendments', 'Kỳ chọn', null, 'Phụ lục chưa ký / chưa hiệu lực', 'contracts', 2),
 ('sales.accepted', 'sales', 'Giá trị nghiệm thu', 'money', 'Giá trị khách đã nghiệm thu trong kỳ — sổ nghiệm thu chung của hợp đồng và đơn hàng (không cộng trùng).', 'Σ contract_acceptances (chấp nhận) theo ngày nghiệm thu', 'contract_acceptances', 'Kỳ chọn', null, 'Nghiệm thu bị từ chối / yêu cầu chỉnh sửa', 'orders', 3),
 ('sales.cash', 'sales', 'Thực thu', 'money', 'Tiền đã thu và xác nhận ở Finance trong kỳ. Đây là dữ liệu kế toán thật; báo cáo không tạo hay sửa bút toán.', 'Σ incomes (đã xác nhận) theo ngày thu', 'incomes', 'Kỳ chọn', 'sales.view_finance', 'Phiếu thu đã hủy', 'finance', 4),
 ('sales.win_rate', 'sales', 'Tỷ lệ thắng', 'pct', 'Thắng / (thắng + thua) của cơ hội đóng trong kỳ.', 'won ÷ (won + lost)', 'opportunities', 'Kỳ chọn', null, 'Cơ hội còn mở', 'opportunities', 5),
 ('sales.avg_deal', 'sales', 'Giá trị trung bình mỗi deal', 'money', 'Giá trị trung bình cơ hội thắng trong kỳ.', 'AVG(value) của cơ hội thắng', 'opportunities', 'Kỳ chọn', null, '', 'opportunities', 6),
 ('sales.cycle_days', 'sales', 'Chu kỳ chốt', 'days', 'Số ngày trung bình từ tạo đến thắng của cơ hội thắng trong kỳ.', 'AVG(closed_on − created_at)', 'opportunities', 'Kỳ chọn', null, '', 'opportunities', 7),
 ('sales.quote_conv', 'sales', 'Chuyển đổi báo giá', 'pct', 'Theo cohort: trong các báo giá (bản mới nhất) gửi trong kỳ, tỷ lệ đã được khách chấp nhận (tính đến hiện tại).', 'accepted ÷ sent (cohort ngày gửi)', 'quotes', 'Kỳ chọn', null, 'Các phiên bản cũ', 'quotes', 8),
 ('sales.pipeline', 'sales', 'Pipeline đang mở', 'money', 'Giá trị cơ hội đang mở tại thời điểm xem (không theo kỳ).', 'Σ value của cơ hội mở', 'opportunities', 'Hiện tại', null, 'Cơ hội thắng / thua', 'opportunities', 9),
 ('sales.weighted', 'sales', 'Pipeline theo xác suất', 'money', 'Giá trị cơ hội mở × xác suất giai đoạn.', 'Σ value × probability', 'opportunities', 'Hiện tại', null, '', 'opportunities', 10),
 ('sales.receivable', 'sales', 'Công nợ phải thu', 'money', 'Mốc dự án đã nghiệm thu nhưng chưa thanh toán.', 'Σ project_milestones (đã nghiệm thu, chưa thu)', 'project_milestones', 'Hiện tại', 'sales.view_finance', '', 'finance', 11),
 ('sales.planned_profit', 'sales', 'Lợi nhuận dự kiến (đã ký)', 'money', 'Lợi nhuận dự kiến của hợp đồng kích hoạt trong kỳ: giá trị hiện hành − ngân sách chi phí dự án; thiếu dữ liệu thì không tính.', 'Σ contract planned_profit', 'contracts · project_budgets', 'Kỳ chọn', 'contracts.view_cost', 'Hợp đồng chưa có ngân sách chi phí', 'contracts', 12)
on conflict (code) do nothing;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['bi_report_sources', 'bi_report_run']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
