-- =====================================================================
-- 1013 · Quotation 360 (đọc): app.quote_rows — nguồn số liệu DUY NHẤT cho danh sách, KPI, chi tiết, xuất; so sánh phiên bản; định nghĩa KPI (Metric Registry)
-- Giá vốn / lợi nhuận chỉ trả về khi có quyền quotes.view_cost. Chỉ phiên bản mới nhất của mỗi báo giá gốc được tính vào KPI.
-- =====================================================================
create or replace function app.quote_rows(p_ids uuid[] default null)
returns table (id uuid, code text, root_id uuid, root_code text, version int, version_count int, is_latest boolean, status text, parent_id uuid,
  opportunity_id uuid, opp_code text, opp_name text, account_id uuid, account_name text, account_code text, owner_id uuid, owner_name text, dept_id uuid, dept_name text, recipient_name text,
  gross numeric, discount_total numeric, discount_pct numeric, subtotal numeric, tax_amount numeric, total numeric, cost numeric, profit numeric, margin_pct numeric, line_count int,
  approval_state text, approval_level int, approval_levels int, approval_hours numeric, response text, created_at timestamptz, updated_at timestamptz, submitted_at timestamptz, approved_at timestamptz,
  sent_at timestamptz, accepted_at timestamptz, expiry_date date, days_to_expiry int, expiring boolean, expired boolean, contract_id uuid, contract_code text, contract_status text,
  revision_limit int, special_payment boolean, delivery_days int)
language sql stable security definer set search_path = '' as $$
  with fam as (select q.root_id r, max(q.version) mv, count(*)::int vc from public.quotes q where q.org_id = app.current_org_id() and q.deleted_at is null group by 1),
  tot as (select i.quote_id, sum(a.gross) gross, sum(a.discount) disc, sum(i.unit_cost * i.quantity) cost, count(*)::int n from public.quote_items i cross join lateral app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent) a group by 1),
  cfg as (select (app.sales_cfg(app.current_org_id()) ->> 'quote_expiry_warn_days')::int warn, app.has_permission('quotes.view_cost') cost_ok, app.today() today)
  select q.id, q.code, q.root_id, rq.code, q.version, f.vc, q.version = f.mv, q.status::text, q.parent_id,
    o.id, o.code, o.name, a.id, a.name, a.code, own.id, own.full_name, dp.id, dp.name, q.recipient_name,
    coalesce(t.gross, 0), coalesce(t.disc, 0), case when coalesce(t.gross, 0) > 0 then round(t.disc / t.gross * 100, 2) end, q.subtotal, q.tax_amount, q.total,
    case when cfg.cost_ok and coalesce(t.cost, 0) > 0 then t.cost end,
    case when cfg.cost_ok and coalesce(t.cost, 0) > 0 then q.subtotal - t.cost end,
    case when cfg.cost_ok and coalesce(t.cost, 0) > 0 and q.subtotal > 0 then round((q.subtotal - t.cost) / q.subtotal * 100, 2) end,
    coalesce(t.n, 0),
    case when ap.n is null or ap.n = 0 then 'none' when ap.rej > 0 then 'rejected' when ap.pend > 0 then 'pending' else 'approved' end, ap.cur, coalesce(ap.n, 0),
    case when q.approved_at is not null and q.submitted_at is not null then round((extract(epoch from q.approved_at - q.submitted_at) / 3600)::numeric, 1) end,
    (select x.response from public.quote_acceptances x where x.quote_id = q.id order by x.recorded_at desc limit 1),
    q.created_at, q.updated_at, q.submitted_at, q.approved_at, q.sent_at, q.accepted_at, q.expiry_date,
    case when q.expiry_date is not null then q.expiry_date - cfg.today end,
    (q.status in ('sent', 'negotiating') and q.expiry_date is not null and q.expiry_date >= cfg.today and q.expiry_date <= cfg.today + cfg.warn),
    (q.status = 'expired' or (q.status in ('sent', 'negotiating') and q.expiry_date is not null and q.expiry_date < cfg.today)),
    c.id, c.code, c.status::text, q.revision_limit, q.special_payment, q.delivery_days
  from public.quotes q cross join cfg
  join fam f on f.r = q.root_id
  join public.quotes rq on rq.id = q.root_id
  join public.opportunities o on o.id = q.opportunity_id
  join public.accounts a on a.id = o.account_id
  left join public.profiles own on own.id = coalesce(q.owner_id, o.owner_id)
  left join public.departments dp on dp.id = own.department_id
  left join tot t on t.quote_id = q.id
  left join lateral (select count(*)::int n, count(*) filter (where x.status = 'pending')::int pend, count(*) filter (where x.status = 'rejected')::int rej, min(x.level) filter (where x.status = 'pending') cur
    from public.quote_approvals x where x.quote_id = q.id and x.status <> 'cancelled' and x.requested_at = (select max(y.requested_at) from public.quote_approvals y where y.quote_id = q.id and y.status <> 'cancelled')) ap on true
  left join lateral (select k.id, k.code, k.status from public.contracts k where k.quote_id = q.id and k.deleted_at is null order by k.created_at desc limit 1) c on true
  where q.org_id = app.current_org_id() and q.deleted_at is null and app.can_crm(false)
    and (app.has_permission('crm.view_all') or app.can_see_opp(q.opportunity_id)) and (p_ids is null or q.id = any (p_ids))
$$;
revoke all on function app.quote_rows(uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Danh sách: lọc / tìm không dấu / sắp xếp / phân trang phía máy chủ
-- ---------------------------------------------------------------------
create or replace function public.quote_list(p_q text default null, p_view text default null, p_f jsonb default '{}'::jsonb, p_mode text default 'and', p_sort text default 'created', p_dir text default 'desc',
  p_limit int default 20, p_offset int default 0, p_ids uuid[] default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_q text := nullif(trim(coalesce(p_q, '')), ''); v_like text; v_view text; v_adv text[] := '{}'; v_f jsonb := coalesce(p_f, '{}'::jsonb);
  v_order text; v_tmp text; v_res jsonb; v_lim int := least(greatest(coalesce(p_limit, 20), 1), 5000); v_off int := greatest(coalesce(p_offset, 0), 0); v_cost boolean := app.has_permission('quotes.view_cost');
  v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then ' asc nulls last' else ' desc nulls last' end; v_arr text[];
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem báo giá' using errcode = '42501'; end if;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(app.unaccent_vi(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_order := (case p_sort when 'code' then 'f.code' when 'account' then 'f.account_name' when 'opportunity' then 'f.opp_name' when 'owner' then 'f.owner_name' when 'status' then 'f.status' when 'total' then 'f.total'
    when 'subtotal' then 'f.subtotal' when 'discount' then 'f.discount_total' when 'profit' then (case when v_cost then 'f.profit' else 'f.created_at' end) when 'margin' then (case when v_cost then 'f.margin_pct' else 'f.created_at' end)
    when 'sent' then 'f.sent_at' when 'expiry' then 'f.expiry_date' when 'updated' then 'f.updated_at' else 'f.created_at' end) || v_dir || ', f.created_at desc, f.id';
  v_view := case coalesce(p_view, '')
    when 'draft' then $c$f.status = 'draft'$c$ when 'pending' then $c$f.status = 'pending_approval'$c$ when 'approved' then $c$f.status = 'approved'$c$ when 'sent' then $c$f.status = 'sent'$c$
    when 'negotiating' then $c$f.status = 'negotiating'$c$ when 'accepted' then $c$f.status = 'accepted'$c$ when 'rejected' then $c$f.status = 'rejected'$c$ when 'expiring' then 'f.expiring' when 'expired' then 'f.expired'
    when 'no_contract' then $c$(f.status = 'accepted' and f.contract_id is null)$c$ when 'mine' then format('f.owner_id = %L::uuid', auth.uid()) else 'true' end;
  if jsonb_typeof(v_f -> 'status') = 'array' and jsonb_array_length(v_f -> 'status') > 0 then
    v_arr := array(select x from jsonb_array_elements_text(v_f -> 'status') x where x ~ '^[a-z_]{3,20}$');
    if coalesce(array_length(v_arr, 1), 0) > 0 then v_adv := v_adv || format('f.status = any (%L::text[])', v_arr); end if;
  end if;
  if nullif(v_f ->> 'approval', '') in ('none', 'pending', 'approved', 'rejected') then v_adv := v_adv || format('f.approval_state = %L', v_f ->> 'approval'); end if;
  if nullif(v_f ->> 'owner', '') = 'none' then v_adv := array_append(v_adv, 'f.owner_id is null'::text);
  elsif nullif(v_f ->> 'owner', '') is not null then v_adv := v_adv || format('f.owner_id = %L::uuid', v_f ->> 'owner'); end if;
  if nullif(v_f ->> 'dept', '') is not null then v_adv := v_adv || format('f.dept_id = %L::uuid', v_f ->> 'dept'); end if;
  if nullif(v_f ->> 'account', '') is not null then v_adv := v_adv || format('f.account_id = %L::uuid', v_f ->> 'account'); end if;
  if nullif(v_f ->> 'opportunity', '') is not null then v_adv := v_adv || format('f.opportunity_id = %L::uuid', v_f ->> 'opportunity'); end if;
  if nullif(v_f ->> 'contract', '') = 'yes' then v_adv := array_append(v_adv, 'f.contract_id is not null'::text); elsif nullif(v_f ->> 'contract', '') = 'no' then v_adv := array_append(v_adv, 'f.contract_id is null'::text); end if;
  if nullif(v_f ->> 'value_min', '') is not null then v_adv := v_adv || format('f.total >= %L::numeric', v_f ->> 'value_min'); end if;
  if nullif(v_f ->> 'value_max', '') is not null then v_adv := v_adv || format('f.total <= %L::numeric', v_f ->> 'value_max'); end if;
  if nullif(v_f ->> 'created_from', '') is not null then v_adv := v_adv || format('f.created_at::date >= %L::date', v_f ->> 'created_from'); end if;
  if nullif(v_f ->> 'created_to', '') is not null then v_adv := v_adv || format('f.created_at::date <= %L::date', v_f ->> 'created_to'); end if;
  if nullif(v_f ->> 'sent_from', '') is not null then v_adv := v_adv || format('f.sent_at::date >= %L::date', v_f ->> 'sent_from'); end if;
  if nullif(v_f ->> 'sent_to', '') is not null then v_adv := v_adv || format('f.sent_at::date <= %L::date', v_f ->> 'sent_to'); end if;
  if nullif(v_f ->> 'expiry_from', '') is not null then v_adv := v_adv || format('f.expiry_date >= %L::date', v_f ->> 'expiry_from'); end if;
  if nullif(v_f ->> 'expiry_to', '') is not null then v_adv := v_adv || format('f.expiry_date <= %L::date', v_f ->> 'expiry_to'); end if;
  if v_cost and nullif(v_f ->> 'margin_below', '') is not null then v_adv := v_adv || format('f.margin_pct < %L::numeric', v_f ->> 'margin_below'); end if;
  v_tmp := case when coalesce(array_length(v_adv, 1), 0) = 0 then 'true' else '(' || array_to_string(v_adv, case when lower(coalesce(p_mode, 'and')) = 'or' then ' or ' else ' and ' end) || ')' end;
  execute format($f$
    with r as materialized (select * from app.quote_rows($1)),
    f as (select f.* from r as f where (%s) and %s and (coalesce(%L, 'latest') = 'all' or f.is_latest)
      and ($2::text is null or app.unaccent_vi(f.code || ' ' || f.root_code || ' ' || f.opp_name || ' ' || f.opp_code || ' ' || f.account_name || ' ' || coalesce(f.account_code, '') || ' ' || coalesce(f.owner_name, '') || ' ' || coalesce(f.recipient_name, '')) like $2))
    select jsonb_build_object('total', (select count(*) from f), 'sums', (select jsonb_build_object('total', coalesce(sum(f.total), 0), 'discount', coalesce(sum(f.discount_total), 0)) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(t)) from (select f.* from f order by %s limit $3 offset $4) t), '[]'::jsonb),
      'counts', (select jsonb_build_object('all', count(*), 'draft', count(*) filter (where f.status = 'draft'), 'pending', count(*) filter (where f.status = 'pending_approval'), 'approved', count(*) filter (where f.status = 'approved'),
        'sent', count(*) filter (where f.status = 'sent'), 'negotiating', count(*) filter (where f.status = 'negotiating'), 'accepted', count(*) filter (where f.status = 'accepted'), 'rejected', count(*) filter (where f.status = 'rejected'),
        'expiring', count(*) filter (where f.expiring), 'expired', count(*) filter (where f.expired), 'no_contract', count(*) filter (where f.status = 'accepted' and f.contract_id is null), 'mine', count(*) filter (where f.owner_id = %L::uuid)) from f))
  $f$, v_tmp, v_view, coalesce(v_f ->> 'versions', 'latest'), v_order, auth.uid()) into v_res using p_ids, v_like, v_lim, v_off;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- KPI (20 chỉ số — công thức ở metric_definitions): chỉ phiên bản mới nhất của mỗi báo giá gốc
-- ---------------------------------------------------------------------
create or replace function public.quote_kpis(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_from date := coalesce(p_from, date_trunc('month', app.today())::date); v_to date := coalesce(p_to, app.today()); v_cost boolean := app.has_permission('quotes.view_cost'); v_res jsonb;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem báo giá' using errcode = '42501'; end if;
  with r as materialized (select * from app.quote_rows(null) where is_latest and status <> 'revoked'),
  fin as (select * from r where status in ('accepted', 'rejected', 'expired') or expired)
  select jsonb_build_object('from', v_from, 'to', v_to,
    'total', (select count(*) from r), 'new', (select count(*) from r where r.version_count >= 1 and (select x.created_at::date from public.quotes x where x.id = r.root_id) between v_from and v_to),
    'draft', (select count(*) from r where status = 'draft'), 'pending', (select count(*) from r where status = 'pending_approval'), 'approved', (select count(*) from r where status = 'approved'),
    'sent', (select count(*) from r where status = 'sent'), 'negotiating', (select count(*) from r where status = 'negotiating'), 'accepted', (select count(*) from r where status = 'accepted'),
    'rejected', (select count(*) from r where status = 'rejected'), 'expiring', (select count(*) from r where expiring), 'expired', (select count(*) from r where expired),
    'no_contract', (select count(*) from r where status = 'accepted' and contract_id is null),
    'value', (select coalesce(sum(total), 0) from r where (select x.created_at::date from public.quotes x where x.id = r.root_id) between v_from and v_to),
    'accepted_value', (select coalesce(sum(total), 0) from r where status = 'accepted' and accepted_at::date between v_from and v_to),
    'conversion', (select case when count(*) filter (where status in ('accepted', 'rejected') or expired) > 0 then round(count(*) filter (where status = 'accepted')::numeric / count(*) filter (where status in ('accepted', 'rejected') or expired) * 100, 1) end
      from r where sent_at::date between v_from and v_to),
    'discount', (select coalesce(sum(discount_total), 0) from r where (select x.created_at::date from public.quotes x where x.id = r.root_id) between v_from and v_to),
    'cost', case when v_cost then (select sum(cost) from r where cost is not null and (select x.created_at::date from public.quotes x where x.id = r.root_id) between v_from and v_to) end,
    'profit', case when v_cost then (select sum(profit) from r where cost is not null and (select x.created_at::date from public.quotes x where x.id = r.root_id) between v_from and v_to) end,
    'margin', case when v_cost then (select case when sum(subtotal) > 0 then round(sum(profit) / sum(subtotal) * 100, 1) end from r where cost is not null and (select x.created_at::date from public.quotes x where x.id = r.root_id) between v_from and v_to) end,
    'approval_hours', (select round(avg(approval_hours), 1) from r where approval_hours is not null and approved_at::date between v_from and v_to),
    'cost_ok', v_cost) into v_res;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- So sánh hai phiên bản (cùng báo giá gốc): dòng, điều khoản, tổng
-- ---------------------------------------------------------------------
create or replace function public.quote_compare(p_a uuid, p_b uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.quotes; b public.quotes; v_cost boolean := app.has_permission('quotes.view_cost'); v_lines jsonb; v_terms jsonb := '[]'::jsonb; f text;
begin
  select * into a from public.quotes where id = p_a and org_id = app.current_org_id() and deleted_at is null;
  select * into b from public.quotes where id = p_b and org_id = app.current_org_id() and deleted_at is null;
  if a.id is null or b.id is null or not app.can_see_quote(a.id) or not app.can_see_quote(b.id) then raise exception 'Không tìm thấy báo giá' using errcode = 'P0002'; end if;
  if a.root_id <> b.root_id then raise exception 'Chỉ so sánh các phiên bản của cùng một báo giá' using errcode = '22023'; end if;
  with la as (select coalesce(product_id::text, lower(description)) k, * from public.quote_items where quote_id = a.id), lb as (select coalesce(product_id::text, lower(description)) k, * from public.quote_items where quote_id = b.id)
  select coalesce(jsonb_agg(jsonb_build_object('description', coalesce(lb.description, la.description), 'change',
      case when la.id is null then 'added' when lb.id is null then 'removed' when (la.quantity, la.unit_price, la.discount_percent, la.fee_percent, la.tax_percent) is distinct from (lb.quantity, lb.unit_price, lb.discount_percent, lb.fee_percent, lb.tax_percent) then 'changed' else 'same' end,
      'a', case when la.id is null then null else jsonb_build_object('quantity', la.quantity, 'unit_price', la.unit_price, 'discount_percent', la.discount_percent, 'tax_percent', la.tax_percent, 'amount', la.amount) end,
      'b', case when lb.id is null then null else jsonb_build_object('quantity', lb.quantity, 'unit_price', lb.unit_price, 'discount_percent', lb.discount_percent, 'tax_percent', lb.tax_percent, 'amount', lb.amount) end)
    order by coalesce(lb.position, la.position)), '[]'::jsonb) into v_lines from la full join lb on la.k = lb.k;
  foreach f in array array['scope_of_work', 'acceptance_criteria', 'payment_terms', 'delivery_days', 'expiry_date', 'revision_limit', 'recipient_name'] loop
    if to_jsonb(a) -> f is distinct from to_jsonb(b) -> f then v_terms := v_terms || jsonb_build_object('field', f, 'a', to_jsonb(a) -> f, 'b', to_jsonb(b) -> f); end if;
  end loop;
  return jsonb_build_object('a', jsonb_build_object('id', a.id, 'code', a.code, 'version', a.version, 'status', a.status, 'subtotal', a.subtotal, 'tax', a.tax_amount, 'total', a.total),
    'b', jsonb_build_object('id', b.id, 'code', b.code, 'version', b.version, 'status', b.status, 'subtotal', b.subtotal, 'tax', b.tax_amount, 'total', b.total),
    'delta_total', b.total - a.total, 'lines', v_lines, 'terms', v_terms, 'cost_ok', v_cost,
    'delta_cost', case when v_cost then (select sum(unit_cost * quantity) from public.quote_items where quote_id = b.id) - (select sum(unit_cost * quantity) from public.quote_items where quote_id = a.id) end);
end $$;

-- ---------------------------------------------------------------------
-- Metric Registry: 20 KPI báo giá (giao diện đọc công thức / nguồn / quyền từ đây)
-- ---------------------------------------------------------------------
insert into public.metric_definitions (code, domain, name, kind, definition, formula, source, period, permission, exclusions, drilldown, sort_order) values
 ('quote.total', 'quote', 'Tổng số báo giá', 'count', 'Số báo giá gốc (mỗi báo giá một lần, theo phiên bản mới nhất), trừ báo giá đã thu hồi.', 'Đếm phiên bản mới nhất của mỗi báo giá gốc', 'quotes (is_latest)', 'Toàn bộ', null, 'Phiên bản cũ / bị thay thế; báo giá thu hồi', 'all', 1),
 ('quote.new', 'quote', 'Báo giá mới', 'count', 'Báo giá gốc được tạo trong kỳ.', 'Đếm báo giá gốc có ngày tạo v1 trong kỳ', 'quotes.created_at (v1)', 'Kỳ chọn (mặc định tháng này)', null, 'Phiên bản v2, v3…', 'all', 2),
 ('quote.draft', 'quote', 'Báo giá nháp', 'count', 'Phiên bản mới nhất đang ở trạng thái Nháp.', 'Đếm trạng thái = Nháp', 'quotes.status', 'Hiện tại', null, '', 'draft', 3),
 ('quote.pending', 'quote', 'Báo giá chờ duyệt', 'count', 'Phiên bản mới nhất đang chờ phê duyệt.', 'Đếm trạng thái = Chờ duyệt', 'quotes.status', 'Hiện tại', null, '', 'pending', 4),
 ('quote.approved', 'quote', 'Báo giá đã duyệt', 'count', 'Đã duyệt đủ các cấp, chưa gửi khách.', 'Đếm trạng thái = Đã duyệt', 'quotes.status · quote_approvals', 'Hiện tại', null, '', 'approved', 5),
 ('quote.sent', 'quote', 'Báo giá đã gửi', 'count', 'Đã gửi khách, chưa có phản hồi cuối cùng.', 'Đếm trạng thái = Đã gửi', 'quotes.status', 'Hiện tại', null, '', 'sent', 6),
 ('quote.negotiating', 'quote', 'Báo giá đang thương lượng', 'count', 'Khách phản hồi đang thương lượng.', 'Đếm trạng thái = Đang thương lượng', 'quotes.status · quote_acceptances', 'Hiện tại', null, '', 'negotiating', 7),
 ('quote.accepted', 'quote', 'Khách hàng chấp nhận', 'count', 'Khách đã chấp nhận phiên bản mới nhất (có bản ghi phản hồi).', 'Đếm trạng thái = Đã chấp nhận', 'quotes.status · quote_acceptances', 'Hiện tại', null, '', 'accepted', 8),
 ('quote.rejected', 'quote', 'Khách hàng từ chối', 'count', 'Khách đã từ chối phiên bản mới nhất.', 'Đếm trạng thái = Từ chối', 'quotes.status · quote_acceptances', 'Hiện tại', null, '', 'rejected', 9),
 ('quote.expiring', 'quote', 'Báo giá sắp hết hạn', 'count', 'Đã gửi / thương lượng, hết hạn trong số ngày cấu hình (mặc định 7).', 'Đếm đã gửi / thương lượng có 0 ≤ hạn − hôm nay ≤ ngưỡng', 'quotes.expiry_date · sales_settings', 'Hiện tại', null, '', 'expiring', 10),
 ('quote.expired', 'quote', 'Báo giá hết hạn', 'count', 'Trạng thái Hết hạn hoặc đã gửi / thương lượng nhưng quá hạn.', 'Đếm hết hạn', 'quotes.expiry_date', 'Hiện tại', null, '', 'expired', 11),
 ('quote.no_contract', 'quote', 'Chưa chuyển hợp đồng', 'count', 'Khách đã chấp nhận nhưng chưa có hợp đồng.', 'Đếm chấp nhận mà không có hợp đồng', 'quotes · contracts', 'Hiện tại', null, '', 'no_contract', 12),
 ('quote.value', 'quote', 'Tổng giá trị báo giá', 'money', 'Tổng giá trị (gồm thuế) các báo giá gốc tạo trong kỳ, theo phiên bản mới nhất; không cộng các phiên bản.', 'Σ total phiên bản mới nhất', 'quotes.total', 'Kỳ chọn', null, 'Phiên bản cũ; thu hồi. Không phải giá trị hợp đồng / doanh thu', 'all', 13),
 ('quote.accepted_value', 'quote', 'Giá trị được chấp nhận', 'money', 'Tổng giá trị báo giá được khách chấp nhận trong kỳ.', 'Σ total, trạng thái chấp nhận, ngày chấp nhận trong kỳ', 'quotes.total · accepted_at', 'Kỳ chọn', null, 'Không phải doanh thu kế toán', 'accepted', 14),
 ('quote.conversion', 'quote', 'Tỷ lệ chuyển đổi', 'pct', 'Trong các báo giá đã gửi trong kỳ và đã có kết quả (chấp nhận / từ chối / hết hạn): tỷ lệ được chấp nhận.', 'chấp nhận / (chấp nhận + từ chối + hết hạn) × 100', 'quotes', 'Kỳ chọn (theo ngày gửi)', null, 'Chưa có kết quả → loại khỏi mẫu', 'sent', 15),
 ('quote.discount', 'quote', 'Tổng chiết khấu', 'money', 'Tổng tiền chiết khấu của các báo giá tạo trong kỳ.', 'Σ (đơn giá × SL × % chiết khấu) theo dòng', 'quote_items · app.line_calc', 'Kỳ chọn', null, '', 'all', 16),
 ('quote.cost', 'quote', 'Giá vốn dự kiến', 'money', 'Tổng giá vốn dòng của các báo giá có dữ liệu giá vốn.', 'Σ (giá vốn × SL)', 'quote_items.unit_cost', 'Kỳ chọn', 'quotes.view_cost', 'Báo giá chưa nhập giá vốn (không tính 0)', 'all', 17),
 ('quote.profit', 'quote', 'Lợi nhuận dự kiến', 'money', 'Trước thuế − giá vốn dự kiến, chỉ báo giá có giá vốn.', 'Σ (subtotal − giá vốn)', 'quotes · quote_items', 'Kỳ chọn', 'quotes.view_cost', 'Báo giá chưa có giá vốn', 'all', 18),
 ('quote.margin', 'quote', 'Biên lợi nhuận dự kiến', 'pct', 'Lợi nhuận dự kiến / doanh thu trước thuế của các báo giá có giá vốn.', 'Σ lợi nhuận / Σ subtotal × 100', 'quotes · quote_items', 'Kỳ chọn', 'quotes.view_cost', 'Báo giá chưa có giá vốn', 'all', 19),
 ('quote.approval_hours', 'quote', 'Thời gian phê duyệt trung bình', 'hours', 'Từ lúc gửi duyệt đến lúc duyệt xong (tất cả các cấp).', 'TB (approved_at − submitted_at) theo giờ', 'quotes.submitted_at · approved_at', 'Kỳ chọn (theo ngày duyệt)', null, 'Báo giá chưa duyệt xong', 'approved', 20)
on conflict (code) do nothing;

do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['quote_list', 'quote_kpis', 'quote_compare']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
