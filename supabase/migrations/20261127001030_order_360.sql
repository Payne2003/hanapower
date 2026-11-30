-- =====================================================================
-- Order Management 360 — cấu trúc dữ liệu (CHỈ THÊM, tương thích ngược)
--   Dùng lại: orders (đơn hàng cũ giữ nguyên), contracts / contract_items (nguồn cam kết), contract_acceptances (SỔ NGHIỆM THU DUY NHẤT — đơn hàng ghi vào đó, không lập sổ riêng),
--   videos / projects / tasks / expenses (mô-đun Video & Dự án hiện có), crm_files (kho tệp chung), tasks (công việc), audit_logs.
-- =====================================================================
alter table public.orders
  add column project_id uuid, add column priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  add column start_date date, add column due_date date, add column production_lead_id uuid references auth.users(id) on delete set null,
  add column request_key text, add column hold_reason text, add column cancel_reason text, add column status_before_hold public.order_status,
  add column confirmed_at timestamptz, add column delivered_at timestamptz, add column accepted_at timestamptz, add column completed_at timestamptz,
  add column customer_note text, add column internal_note text;
alter table public.orders add foreign key (org_id, project_id) references public.projects(org_id, id) on delete set null (project_id);
create unique index orders_request_key_idx on public.orders(org_id, request_key) where request_key is not null;
create index orders_contract_idx on public.orders(contract_id) where deleted_at is null;

-- Dòng đơn hàng = phần số lượng được PHÂN BỔ từ một dòng hợp đồng (không vượt cam kết)
create table public.order_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, contract_item_id uuid, position int not null default 1,
  description text not null check (length(trim(description)) between 1 and 300), unit text, quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(16,2) not null default 0 check (unit_price >= 0), discount_percent numeric(6,3) not null default 0, fee_percent numeric(6,3) not null default 0, tax_percent numeric(6,3) not null default 0,
  amount numeric(16,2) not null default 0, unit_cost numeric(16,2) not null default 0,
  status text not null default 'planned' check (status in ('planned', 'in_production', 'qc', 'review', 'revision', 'delivered', 'accepted', 'cancelled')),
  owner_id uuid references auth.users(id) on delete set null, due_date date, video_id uuid, legacy boolean not null default false, note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, order_id) references public.orders(org_id, id) on delete cascade,
  foreign key (org_id, contract_item_id) references public.contract_items(org_id, id) on delete restrict,
  foreign key (org_id, video_id) references public.videos(org_id, id) on delete set null (video_id));
create unique index order_items_alloc_idx on public.order_items(order_id, contract_item_id) where contract_item_id is not null;
create unique index order_items_video_idx on public.order_items(video_id) where video_id is not null;
create index order_items_contract_item_idx on public.order_items(contract_item_id) where contract_item_id is not null;

-- WBS: các đầu việc theo dòng (có thể phân cấp); tiến độ = tỷ trọng đầu việc đã xong
create table public.order_wbs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, order_item_id uuid, parent_id uuid references public.order_wbs(id) on delete cascade, position int not null default 1,
  name text not null check (length(trim(name)) between 1 and 200), kind text not null default 'production' check (kind in ('preproduction', 'production', 'post', 'qc', 'delivery', 'other')),
  weight numeric(8,2) not null default 1 check (weight > 0), owner_id uuid references auth.users(id) on delete set null, planned_start date, planned_end date,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done', 'blocked')), done_at timestamptz, task_id uuid, note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, order_id) references public.orders(org_id, id) on delete cascade,
  foreign key (org_id, order_item_id) references public.order_items(org_id, id) on delete cascade,
  check (planned_end is null or planned_start is null or planned_end >= planned_start));
create index order_wbs_order_idx on public.order_wbs(order_id, position);

-- Kế hoạch nguồn lực (giờ kế hoạch theo người) — năng lực tiêu chuẩn 8 giờ / ngày làm việc (ghi rõ ở báo cáo)
create table public.order_resources (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade, role text not null default 'member' check (length(trim(role)) between 1 and 60),
  planned_hours numeric(8,2) not null check (planned_hours > 0 and planned_hours <= 2000), start_date date not null, end_date date not null, note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), foreign key (org_id, order_id) references public.orders(org_id, id) on delete cascade, check (end_date >= start_date));
create index order_resources_user_idx on public.order_resources(user_id, start_date, end_date);

-- Kiểm tra chất lượng (QC): bảng kiểm theo dòng; phải đạt toàn bộ mục bắt buộc trước khi gửi khách duyệt
create table public.order_qc_checks (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, order_item_id uuid not null, label text not null check (length(trim(label)) between 1 and 200),
  required boolean not null default true, result text not null default 'pending' check (result in ('pending', 'passed', 'failed')), checked_by uuid references auth.users(id) on delete set null, checked_at timestamptz, note text,
  created_at timestamptz not null default now(), unique (org_id, id), foreign key (org_id, order_id) references public.orders(org_id, id) on delete cascade,
  foreign key (org_id, order_item_id) references public.order_items(org_id, id) on delete cascade);
create index order_qc_item_idx on public.order_qc_checks(order_item_id);

-- Yêu cầu chỉnh sửa của khách: đếm theo dòng, so với số lần chỉnh sửa cam kết trong hợp đồng
create table public.order_revisions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, order_item_id uuid not null, seq int not null, requested_on date not null default current_date,
  requested_by_name text not null check (length(trim(requested_by_name)) between 1 and 120), content text not null check (length(trim(content)) between 1 and 2000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'rejected')), chargeable boolean not null default false, resolution text, resolved_at timestamptz,
  recorded_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  unique (org_id, id), unique (order_item_id, seq), foreign key (org_id, order_id) references public.orders(org_id, id) on delete cascade,
  foreign key (org_id, order_item_id) references public.order_items(org_id, id) on delete cascade);

-- Bàn giao cho khách (Delivery Center)
create table public.order_deliveries (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, order_item_id uuid not null, quantity numeric(14,3) not null check (quantity > 0),
  delivered_on date not null default current_date, method text not null default 'link' check (method in ('link', 'file', 'meeting', 'other')), url text, note text, file_id uuid,
  status text not null default 'delivered' check (status in ('delivered', 'confirmed', 'rejected')), delivered_by uuid default auth.uid() references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now(), unique (org_id, id), foreign key (org_id, order_id) references public.orders(org_id, id) on delete cascade,
  foreign key (org_id, order_item_id) references public.order_items(org_id, id) on delete cascade);

-- RLS: xem theo quyền xem đơn hàng; ghi chỉ qua RPC (security definer)
do $$ declare t text; begin
  foreach t in array array['order_items', 'order_wbs', 'order_resources', 'order_qc_checks', 'order_revisions', 'order_deliveries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = app.current_org_id() and app.can_see_order(order_id))', t || '_sel', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Công thức và bảo vệ: tiền tính ở CSDL (app.line_calc), không phân bổ vượt cam kết
-- ---------------------------------------------------------------------
create or replace function app.trg_order_item_calc() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_cq numeric; v_used numeric; v_ci public.contract_items;
begin
  new.amount := (app.line_calc(new.unit_price, new.quantity, new.discount_percent, new.fee_percent, new.tax_percent)).total;
  new.updated_at := now();
  if new.contract_item_id is not null and new.status <> 'cancelled' and (tg_op = 'INSERT' or new.quantity is distinct from old.quantity or old.status = 'cancelled') then
    select * into v_ci from public.contract_items where id = new.contract_item_id for update; -- khóa dòng hợp đồng để hai đơn hàng không cùng vượt cam kết
    select coalesce(sum(x.quantity), 0) into v_used from public.order_items x join public.orders o on o.id = x.order_id
      where x.contract_item_id = new.contract_item_id and x.status <> 'cancelled' and o.status <> 'cancelled' and o.deleted_at is null and x.id <> new.id;
    if v_used + new.quantity > v_ci.quantity then
      raise exception 'Phân bổ vượt số lượng cam kết của dòng hợp đồng "%" (đã phân bổ %, thêm %, cam kết %)', v_ci.description, v_used, new.quantity, v_ci.quantity using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger order_items_calc before insert or update on public.order_items for each row execute function app.trg_order_item_calc();

create or replace function app.order_recalc(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.orders set total = coalesce((select sum(amount) from public.order_items where order_id = p_id and status <> 'cancelled'), 0), updated_at = now() where id = p_id;
end $$;
create or replace function app.trg_order_item_recalc() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.order_recalc(coalesce(new.order_id, old.order_id));
  return null;
end $$;
create trigger order_items_recalc after insert or update or delete on public.order_items for each row execute function app.trg_order_item_recalc();
revoke all on function app.trg_order_item_calc(), app.order_recalc(uuid), app.trg_order_item_recalc() from public, anon, authenticated;

-- Dữ liệu cũ (đơn hàng chỉ có tổng): mỗi đơn có MỘT dòng "dữ liệu cũ" (không gắn dòng hợp đồng nên không tính vào phân bổ)
insert into public.order_items (org_id, order_id, position, description, unit, quantity, unit_price, amount, status, legacy, note)
select o.org_id, o.id, 1, 'Đơn hàng ' || o.code || ' (dữ liệu trước khi có dòng đơn hàng)', null, 1, o.total, o.total,
  case o.status when 'cancelled' then 'cancelled' else 'planned' end, true, 'Dòng tổng hợp từ dữ liệu cũ — không gắn dòng hợp đồng'
from public.orders o where not exists (select 1 from public.order_items x where x.order_id = o.id);
-- Dữ liệu nạp hệ thống (seed / nhập / demo, không có người dùng đăng nhập): đơn mới tự có một dòng tổng hợp
create or replace function app.trg_order_defaults() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then return null; end if;
  insert into public.order_items (org_id, order_id, position, description, quantity, unit_price, amount, status, legacy, note)
  select new.org_id, new.id, 1, 'Đơn hàng ' || new.code || ' (tổng hợp)', 1, new.total, new.total, case new.status when 'cancelled' then 'cancelled' else 'planned' end, true, 'Dòng tổng hợp do hệ thống tạo'
  where not exists (select 1 from public.order_items x where x.order_id = new.id);
  return null;
end $$;
create trigger orders_defaults after insert on public.orders for each row execute function app.trg_order_defaults();
revoke all on function app.trg_order_defaults() from public, anon, authenticated;

-- Nghiệm thu: sổ chung contract_acceptances có order_item_id → khóa ngoại để dữ liệu nhất quán
alter table public.contract_acceptances add foreign key (org_id, order_item_id) references public.order_items(org_id, id) on delete restrict;
create index contract_acceptances_order_item_idx on public.contract_acceptances(order_item_id) where order_item_id is not null;

-- Lịch sử trạng thái: ghi ở audit_logs (entity_type = 'order'); bảo vệ không sửa trực tiếp bảng trạng thái
create or replace function app.trg_order_wbs_done() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.done_at := case when new.status = 'done' then coalesce(old.done_at, now()) end;
  new.updated_at := now();
  return new;
end $$;
create trigger order_wbs_done before update on public.order_wbs for each row execute function app.trg_order_wbs_done();
revoke all on function app.trg_order_wbs_done() from public, anon, authenticated;
-- Hoàn thành công việc liên kết → đầu việc WBS hoàn thành (một nguồn: công việc của người thực hiện)
create or replace function app.trg_task_order_wbs() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.related_type = 'order' then
    update public.order_wbs set status = 'done' where task_id = new.id and status <> 'done';
  end if;
  return new;
end $$;
create trigger tasks_order_wbs_sync after update of status on public.tasks for each row execute function app.trg_task_order_wbs();
revoke all on function app.trg_task_order_wbs() from public, anon, authenticated;
