-- =====================================================================
-- 1012 · Quotation 360 (schema + quy tắc)
--   • chuỗi phiên bản (root_id / parent_id) — mỗi báo giá gốc có v1, v2…; KPI chỉ tính phiên bản mới nhất
--   • điều khoản thương mại (phạm vi, tiêu chí nghiệm thu, thời gian thực hiện, điều khoản thanh toán), lịch thanh toán, giá vốn dòng
--   • phê duyệt nhiều cấp theo PHIÊN BẢN (quote_approvals) + dấu vân tay nội dung; phản hồi khách hàng (quote_acceptances)
-- Chỉ THÊM (tương thích ngược). Rollback: docs/ban-hang-360.md
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cột mới
-- ---------------------------------------------------------------------
alter table public.quotes
  add column root_id uuid, add column parent_id uuid, add column scope_of_work text, add column delivery_days int check (delivery_days is null or delivery_days between 1 and 3650),
  add column acceptance_criteria text, add column payment_terms text, add column valid_from date, add column revision_limit int check (revision_limit is null or revision_limit between 0 and 100),
  add column special_payment boolean not null default false, add column submitted_at timestamptz, add column approved_at timestamptz, add column revoked_reason text,
  add column revoked_at timestamptz, add column revoked_by uuid references auth.users(id) on delete set null, add column internal_note text, add column video_spec jsonb;
update public.quotes set root_id = id where root_id is null;
alter table public.quotes alter column root_id set not null;
alter table public.quotes add foreign key (org_id, root_id) references public.quotes(org_id, id) on delete restrict deferrable initially deferred,
  add foreign key (org_id, parent_id) references public.quotes(org_id, id) on delete set null (parent_id);
create unique index quotes_root_version_unique on public.quotes(root_id, version) where deleted_at is null;
create index quotes_root_idx on public.quotes(root_id);
create index quotes_opp_idx on public.quotes(opportunity_id);
create index quotes_status_idx on public.quotes(org_id, status) where deleted_at is null;
alter table public.quote_items add column unit_cost numeric(16,2) not null default 0 check (unit_cost >= 0), add column scope_note text, add column video_spec jsonb;

create or replace function app.trg_quote_root() returns trigger language plpgsql as $$
begin
  if new.root_id is null then new.root_id := new.id; end if;
  return new;
end $$;
create trigger quotes_root before insert on public.quotes for each row execute function app.trg_quote_root();

-- ---------------------------------------------------------------------
-- 2. Lịch thanh toán, phê duyệt theo phiên bản, phản hồi của khách hàng
-- ---------------------------------------------------------------------
create table public.quote_payment_lines (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, quote_id uuid not null, position int not null default 1,
  label text not null check (length(trim(label)) between 1 and 120), percent numeric(6,3) not null check (percent > 0 and percent <= 100),
  due_rule text not null default 'on_acceptance' check (due_rule in ('on_signing', 'on_acceptance', 'on_milestone', 'on_delivery', 'after_acceptance', 'net_days', 'recurring')),
  due_days int check (due_days is null or due_days between 0 and 365), note text, unique (org_id, id), unique (quote_id, position),
  foreign key (org_id, quote_id) references public.quotes(org_id, id) on delete cascade);
create table public.quote_approvals (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, quote_id uuid not null, level int not null check (level between 1 and 6), perm text not null, label text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'skipped')), reasons text[] not null default '{}', fingerprint text,
  requested_by uuid default auth.uid() references auth.users(id) on delete set null, requested_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz, comment text, unique (org_id, id), unique (quote_id, level, requested_at),
  foreign key (org_id, quote_id) references public.quotes(org_id, id) on delete cascade);
create index quote_approvals_quote_idx on public.quote_approvals(quote_id, status);
create table public.quote_acceptances (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, quote_id uuid not null, response text not null check (response in ('accepted', 'rejected', 'negotiating')),
  responded_by_name text, responded_on date not null default current_date, method text not null default 'other' check (method in ('email', 'meeting', 'phone', 'signed_copy', 'portal', 'other', 'migrated')),
  note text, evidence_file_id uuid, fingerprint text, recorded_by uuid default auth.uid() references auth.users(id) on delete set null, recorded_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, quote_id) references public.quotes(org_id, id) on delete cascade);
create index quote_acceptances_quote_idx on public.quote_acceptances(quote_id, recorded_at desc);
do $$ declare t text; begin
  foreach t in array array['quote_payment_lines', 'quote_approvals', 'quote_acceptances'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = app.current_org_id() and app.can_see_quote(quote_id))', t || '_sel', t);
  end loop;
end $$;
-- phản hồi cũ → bản ghi (để mọi báo giá đã chấp nhận / từ chối đều có chứng từ)
insert into public.quote_acceptances (org_id, quote_id, response, responded_on, method, note, recorded_at)
select org_id, id, status::text, coalesce(customer_response_at, accepted_at, updated_at)::date, 'migrated', 'Chuyển từ dữ liệu cũ', coalesce(customer_response_at, accepted_at, updated_at)
from public.quotes where status in ('accepted', 'rejected') and deleted_at is null;

-- ---------------------------------------------------------------------
-- 3. Tính toán duy nhất cho báo giá (cùng công thức app.line_calc của cơ hội)
-- ---------------------------------------------------------------------
create or replace function app.quote_totals(p_id uuid, out subtotal numeric, out discount numeric, out tax numeric, out total numeric, out cost numeric, out gross numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(a.net + a.fee_amount), 0), coalesce(sum(a.discount), 0), coalesce(sum(a.tax_amount), 0), coalesce(sum(a.total), 0), coalesce(sum(i.unit_cost * i.quantity), 0), coalesce(sum(a.gross), 0)
  from public.quote_items i cross join lateral app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent) a where i.quote_id = p_id
$$;
create or replace function app.quote_recalc(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t record;
begin
  select * into t from app.quote_totals(p_id);
  update public.quote_items i set amount = a.total from (select x.id, (app.line_calc(x.unit_price, x.quantity, x.discount_percent, x.fee_percent, x.tax_percent)).total from public.quote_items x where x.quote_id = p_id) a(id, total) where i.id = a.id and i.amount is distinct from a.total;
  update public.quotes set subtotal = t.subtotal, tax_amount = t.tax, total = t.total where id = p_id;
end $$;
-- dấu vân tay nội dung thương mại của một phiên bản (dòng + điều khoản + lịch thanh toán)
create or replace function app.quote_fingerprint(p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select md5(coalesce((select string_agg(concat_ws('|', i.position, i.product_id, i.description, i.quantity, i.unit_price, i.discount_percent, i.fee_percent, i.tax_percent, i.unit_cost), ';' order by i.position, i.id) from public.quote_items i where i.quote_id = q.id), '')
    || '#' || coalesce((select string_agg(concat_ws('|', p.position, p.label, p.percent, p.due_rule, p.due_days), ';' order by p.position) from public.quote_payment_lines p where p.quote_id = q.id), '')
    || '#' || concat_ws('|', q.scope_of_work, q.acceptance_criteria, q.payment_terms, q.delivery_days, q.expiry_date, q.special_payment, q.revision_limit))
  from public.quotes q where q.id = p_id
$$;
revoke all on function app.quote_totals(uuid), app.quote_recalc(uuid), app.quote_fingerprint(uuid) from public, anon, authenticated;

-- Chỉ phiên bản MỚI NHẤT của mỗi báo giá gốc được tính vào KPI / dự báo (không cộng trùng)
create or replace function app.quote_is_latest(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select q.version = (select max(x.version) from public.quotes x where x.root_id = q.root_id and x.deleted_at is null) from public.quotes q where q.id = p_id
$$;
revoke all on function app.quote_is_latest(uuid) from public, anon, authenticated;

-- Cấp phê duyệt cần thiết của một phiên bản: cấp "always" luôn cần; cấp khác khi thỏa bất kỳ điều kiện nào (cấu hình ở sales_settings)
create or replace function app.quote_required_levels(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes; t record; v_cfg jsonb; lv jsonb; v_out jsonb := '[]'::jsonb; v_reasons text[]; v_disc numeric; v_dpct numeric; v_margin numeric; v_below boolean; v_free int; o public.opportunities;
begin
  select * into q from public.quotes where id = p_id;
  if not found then return v_out; end if;
  select * into o from public.opportunities where id = q.opportunity_id;
  select * into t from app.quote_totals(p_id);
  v_cfg := app.sales_cfg(q.org_id); v_free := (v_cfg ->> 'free_revisions')::int;
  select coalesce(max(discount_percent), 0) into v_disc from public.quote_items where quote_id = p_id;
  v_dpct := case when t.gross > 0 then round(t.discount / t.gross * 100, 2) else 0 end;
  v_margin := case when t.subtotal > 0 and t.cost > 0 then round((t.subtotal - t.cost) / t.subtotal * 100, 2) end;
  select exists (select 1 from public.quote_items i join public.price_book_products pb on pb.price_book_id = o.price_book_id and pb.product_id = i.product_id
      where i.quote_id = p_id and pb.min_unit_price is not null and round(i.unit_price * (1 - i.discount_percent / 100), 2) < pb.min_unit_price) into v_below;
  for lv in select * from jsonb_array_elements(v_cfg -> 'quote_approval') order by (value ->> 'level')::int loop
    v_reasons := '{}';
    if coalesce((lv ->> 'always')::boolean, false) then v_reasons := v_reasons || 'Bắt buộc theo quy trình'::text; end if;
    if lv ? 'discount_above' and greatest(v_disc, v_dpct) > (lv ->> 'discount_above')::numeric then v_reasons := v_reasons || ('Chiết khấu vượt ' || (lv ->> 'discount_above') || '%')::text; end if;
    if lv ? 'margin_below' and v_margin is not null and v_margin < (lv ->> 'margin_below')::numeric then v_reasons := v_reasons || ('Biên lợi nhuận dưới ' || (lv ->> 'margin_below') || '%')::text; end if;
    if lv ? 'total_above' and t.total > (lv ->> 'total_above')::numeric then v_reasons := v_reasons || ('Giá trị vượt ' || to_char((lv ->> 'total_above')::numeric, 'FM999G999G999G999')::text || ' ₫')::text; end if;
    if lv ? 'revisions_above' and coalesce(q.revision_limit, 0) > greatest((lv ->> 'revisions_above')::int, v_free) then v_reasons := v_reasons || 'Cam kết số lần chỉnh sửa vượt tiêu chuẩn'::text; end if;
    if coalesce((lv ->> 'special_payment')::boolean, false) and (q.special_payment or exists (select 1 from public.quote_payment_lines p where p.quote_id = p_id and p.due_days > 60)) then v_reasons := v_reasons || 'Điều khoản thanh toán đặc biệt'::text; end if;
    if (lv ->> 'level')::int >= 2 and v_below then v_reasons := v_reasons || 'Giá bán thấp hơn mức tối thiểu'::text; end if;
    if array_length(v_reasons, 1) > 0 then v_out := v_out || jsonb_build_object('level', (lv ->> 'level')::int, 'perm', lv ->> 'perm', 'label', lv ->> 'label', 'reasons', to_jsonb(v_reasons)); end if;
  end loop;
  return v_out;
end $$;
revoke all on function app.quote_required_levels(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Chỉ phiên bản nháp được sửa; bản chụp điều kiện bổ sung các trường mới khi phát hành
-- ---------------------------------------------------------------------
create or replace function app.trg_quote_lines_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status public.quote_status; v_q uuid := coalesce(new.quote_id, old.quote_id);
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  select status into v_status from public.quotes where id = v_q;
  if found and v_status <> 'draft' then raise exception 'Báo giá đã phát hành — nội dung được giữ nguyên, hãy tạo phiên bản mới' using errcode = '22023'; end if;
  return coalesce(new, old);
end $$;
create trigger quote_payment_lines_guard before insert or update or delete on public.quote_payment_lines for each row execute function app.trg_quote_lines_guard();

create or replace function app.trg_quote_snapshot() returns trigger language plpgsql security definer set search_path = '' as $$
declare o public.opportunities%rowtype; t record;
begin
  if new.status is distinct from old.status then
    if new.status = 'sent' and old.status is distinct from 'negotiating' then
      select * into o from public.opportunities where id = new.opportunity_id;
      select * into t from app.quote_totals(new.id);
      new.sent_at := now();
      new.terms_snapshot := jsonb_build_object('issued_at', now(), 'version', new.version, 'price_book_id', o.price_book_id, 'payment_terms', coalesce(new.payment_terms, o.payment_terms), 'commercial_terms', o.commercial_terms,
        'scope_of_work', new.scope_of_work, 'acceptance_criteria', new.acceptance_criteria, 'delivery_days', new.delivery_days, 'revision_limit', new.revision_limit, 'expiry_date', new.expiry_date,
        'subtotal', new.subtotal, 'tax', new.tax_amount, 'total', new.total, 'discount', t.discount, 'currency', 'VND', 'fingerprint', app.quote_fingerprint(new.id),
        'lines', (select count(*) from public.quote_items where quote_id = new.id),
        'payment_lines', coalesce((select jsonb_agg(jsonb_build_object('label', p.label, 'percent', p.percent, 'due_rule', p.due_rule, 'due_days', p.due_days) order by p.position) from public.quote_payment_lines p where p.quote_id = new.id), '[]'::jsonb),
        'price_book_version', (select version from public.price_books where id = o.price_book_id));
    elsif new.status in ('accepted', 'rejected') then
      new.customer_response := new.status; new.customer_response_at := now();
    elsif new.status = 'negotiating' then
      new.customer_response := 'negotiating'; new.customer_response_at := now();
    end if;
    if new.status = 'pending_approval' then new.submitted_at := now(); end if;
    if new.status = 'approved' then new.approved_at := now(); end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 5. Dấu thời gian cập nhật chính xác (khóa lạc quan trong Quote Builder) và chứng từ phản hồi cho dữ liệu nạp hệ thống (seed / nhập)
-- ---------------------------------------------------------------------
create or replace function app.trg_quote_stamp() returns trigger language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger quotes_zstamp before update on public.quotes for each row execute function app.trg_quote_stamp();

create or replace function app.trg_quote_acceptance_sys() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null and new.status in ('accepted', 'rejected') and not exists (select 1 from public.quote_acceptances where quote_id = new.id) then
    insert into public.quote_acceptances (org_id, quote_id, response, responded_on, method, note, recorded_at)
    values (new.org_id, new.id, new.status::text, coalesce(new.customer_response_at, new.accepted_at, now())::date, 'migrated', 'Ghi nhận từ dữ liệu hệ thống', coalesce(new.customer_response_at, new.accepted_at, now()));
  end if;
  return null;
end $$;
create trigger quotes_acceptance_sys after insert or update of status on public.quotes for each row execute function app.trg_quote_acceptance_sys();
