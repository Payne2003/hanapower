-- =====================================================================
-- 0997 · Contact 360 — hàm GHI (kiểm tra quyền tại CSDL): hồ sơ, trạng thái, hàng loạt, nhãn, công ty / quan hệ, Buying Committee, tài liệu liên quan,
--        tương tác, ticket, tệp, gộp trùng (có khôi phục), cấu hình điểm, automation, nhật ký xuất / nhập.
-- =====================================================================

create or replace function app.dedup_arr(p text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x order by o), '{}') from (select x, min(o) o from unnest(p) with ordinality t(x, o) where x is not null and x <> '' group by x) z
$$;
grant execute on function app.dedup_arr(text[]) to authenticated, service_role;

create or replace function app.contact_completeness(c public.contacts) returns int
language sql immutable set search_path = '' as $$
  select round(100.0 * (1 + (c.account_id is not null)::int + (nullif(trim(coalesce(c.job_title, '')), '') is not null)::int + (nullif(trim(coalesce(c.department, '')), '') is not null)::int
    + (cardinality(c.phones) > 0)::int + (cardinality(c.emails) > 0)::int + (c.owner_id is not null)::int + (c.source_id is not null)::int + (c.preferred_channel is not null)::int
    + (nullif(trim(coalesce(c.work_address, '')), '') is not null)::int) / 10)::int
$$;

-- ---------------------------------------------------------------------
-- Automation: mặc định chỉ thông báo trong ứng dụng (KHÔNG gửi email / tin nhắn ra ngoài). Mỗi sự kiện đúng một lần (khóa chống trùng).
-- ---------------------------------------------------------------------
create or replace function app.rule_on(p_org uuid, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select r.enabled from public.automation_rules r where r.org_id = p_org and r.kind = p_kind), p_kind in ('owner_changed', 'complaint_strategic'))
$$;
create or replace function app.rule_param(p_org uuid, p_kind text, p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(r.params ->> p_key, '')::numeric from public.automation_rules r where r.org_id = p_org and r.kind = p_kind), p_default)
$$;
create or replace function app.rule_targets(p_org uuid, p_kind text, p_owner uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array(select distinct u from (
    select p_owner u where coalesce((select r.recipients from public.automation_rules r where r.org_id = p_org and r.kind = p_kind), 'owner') in ('owner', 'both') and p_owner is not null
    union all select ur.user_id from public.user_roles ur join public.profiles pr on pr.id = ur.user_id and pr.is_active
      where ur.role in ('manager', 'system_admin') and pr.org_id = p_org and coalesce((select r.recipients from public.automation_rules r where r.org_id = p_org and r.kind = p_kind), 'owner') in ('managers', 'both')) z where u is not null)
$$;
-- Giữ chỗ một sự kiện: true = chạy lần này; false = đã chạy (hoặc đã thử đủ 3 lần)
create or replace function app.auto_claim(p_org uuid, p_kind text, p_etype text, p_eid uuid, p_key text, p_msg text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  insert into public.automation_runs (org_id, rule_kind, entity_type, entity_id, dedup_key, status, message) values (p_org, p_kind, p_etype, p_eid, p_key, 'ok', left(p_msg, 300))
  on conflict (org_id, rule_kind, dedup_key) do update set attempts = public.automation_runs.attempts + 1, status = 'ok', message = excluded.message
    where public.automation_runs.status = 'error' and public.automation_runs.attempts < 3
  returning id into v;
  return v is not null;
end $$;
create or replace function app.auto_notify(p_org uuid, p_kind text, p_etype text, p_eid uuid, p_key text, p_msg text, p_link text, p_owner uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid; v_targets uuid[];
begin
  if not app.rule_on(p_org, p_kind) then return; end if;
  v_targets := app.rule_targets(p_org, p_kind, p_owner);
  if coalesce(cardinality(v_targets), 0) = 0 then return; end if;
  if not app.auto_claim(p_org, p_kind, p_etype, p_eid, p_key, p_msg) then return; end if;
  begin
    foreach u in array v_targets loop perform app.notify_direct(p_org, u, 'automation', p_msg, p_link); end loop;
  exception when others then
    update public.automation_runs set status = 'error', message = left(sqlerrm, 300) where org_id = p_org and rule_kind = p_kind and dedup_key = p_key;
  end;
end $$;

-- ---------------------------------------------------------------------
-- Hồ sơ liên hệ
-- ---------------------------------------------------------------------
create or replace function app.contact_apply_company(p_contact uuid, p_org uuid, p_new_account uuid, p_title text, p_dept text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.contact_affiliations set is_current = false, ended_on = coalesce(ended_on, app.today()) where contact_id = p_contact and is_current and account_id is distinct from p_new_account;
  if p_new_account is not null then
    insert into public.contact_affiliations (org_id, contact_id, account_id, job_title, department, started_on, is_current) values (p_org, p_contact, p_new_account, p_title, p_dept, app.today(), true)
    on conflict (contact_id, account_id) where is_current do update set job_title = excluded.job_title, department = excluded.department;
  end if;
end $$;

create or replace function public.save_contact(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_old public.contacts; v_id uuid := p_id; v_ln text; v_fn text; v_phones text[]; v_emails text[]; v_e text; v_ph text; v_owner uuid; v_acc uuid;
  v_title text; v_dept text; v_prim boolean; v_status public.contact_status; v_pii boolean := app.has_permission('contacts.view_pii'); v_consent text; v_dob date;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dữ liệu không hợp lệ' using errcode = '22023'; end if;
  if p_id is not null then
    select * into v_old from public.contacts where id = p_id and org_id = v_org and deleted_at is null for update;
    if not found or not app.can_see_contact(p_id) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  end if;
  v_ln := case when p ? 'last_name' then trim(p ->> 'last_name') else v_old.last_name end;
  v_fn := coalesce(case when p ? 'first_name' then trim(coalesce(p ->> 'first_name', '')) else v_old.first_name end, '');
  if v_ln is null or v_ln = '' then raise exception 'Nhập họ tên liên hệ' using errcode = '22023'; end if;
  if length(v_ln) > 120 or length(v_fn) > 120 then raise exception 'Họ tên quá dài' using errcode = '22023'; end if;
  v_phones := case when p ? 'phones' then app.dedup_arr(array(select app.clean_phone(x) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'phones') = 'array' then p -> 'phones' else '[]'::jsonb end) x)) else coalesce(v_old.phones, '{}') end;
  v_emails := case when p ? 'emails' then app.dedup_arr(array(select lower(trim(x)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'emails') = 'array' then p -> 'emails' else '[]'::jsonb end) x)) else coalesce(v_old.emails, '{}') end;
  foreach v_e in array v_emails loop if v_e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email không hợp lệ: %', v_e using errcode = '22023'; end if; end loop;
  if p ? 'phones' and jsonb_typeof(p -> 'phones') = 'array' then
    for v_ph in select x from jsonb_array_elements_text(p -> 'phones') x where trim(x) <> '' and (trim(x) !~ '^[0-9 +().-]+$' or app.clean_phone(x) = '') loop raise exception 'Số điện thoại không hợp lệ: %', v_ph using errcode = '22023'; end loop;
  end if;
  foreach v_ph in array v_phones loop if v_ph !~ '^\+?[0-9]{6,15}$' then raise exception 'Số điện thoại không hợp lệ: %', v_ph using errcode = '22023'; end if; end loop;
  if p ? 'preferred_channel' and nullif(p ->> 'preferred_channel', '') is not null and (p ->> 'preferred_channel') not in ('phone', 'email', 'zalo', 'meeting', 'other') then raise exception 'Kênh liên hệ không hợp lệ' using errcode = '22023'; end if;
  if p ? 'management_level' and nullif(p ->> 'management_level', '') is not null and (p ->> 'management_level') not in ('executive', 'director', 'manager', 'lead', 'staff', 'other') then raise exception 'Cấp quản lý không hợp lệ' using errcode = '22023'; end if;
  if p ? 'influence' and (p ->> 'influence') not in ('unknown', 'low', 'medium', 'high') then raise exception 'Mức độ ảnh hưởng không hợp lệ' using errcode = '22023'; end if;
  if p ? 'priority' and (p ->> 'priority') not in ('low', 'normal', 'high') then raise exception 'Mức độ ưu tiên không hợp lệ' using errcode = '22023'; end if;
  v_consent := case when p ? 'consent_status' then p ->> 'consent_status' else coalesce(v_old.consent_status, 'unknown') end;
  if v_consent not in ('unknown', 'opted_in', 'opted_out') then raise exception 'Trạng thái đồng ý không hợp lệ' using errcode = '22023'; end if;
  v_acc := case when p ? 'account_id' then nullif(p ->> 'account_id', '')::uuid else v_old.account_id end;
  if v_acc is not null and not exists (select 1 from public.accounts where id = v_acc and org_id = v_org and deleted_at is null) then raise exception 'Công ty không hợp lệ' using errcode = '22023'; end if;
  if v_acc is not null and not app.can_see_account(v_acc) then raise exception 'Bạn không có quyền gắn liên hệ vào công ty này' using errcode = '42501'; end if;
  v_owner := case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid when p_id is null then auth.uid() else v_old.owner_id end;
  if v_owner is distinct from (case when p_id is null then auth.uid() else v_old.owner_id end) and not app.has_permission('crm.assign') then raise exception 'Bạn không có quyền đổi nhân viên phụ trách' using errcode = '42501'; end if;
  if v_owner is not null and not exists (select 1 from public.profiles where id = v_owner and org_id = v_org and is_active) then raise exception 'Nhân viên phụ trách không hợp lệ' using errcode = '22023'; end if;
  v_title := case when p ? 'job_title' then nullif(trim(p ->> 'job_title'), '') else v_old.job_title end;
  v_dept := case when p ? 'department' then nullif(trim(p ->> 'department'), '') else v_old.department end;
  v_dob := case when p ? 'date_of_birth' then nullif(p ->> 'date_of_birth', '')::date else v_old.date_of_birth end;
  v_prim := coalesce(case when p ? 'is_primary' then (p ->> 'is_primary')::boolean end, case when p_id is null then false when v_acc is distinct from v_old.account_id then false else v_old.is_primary end);
  if v_prim and v_acc is not null then update public.contacts set is_primary = false where account_id = v_acc and is_primary and id is distinct from p_id and deleted_at is null; end if;
  if p ? 'date_of_birth' and not v_pii and (v_dob is distinct from v_old.date_of_birth) then raise exception 'Bạn không có quyền sửa thông tin cá nhân (ngày sinh)' using errcode = '42501'; end if;
  if v_dob is not null and (v_dob > app.today() or v_dob < date '1900-01-01') then raise exception 'Ngày sinh không hợp lệ' using errcode = '22023'; end if;

  if p_id is null then
    v_status := coalesce(nullif(p ->> 'status', '')::public.contact_status, 'new');
    if v_status not in ('new', 'verified', 'approaching') then raise exception 'Liên hệ mới chỉ bắt đầu ở trạng thái Mới tạo, Đã xác minh hoặc Đang tiếp cận' using errcode = '22023'; end if;
    insert into public.contacts (org_id, salutation, first_name, last_name, nickname, account_id, job_title, department, management_level, phones, emails, preferred_channel, work_address, province, source_id,
        influence, influence_verified, influence_source, status, priority, next_care_date, consent_status, consent_at, consent_source, do_not_contact, do_not_call, date_of_birth, is_primary, is_decision_maker, note, owner_id)
    values (v_org, nullif(trim(p ->> 'salutation'), ''), v_fn, v_ln, nullif(trim(p ->> 'nickname'), ''), v_acc, v_title, v_dept, nullif(p ->> 'management_level', ''), v_phones, v_emails, nullif(p ->> 'preferred_channel', ''),
      nullif(trim(p ->> 'work_address'), ''), nullif(trim(p ->> 'province'), ''), nullif(p ->> 'source_id', '')::uuid, coalesce(p ->> 'influence', 'unknown'), coalesce((p ->> 'influence_verified')::boolean, false),
      nullif(trim(p ->> 'influence_source'), ''), v_status, coalesce(p ->> 'priority', 'normal'), nullif(p ->> 'next_care_date', '')::date, v_consent, case when v_consent <> 'unknown' then now() end,
      nullif(trim(p ->> 'consent_source'), ''), coalesce((p ->> 'do_not_contact')::boolean, false), coalesce((p ->> 'do_not_call')::boolean, false), case when v_pii then v_dob end,
      v_prim and v_acc is not null, coalesce((p ->> 'is_decision_maker')::boolean, false), nullif(trim(p ->> 'note'), ''), v_owner)
    returning id into v_id;
    if v_acc is not null then perform app.contact_apply_company(v_id, v_org, v_acc, v_title, v_dept); end if;
    return v_id;
  end if;

  update public.contacts set
    last_name = v_ln, first_name = v_fn, phones = v_phones, emails = v_emails, account_id = v_acc, owner_id = v_owner, job_title = v_title, department = v_dept, consent_status = v_consent,
    salutation = case when p ? 'salutation' then nullif(trim(p ->> 'salutation'), '') else salutation end,
    nickname = case when p ? 'nickname' then nullif(trim(p ->> 'nickname'), '') else nickname end,
    management_level = case when p ? 'management_level' then nullif(p ->> 'management_level', '') else management_level end,
    preferred_channel = case when p ? 'preferred_channel' then nullif(p ->> 'preferred_channel', '') else preferred_channel end,
    work_address = case when p ? 'work_address' then nullif(trim(p ->> 'work_address'), '') else work_address end,
    province = case when p ? 'province' then nullif(trim(p ->> 'province'), '') else province end,
    source_id = case when p ? 'source_id' then nullif(p ->> 'source_id', '')::uuid else source_id end,
    influence = case when p ? 'influence' then p ->> 'influence' else influence end,
    influence_verified = case when p ? 'influence_verified' then (p ->> 'influence_verified')::boolean else influence_verified end,
    influence_source = case when p ? 'influence_source' then nullif(trim(p ->> 'influence_source'), '') else influence_source end,
    priority = case when p ? 'priority' then p ->> 'priority' else priority end,
    next_care_date = case when p ? 'next_care_date' then nullif(p ->> 'next_care_date', '')::date else next_care_date end,
    consent_at = case when v_consent is distinct from v_old.consent_status then now() else consent_at end,
    consent_source = case when p ? 'consent_source' then nullif(trim(p ->> 'consent_source'), '') else consent_source end,
    do_not_contact = case when p ? 'do_not_contact' then (p ->> 'do_not_contact')::boolean else do_not_contact end,
    do_not_call = case when p ? 'do_not_call' then (p ->> 'do_not_call')::boolean else do_not_call end,
    date_of_birth = case when v_pii then v_dob else date_of_birth end,
    is_primary = v_prim and v_acc is not null,
    is_decision_maker = case when p ? 'is_decision_maker' then (p ->> 'is_decision_maker')::boolean else is_decision_maker end,
    note = case when p ? 'note' then nullif(trim(p ->> 'note'), '') else note end
  where id = p_id;
  if v_acc is distinct from v_old.account_id then perform app.contact_apply_company(p_id, v_org, v_acc, v_title, v_dept);
  elsif v_acc is not null and (v_title is distinct from v_old.job_title or v_dept is distinct from v_old.department) then
    update public.contact_affiliations set job_title = v_title, department = v_dept where contact_id = p_id and is_current and account_id = v_acc;
  end if;
  if v_owner is distinct from v_old.owner_id and v_owner is not null and v_owner is distinct from auth.uid() then
    perform app.auto_notify(v_org, 'owner_changed', 'contact', p_id, 'owner:' || p_id || ':' || v_owner || ':' || extract(epoch from now())::bigint,
      format('Bạn được giao phụ trách liên hệ %s', app.contact_name(v_fn, v_ln)), '/lien-he/' || p_id, v_owner);
  end if;
  return p_id;
end $$;

create or replace function app.contact_status_block(p_c public.contacts, p_to public.contact_status, p_note text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_c.status = p_to then return 'Đã ở trạng thái này'; end if;
  if p_to = 'archived' then return 'Dùng chức năng Lưu trữ để lưu trữ liên hệ'; end if;
  if p_to in ('moved', 'invalid', 'lost_contact', 'paused') and nullif(trim(coalesce(p_note, '')), '') is null then return 'Nhập lý do / ghi chú khi chuyển sang trạng thái này'; end if;
  return null;
end $$;
create or replace function app.contact_apply_status(p_id uuid, p_to public.contact_status, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.contacts; v_why text; v_org uuid := app.current_org_id();
begin
  select * into c from public.contacts where id = p_id and org_id = v_org and deleted_at is null for update;
  if not found or not app.can_see_contact(p_id) then return 'Không tìm thấy liên hệ'; end if;
  v_why := app.contact_status_block(c, p_to, p_note);
  if v_why is not null then return v_why; end if;
  update public.contacts set status = p_to where id = p_id;
  update public.contact_status_history set note = nullif(trim(coalesce(p_note, '')), '') where id = (select max(id) from public.contact_status_history where contact_id = p_id and to_status = p_to);
  if p_to = 'moved' and app.rule_on(v_org, 'job_change_verify') and app.auto_claim(v_org, 'job_change_verify', 'contact', p_id, 'jc:' || p_id, 'Xác minh liên hệ chuyển công tác') then
    with t as (insert into public.tasks (org_id, title, task_type, priority, content, related_type, related_id) values (v_org, 'Xác minh thông tin công tác mới của ' || app.contact_name(c.first_name, c.last_name), 'call', 'normal',
      'Liên hệ đã được đánh dấu chuyển công tác — xác minh công ty / chức danh mới.', 'contact', p_id) returning id)
    insert into public.task_assignees (org_id, task_id, user_id) select v_org, t.id, coalesce(c.owner_id, auth.uid()) from t where coalesce(c.owner_id, auth.uid()) is not null;
  end if;
  return null;
end $$;
create or replace function public.set_contact_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_why text;
begin
  perform app.require_crm_write();
  v_why := app.contact_apply_status(p_id, p_status::public.contact_status, p_note);
  if v_why is not null then raise exception '%', v_why using errcode = '22023'; end if;
end $$;
create or replace function public.set_contacts_status(p_ids uuid[], p_status text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_why text; v_ok int := 0; v_skip jsonb := '[]'::jsonb;
begin
  perform app.require_crm_write();
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'Chọn từ 1 đến 500 liên hệ' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    v_why := app.contact_apply_status(v_id, p_status::public.contact_status, p_note);
    if v_why is null then v_ok := v_ok + 1; else v_skip := v_skip || jsonb_build_object('id', v_id, 'code', (select code from public.contacts where id = v_id), 'reason', v_why); end if;
  end loop;
  return jsonb_build_object('updated', v_ok, 'skipped', v_skip);
end $$;

create or replace function public.assign_contacts(p_ids uuid[], p_owner uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_n int := 0; v_id uuid;
begin
  if not app.has_permission('crm.assign') then raise exception 'Bạn không có quyền giao người phụ trách' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'Chọn từ 1 đến 500 liên hệ' using errcode = '22023'; end if;
  if p_owner is null or not exists (select 1 from public.profiles where id = p_owner and org_id = v_org and is_active) then raise exception 'Chọn nhân viên phụ trách hợp lệ' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    if app.can_see_contact(v_id) then update public.contacts set owner_id = p_owner where id = v_id and org_id = v_org and deleted_at is null and owner_id is distinct from p_owner; if found then v_n := v_n + 1; end if; end if;
  end loop;
  if v_n > 0 and p_owner is distinct from auth.uid() then
    perform app.auto_notify(v_org, 'owner_changed', 'contact', null, 'owner-bulk:' || p_owner || ':' || extract(epoch from clock_timestamp())::bigint, format('Bạn được giao phụ trách %s liên hệ', v_n), '/lien-he?nguoi=toi', p_owner);
  end if;
  return jsonb_build_object('updated', v_n, 'skipped', cardinality(p_ids) - v_n);
end $$;

create or replace function public.archive_contacts(p_ids uuid[], p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid; v_n int := 0; v_skip jsonb := '[]'::jsonb;
begin
  if not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền lưu trữ liên hệ' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'Chọn từ 1 đến 500 liên hệ' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    if not exists (select 1 from public.contacts where id = v_id and org_id = v_org and deleted_at is null) or not app.can_see_contact(v_id) then
      v_skip := v_skip || jsonb_build_object('id', v_id, 'code', null, 'reason', 'Không tìm thấy hoặc đã lưu trữ');
    else
      update public.contacts set status = 'archived', deleted_at = now(), is_primary = false where id = v_id; v_n := v_n + 1;
      update public.contact_status_history set note = nullif(trim(coalesce(p_reason, '')), '') where id = (select max(id) from public.contact_status_history where contact_id = v_id and to_status = 'archived');
    end if;
  end loop;
  return jsonb_build_object('archived', v_n, 'skipped', v_skip);
end $$;
create or replace function public.restore_contacts(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_n int := 0; v_id uuid; v_prev public.contact_status;
begin
  if not app.has_permission('crm.archive') then raise exception 'Bạn không có quyền khôi phục liên hệ' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'Chọn từ 1 đến 500 liên hệ' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    if exists (select 1 from public.contacts where id = v_id and org_id = v_org and deleted_at is not null and merged_into_id is null) then
      select from_status into v_prev from public.contact_status_history where contact_id = v_id and to_status = 'archived' order by id desc limit 1;
      update public.contacts set deleted_at = null, status = coalesce(v_prev, 'new') where id = v_id; v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('restored', v_n);
end $$;

-- ---------------------------------------------------------------------
-- Nhãn
-- ---------------------------------------------------------------------
create or replace function public.save_contact_label(p_id uuid, p_name text, p_color text default '#0f6b3f') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid := p_id;
begin
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên nhãn' using errcode = '22023'; end if;
  if p_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Màu nhãn không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then insert into public.contact_labels (org_id, name, color) values (v_org, trim(p_name), p_color) on conflict (org_id, name) do update set color = excluded.color returning id into v_id;
  else update public.contact_labels set name = trim(p_name), color = p_color where id = p_id and org_id = v_org; if not found then raise exception 'Không tìm thấy nhãn' using errcode = 'P0002'; end if; end if;
  return v_id;
end $$;
create or replace function public.delete_contact_label(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write();
begin delete from public.contact_labels where id = p_id and org_id = v_org; end $$;
create or replace function public.label_contacts(p_ids uuid[], p_label uuid, p_add boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid; v_n int := 0;
begin
  if not exists (select 1 from public.contact_labels where id = p_label and org_id = v_org) then raise exception 'Không tìm thấy nhãn' using errcode = 'P0002'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'Chọn từ 1 đến 500 liên hệ' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    if app.can_see_contact(v_id) then
      if p_add then insert into public.contact_label_links (org_id, contact_id, label_id) values (v_org, v_id, p_label) on conflict do nothing;
      else delete from public.contact_label_links where contact_id = v_id and label_id = p_label; end if;
      v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('updated', v_n);
end $$;

-- ---------------------------------------------------------------------
-- Công ty (lịch sử), quan hệ, Buying Committee, tài liệu liên quan, dự án
-- ---------------------------------------------------------------------
create or replace function public.save_affiliation(p_contact uuid, p_account uuid, p_title text, p_dept text, p_started date, p_ended date, p_manager uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid;
begin
  if not app.can_see_contact(p_contact) or not app.can_see_account(p_account) then raise exception 'Không tìm thấy liên hệ hoặc công ty' using errcode = 'P0002'; end if;
  if p_ended is null then raise exception 'Vai trò đang giữ được đổi bằng cách sửa công ty / chức danh của liên hệ; ở đây chỉ thêm vai trò đã kết thúc' using errcode = '22023'; end if;
  if p_started is not null and p_ended < p_started then raise exception 'Ngày kết thúc phải sau ngày bắt đầu' using errcode = '22023'; end if;
  if p_manager is not null and not app.can_see_contact(p_manager) then raise exception 'Người quản lý không hợp lệ' using errcode = '22023'; end if;
  insert into public.contact_affiliations (org_id, contact_id, account_id, job_title, department, manager_contact_id, started_on, ended_on, is_current)
  values (v_org, p_contact, p_account, nullif(trim(p_title), ''), nullif(trim(p_dept), ''), p_manager, p_started, p_ended, false) returning id into v_id;
  perform app.write_audit(v_org, 'contact.affiliation_add', 'contact', p_contact, jsonb_build_object('account_id', p_account, 'ended_on', p_ended));
  return v_id;
end $$;
create or replace function public.delete_affiliation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); a public.contact_affiliations;
begin
  select * into a from public.contact_affiliations where id = p_id and org_id = v_org;
  if not found or not app.can_see_contact(a.contact_id) then raise exception 'Không tìm thấy' using errcode = 'P0002'; end if;
  if a.is_current then raise exception 'Không xóa vai trò hiện tại; đổi công ty của liên hệ để kết thúc vai trò' using errcode = '22023'; end if;
  delete from public.contact_affiliations where id = p_id;
end $$;

create or replace function public.save_relationship(p_from uuid, p_to uuid, p_kind text, p_verified boolean default false, p_source text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid;
begin
  if p_from = p_to then raise exception 'Không thể tạo quan hệ với chính mình' using errcode = '22023'; end if;
  if not app.can_see_contact(p_from) or not app.can_see_contact(p_to) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  if p_kind not in ('reports_to', 'referred_by', 'influences', 'works_with', 'assistant_of') then raise exception 'Loại quan hệ không hợp lệ' using errcode = '22023'; end if;
  if coalesce(p_verified, false) and nullif(trim(coalesce(p_source, '')), '') is null then raise exception 'Cần ghi nguồn xác minh khi đánh dấu đã xác minh' using errcode = '22023'; end if;
  insert into public.contact_relationships (org_id, from_contact_id, to_contact_id, kind, verified, source, note) values (v_org, p_from, p_to, p_kind, coalesce(p_verified, false), nullif(trim(p_source), ''), nullif(trim(p_note), ''))
  on conflict (from_contact_id, to_contact_id, kind) do update set verified = excluded.verified, source = excluded.source, note = excluded.note returning id into v_id;
  perform app.write_audit(v_org, 'contact.relationship', 'contact', p_from, jsonb_build_object('to', p_to, 'kind', p_kind, 'verified', coalesce(p_verified, false)));
  return v_id;
end $$;
create or replace function public.delete_relationship(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); r public.contact_relationships;
begin
  select * into r from public.contact_relationships where id = p_id and org_id = v_org;
  if not found or not app.can_see_contact(r.from_contact_id) then raise exception 'Không tìm thấy quan hệ' using errcode = 'P0002'; end if;
  delete from public.contact_relationships where id = p_id;
  perform app.write_audit(v_org, 'contact.relationship_remove', 'contact', r.from_contact_id, jsonb_build_object('to', r.to_contact_id, 'kind', r.kind));
end $$;

create or replace function public.set_opportunity_contact(p_opp uuid, p_contact uuid, p_role text, p_influence text default 'unknown', p_verified boolean default false, p_source text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid; v_old public.opportunity_contacts;
begin
  if not exists (select 1 from public.opportunities o where o.id = p_opp and o.org_id = v_org and o.deleted_at is null and app.can_see_account(o.account_id)) then raise exception 'Không tìm thấy cơ hội' using errcode = 'P0002'; end if;
  if not app.can_see_contact(p_contact) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  if p_role not in ('decision_maker', 'economic_buyer', 'champion', 'influencer', 'technical_buyer', 'end_user', 'procurement', 'legal', 'gatekeeper', 'unknown') then raise exception 'Vai trò không hợp lệ' using errcode = '22023'; end if;
  if coalesce(p_influence, 'unknown') not in ('unknown', 'low', 'medium', 'high') then raise exception 'Mức độ ảnh hưởng không hợp lệ' using errcode = '22023'; end if;
  if coalesce(p_verified, false) and nullif(trim(coalesce(p_source, '')), '') is null then raise exception 'Cần ghi nguồn xác minh khi đánh dấu đã xác minh' using errcode = '22023'; end if;
  select * into v_old from public.opportunity_contacts where opportunity_id = p_opp and contact_id = p_contact and role = p_role;
  if found then
    update public.opportunity_contacts set influence = coalesce(p_influence, 'unknown'), verified = coalesce(p_verified, false), verification_source = nullif(trim(p_source), ''), note = nullif(trim(p_note), ''), updated_at = now() where id = v_old.id returning id into v_id;
    insert into public.opportunity_contact_history (org_id, opportunity_id, contact_id, role, action, details) values (v_org, p_opp, p_contact, p_role, 'updated',
      jsonb_build_object('influence', jsonb_build_object('from', v_old.influence, 'to', p_influence), 'verified', jsonb_build_object('from', v_old.verified, 'to', coalesce(p_verified, false)), 'source', nullif(trim(p_source), '')));
  else
    insert into public.opportunity_contacts (org_id, opportunity_id, contact_id, role, influence, verified, verification_source, note)
    values (v_org, p_opp, p_contact, p_role, coalesce(p_influence, 'unknown'), coalesce(p_verified, false), nullif(trim(p_source), ''), nullif(trim(p_note), '')) returning id into v_id;
    insert into public.opportunity_contact_history (org_id, opportunity_id, contact_id, role, action, details) values (v_org, p_opp, p_contact, p_role, 'added', jsonb_build_object('influence', p_influence, 'verified', coalesce(p_verified, false), 'source', nullif(trim(p_source), '')));
  end if;
  return v_id;
end $$;
create or replace function public.remove_opportunity_contact(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); m public.opportunity_contacts;
begin
  select * into m from public.opportunity_contacts where id = p_id and org_id = v_org;
  if not found or not app.can_see_contact(m.contact_id) then raise exception 'Không tìm thấy vai trò' using errcode = 'P0002'; end if;
  delete from public.opportunity_contacts where id = p_id;
  insert into public.opportunity_contact_history (org_id, opportunity_id, contact_id, role, action, details) values (v_org, m.opportunity_id, m.contact_id, m.role, 'removed', '{}'::jsonb);
end $$;

create or replace function public.add_document_contact(p_type text, p_doc uuid, p_contact uuid, p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid;
begin
  if p_type not in ('quote', 'contract', 'order') then raise exception 'Loại chứng từ không hợp lệ' using errcode = '22023'; end if;
  if p_role not in ('quote_recipient', 'confirmer', 'signer', 'approver', 'handover_receiver', 'payment_owner') then raise exception 'Vai trò không hợp lệ' using errcode = '22023'; end if;
  if not app.can_see_doc(p_type, p_doc) or not app.can_see_contact(p_contact) then raise exception 'Không tìm thấy chứng từ hoặc liên hệ' using errcode = 'P0002'; end if;
  insert into public.document_contacts (org_id, doc_type, doc_id, contact_id, role) values (v_org, p_type, p_doc, p_contact, p_role) on conflict (doc_type, doc_id, contact_id, role) do update set role = excluded.role returning id into v_id;
  perform app.write_audit(v_org, 'contact.document_role', 'contact', p_contact, jsonb_build_object('doc_type', p_type, 'doc_id', p_doc, 'role', p_role));
  return v_id;
end $$;
create or replace function public.remove_document_contact(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); d public.document_contacts;
begin
  select * into d from public.document_contacts where id = p_id and org_id = v_org;
  if not found or not app.can_see_contact(d.contact_id) then raise exception 'Không tìm thấy' using errcode = 'P0002'; end if;
  delete from public.document_contacts where id = p_id;
end $$;
create or replace function public.add_project_contact(p_project uuid, p_contact uuid, p_role text default 'participant', p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid;
begin
  if not exists (select 1 from public.projects where id = p_project and org_id = v_org and deleted_at is null) or not app.can_view_project(p_project) then raise exception 'Không tìm thấy dự án' using errcode = 'P0002'; end if;
  if not app.can_see_contact(p_contact) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  if nullif(trim(coalesce(p_role, '')), '') is null then raise exception 'Nhập vai trò trong dự án' using errcode = '22023'; end if;
  insert into public.project_contacts (org_id, project_id, contact_id, role, note) values (v_org, p_project, p_contact, trim(p_role), nullif(trim(p_note), ''))
  on conflict (project_id, contact_id) do update set role = excluded.role, note = excluded.note returning id into v_id;
  return v_id;
end $$;
create or replace function public.remove_project_contact(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); d public.project_contacts;
begin
  select * into d from public.project_contacts where id = p_id and org_id = v_org;
  if not found or not app.can_see_contact(d.contact_id) then raise exception 'Không tìm thấy' using errcode = 'P0002'; end if;
  delete from public.project_contacts where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Tương tác + hỗ trợ khách hàng
-- ---------------------------------------------------------------------
create or replace function public.log_contact_activity(p_contact uuid, p_kind text, p_summary text, p_occurred_at timestamptz default null, p_direction text default null,
  p_result text default null, p_follow_up date default null, p_opp uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid; c public.contacts;
begin
  select * into c from public.contacts where id = p_contact and org_id = v_org and deleted_at is null;
  if not found or not app.can_see_contact(p_contact) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  if p_kind not in ('call', 'email', 'meeting', 'care', 'complaint', 'other', 'message', 'appointment', 'feedback') then raise exception 'Loại tương tác không hợp lệ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_summary, '')), '') is null then raise exception 'Nhập nội dung tương tác' using errcode = '22023'; end if;
  if p_direction is not null and p_direction not in ('inbound', 'outbound') then raise exception 'Chiều tương tác không hợp lệ' using errcode = '22023'; end if;
  if p_result is not null and p_result not in ('responded', 'no_answer', 'positive', 'neutral', 'negative', 'follow_up') then raise exception 'Kết quả không hợp lệ' using errcode = '22023'; end if;
  if p_occurred_at is not null and p_occurred_at > now() + interval '1 day' then raise exception 'Thời điểm tương tác không được ở tương lai' using errcode = '22023'; end if;
  if p_opp is not null and not exists (select 1 from public.opportunities where id = p_opp and org_id = v_org and deleted_at is null) then raise exception 'Cơ hội không hợp lệ' using errcode = '22023'; end if;
  insert into public.account_activities (org_id, account_id, contact_id, opportunity_id, kind, summary, occurred_at, direction, result, follow_up_date)
  values (v_org, c.account_id, p_contact, p_opp, p_kind, trim(p_summary), coalesce(p_occurred_at, now()), p_direction, p_result, p_follow_up) returning id into v_id;
  if p_follow_up is not null then update public.contacts set next_care_date = p_follow_up where id = p_contact; end if;
  if c.status in ('new', 'verified', 'approaching') then update public.contacts set status = 'interacting' where id = p_contact; end if;
  return v_id;
end $$;

create or replace function public.save_ticket(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid := p_id; t public.support_tickets; v_acc uuid; v_con uuid; v_prio text; v_status text; v_sla int; v_cls text; v_owner uuid;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dữ liệu không hợp lệ' using errcode = '22023'; end if;
  if p_id is not null then
    select * into t from public.support_tickets where id = p_id and org_id = v_org and deleted_at is null for update;
    if not found or not ((t.contact_id is not null and app.can_see_contact(t.contact_id)) or (t.account_id is not null and app.can_see_account(t.account_id))) then raise exception 'Không tìm thấy yêu cầu' using errcode = 'P0002'; end if;
  end if;
  v_con := case when p ? 'contact_id' then nullif(p ->> 'contact_id', '')::uuid else t.contact_id end;
  v_acc := case when p ? 'account_id' then nullif(p ->> 'account_id', '')::uuid else t.account_id end;
  if v_con is not null then
    if not app.can_see_contact(v_con) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
    if v_acc is null then select account_id into v_acc from public.contacts where id = v_con; end if;
  end if;
  if v_acc is not null and not app.can_see_account(v_acc) then raise exception 'Không tìm thấy khách hàng' using errcode = 'P0002'; end if;
  if v_con is null and v_acc is null then raise exception 'Chọn khách hàng hoặc liên hệ' using errcode = '22023'; end if;
  v_prio := case when p ? 'priority' then p ->> 'priority' else coalesce(t.priority, 'normal') end;
  v_status := case when p ? 'status' then p ->> 'status' else coalesce(t.status, 'open') end;
  if v_prio not in ('low', 'normal', 'high', 'urgent') then raise exception 'Mức ưu tiên không hợp lệ' using errcode = '22023'; end if;
  if v_status not in ('open', 'in_progress', 'waiting', 'resolved', 'closed') then raise exception 'Trạng thái không hợp lệ' using errcode = '22023'; end if;
  if p ? 'kind' and (p ->> 'kind') not in ('support', 'complaint', 'feedback') then raise exception 'Loại yêu cầu không hợp lệ' using errcode = '22023'; end if;
  if nullif(trim(coalesce(case when p ? 'subject' then p ->> 'subject' else t.subject end, '')), '') is null then raise exception 'Nhập tiêu đề yêu cầu' using errcode = '22023'; end if;
  if p ? 'satisfaction' and nullif(p ->> 'satisfaction', '') is not null then
    if (p ->> 'satisfaction')::int not between 1 and 5 then raise exception 'Mức hài lòng từ 1 đến 5' using errcode = '22023'; end if;
    if v_status not in ('resolved', 'closed') then raise exception 'Chỉ đánh giá mức hài lòng khi yêu cầu đã xử lý xong' using errcode = '22023'; end if;
  end if;
  if v_status in ('resolved', 'closed') and nullif(trim(coalesce(case when p ? 'resolution' then p ->> 'resolution' else t.resolution end, '')), '') is null then raise exception 'Nhập kết quả xử lý' using errcode = '22023'; end if;
  v_sla := case v_prio when 'urgent' then 4 when 'high' then 8 when 'normal' then 24 else 72 end;
  if p ? 'assignee_id' and nullif(p ->> 'assignee_id', '') is not null and not exists (select 1 from public.profiles where id = (p ->> 'assignee_id')::uuid and org_id = v_org and is_active) then raise exception 'Người xử lý không hợp lệ' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.support_tickets (org_id, account_id, contact_id, kind, subject, description, priority, status, assignee_id, due_at, next_care_date)
    values (v_org, v_acc, v_con, coalesce(p ->> 'kind', 'support'), trim(p ->> 'subject'), nullif(trim(p ->> 'description'), ''), v_prio, v_status, coalesce(nullif(p ->> 'assignee_id', '')::uuid, auth.uid()), now() + make_interval(hours => v_sla), nullif(p ->> 'next_care_date', '')::date)
    returning id into v_id;
    if coalesce(p ->> 'kind', 'support') = 'complaint' and v_con is not null then
      select relationship_class, owner_id into v_cls, v_owner from app.contact_rows(false, array[v_con]);
      if v_cls = 'strategic' then perform app.auto_notify(v_org, 'complaint_strategic', 'ticket', v_id, 'cs:' || v_id, 'Liên hệ chiến lược phát sinh khiếu nại: ' || left(trim(p ->> 'subject'), 80), '/lien-he/' || v_con || '?tab=ho-tro', v_owner); end if;
    end if;
    return v_id;
  end if;
  update public.support_tickets set
    subject = case when p ? 'subject' then trim(p ->> 'subject') else subject end, description = case when p ? 'description' then nullif(trim(p ->> 'description'), '') else description end,
    kind = case when p ? 'kind' then p ->> 'kind' else kind end, priority = v_prio, status = v_status,
    assignee_id = case when p ? 'assignee_id' then nullif(p ->> 'assignee_id', '')::uuid else assignee_id end,
    due_at = case when v_prio is distinct from t.priority then t.created_at + make_interval(hours => v_sla) else due_at end,
    first_response_at = case when first_response_at is null and v_status <> 'open' then now() else first_response_at end,
    resolved_at = case when v_status in ('resolved', 'closed') then coalesce(resolved_at, now()) else null end,
    resolution = case when p ? 'resolution' then nullif(trim(p ->> 'resolution'), '') else resolution end,
    satisfaction = case when p ? 'satisfaction' then nullif(p ->> 'satisfaction', '')::smallint else satisfaction end,
    next_care_date = case when p ? 'next_care_date' then nullif(p ->> 'next_care_date', '')::date else next_care_date end
  where id = p_id;
  return p_id;
end $$;

-- ---------------------------------------------------------------------
-- Tệp (ảnh đại diện, danh thiếp, tài liệu): kiểm tra ở CSDL; nội dung không có đường dẫn công khai
-- ---------------------------------------------------------------------
create or replace function public.add_crm_file(p_type text, p_entity uuid, p_kind text, p_name text, p_mime text, p_content_base64 text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_bin bytea; v_id uuid; v_name text := left(regexp_replace(trim(coalesce(p_name, '')), E'[/\\\\\r\n]', '_', 'g'), 160); v_prev public.crm_files; v_ver int := 1;
begin
  if p_type not in ('contact', 'account') then raise exception 'Loại đối tượng không hợp lệ' using errcode = '22023'; end if;
  if p_kind not in ('avatar', 'business_card', 'profile', 'meeting_minutes', 'exchange', 'approval', 'other') then raise exception 'Loại tệp không hợp lệ' using errcode = '22023'; end if;
  if p_type = 'contact' and not app.can_see_contact(p_entity) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  if p_type = 'account' and not app.can_see_account(p_entity) then raise exception 'Không tìm thấy khách hàng' using errcode = 'P0002'; end if;
  if p_kind <> 'avatar' and not app.has_permission('crm.files') then raise exception 'Bạn không có quyền tải tài liệu lên' using errcode = '42501'; end if;
  if p_kind in ('avatar', 'business_card') and p_type <> 'contact' then raise exception 'Chỉ liên hệ có ảnh đại diện / danh thiếp' using errcode = '22023'; end if;
  if v_name = '' then raise exception 'Thiếu tên tệp' using errcode = '22023'; end if;
  begin v_bin := decode(coalesce(p_content_base64, ''), 'base64'); exception when others then raise exception 'Nội dung tệp không hợp lệ' using errcode = '22023'; end;
  if length(v_bin) = 0 then raise exception 'Tệp rỗng' using errcode = '22023'; end if;
  if length(v_bin) > 10485760 then raise exception 'Tệp tối đa 10 MB' using errcode = '22023'; end if;
  if p_kind in ('avatar', 'business_card') and length(v_bin) > 2097152 then raise exception 'Ảnh tối đa 2 MB' using errcode = '22023'; end if;
  select * into v_prev from public.crm_files where entity_type = p_type and entity_id = p_entity and kind = p_kind and name = v_name and deleted_at is null order by version desc limit 1;
  if found then v_ver := v_prev.version + 1; end if;
  insert into public.crm_files (org_id, entity_type, entity_id, kind, name, mime, size_bytes, version, replaces_file_id) values (v_org, p_type, p_entity, p_kind, v_name, coalesce(nullif(p_mime, ''), 'application/octet-stream'), length(v_bin), v_ver, v_prev.id) returning id into v_id;
  insert into public.crm_file_blobs (file_id, content) values (v_id, v_bin);
  if p_kind = 'avatar' then update public.contacts set avatar_file_id = v_id where id = p_entity; end if;
  if p_kind = 'business_card' then update public.contacts set card_file_id = v_id where id = p_entity; end if;
  perform app.write_audit(v_org, p_type || '.file_add', p_type, p_entity, jsonb_build_object('name', v_name, 'kind', p_kind, 'version', v_ver, 'size', length(v_bin)));
  return v_id;
end $$;
create or replace function public.delete_crm_file(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); f public.crm_files;
begin
  select * into f from public.crm_files where id = p_id and org_id = v_org and deleted_at is null;
  if not found then raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  if (f.entity_type = 'contact' and not app.can_see_contact(f.entity_id)) or (f.entity_type = 'account' and not app.can_see_account(f.entity_id)) then raise exception 'Không tìm thấy tệp' using errcode = 'P0002'; end if;
  if f.kind <> 'avatar' and not app.has_permission('crm.files') then raise exception 'Bạn không có quyền xóa tài liệu' using errcode = '42501'; end if;
  update public.crm_files set deleted_at = now() where id = p_id;
  if f.entity_type = 'contact' then update public.contacts set avatar_file_id = null where avatar_file_id = p_id; update public.contacts set card_file_id = null where card_file_id = p_id; end if;
  perform app.write_audit(v_org, f.entity_type || '.file_delete', f.entity_type, f.entity_id, jsonb_build_object('name', f.name, 'kind', f.kind, 'version', f.version));
end $$;
-- Đọc tệp: SECURITY INVOKER → RLS quyết định (người ngoài phạm vi nhận null như tệp không tồn tại)
create or replace function public.get_crm_file(p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('name', f.name, 'mime', f.mime, 'size', f.size_bytes, 'kind', f.kind, 'content', encode(b.content, 'base64'))
  from public.crm_files f join public.crm_file_blobs b on b.file_id = f.id where f.id = p_id and f.deleted_at is null
$$;
create or replace function public.log_crm_file_download(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.crm_files;
begin
  select * into f from public.crm_files where id = p_id and deleted_at is null;
  if not found or f.kind = 'avatar' then return; end if;
  if (f.entity_type = 'contact' and not app.can_see_contact(f.entity_id)) or (f.entity_type = 'account' and not app.can_see_account(f.entity_id)) or not app.has_permission('crm.files') then return; end if;
  perform app.write_audit(f.org_id, f.entity_type || '.file_download', f.entity_type, f.entity_id, jsonb_build_object('name', f.name, 'version', f.version));
end $$;

-- ---------------------------------------------------------------------
-- Trùng lặp và gộp (transaction; không bao giờ tự động; có khôi phục)
-- ---------------------------------------------------------------------
create or replace function public.dismiss_contact_dup(p_a uuid, p_b uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write();
begin
  if not app.has_permission('contacts.merge') then raise exception 'Bạn không có quyền xử lý liên hệ trùng' using errcode = '42501'; end if;
  if p_decision not in ('not_duplicate', 'keep_both') then raise exception 'Quyết định không hợp lệ' using errcode = '22023'; end if;
  if p_a = p_b or not app.can_see_contact(p_a) or not app.can_see_contact(p_b) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  insert into public.contact_dup_decisions (org_id, contact_a, contact_b, decision, note) values (v_org, least(p_a, p_b), greatest(p_a, p_b), p_decision, nullif(trim(p_note), ''))
  on conflict (contact_a, contact_b) do update set decision = excluded.decision, note = excluded.note, decided_by = auth.uid(), decided_at = now();
  perform app.write_audit(v_org, 'contact.dup_decision', 'contact', p_a, jsonb_build_object('other', p_b, 'decision', p_decision));
end $$;

create or replace function app.merge_move_plan(p_keep uuid, p_rem uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activities', (select count(*) from public.account_activities where contact_id = p_rem),
    'tasks', (select count(*) from public.tasks where related_type = 'contact' and related_id = p_rem and deleted_at is null),
    'notes', (select count(*) from public.crm_notes where entity_type = 'contact' and entity_id = p_rem and deleted_at is null),
    'opportunities', (select count(*) from public.opportunities where contact_id = p_rem and deleted_at is null),
    'committee', (select count(*) from public.opportunity_contacts m where m.contact_id = p_rem and not exists (select 1 from public.opportunity_contacts k where k.contact_id = p_keep and k.opportunity_id = m.opportunity_id and k.role = m.role)),
    'committee_conflicts', (select count(*) from public.opportunity_contacts m where m.contact_id = p_rem and exists (select 1 from public.opportunity_contacts k where k.contact_id = p_keep and k.opportunity_id = m.opportunity_id and k.role = m.role)),
    'documents', (select count(*) from public.document_contacts m where m.contact_id = p_rem and not exists (select 1 from public.document_contacts k where k.contact_id = p_keep and k.doc_type = m.doc_type and k.doc_id = m.doc_id and k.role = m.role)),
    'projects', (select count(*) from public.project_contacts m where m.contact_id = p_rem and not exists (select 1 from public.project_contacts k where k.contact_id = p_keep and k.project_id = m.project_id)),
    'tickets', (select count(*) from public.support_tickets where contact_id = p_rem and deleted_at is null),
    'files', (select count(*) from public.crm_files where entity_type = 'contact' and entity_id = p_rem and deleted_at is null),
    'labels', (select count(*) from public.contact_label_links m where m.contact_id = p_rem and not exists (select 1 from public.contact_label_links k where k.contact_id = p_keep and k.label_id = m.label_id)),
    'affiliations', (select count(*) from public.contact_affiliations m where m.contact_id = p_rem and not (m.is_current and exists (select 1 from public.contact_affiliations k where k.contact_id = p_keep and k.account_id = m.account_id and k.is_current))),
    'relationships', (select count(*) from public.contact_relationships m where (m.from_contact_id = p_rem and m.to_contact_id <> p_keep) or (m.to_contact_id = p_rem and m.from_contact_id <> p_keep)),
    'leads', (select count(*) from public.leads where converted_contact_id = p_rem))
$$;

create or replace function public.contact_merge_preview(p_keep uuid, p_remove uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.contacts; b public.contacts;
begin
  if not app.has_permission('contacts.merge') then raise exception 'Bạn không có quyền gộp liên hệ' using errcode = '42501'; end if;
  if p_keep = p_remove then raise exception 'Chọn hai hồ sơ khác nhau' using errcode = '22023'; end if;
  select * into a from public.contacts where id = p_keep and org_id = app.current_org_id() and deleted_at is null;
  select * into b from public.contacts where id = p_remove and org_id = app.current_org_id() and deleted_at is null;
  if a.id is null or b.id is null or not app.can_see_contact(p_keep) or not app.can_see_contact(p_remove) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  return jsonb_build_object('move', app.merge_move_plan(p_keep, p_remove), 'keep', to_jsonb(a) - 'org_id' - 'created_by', 'remove', to_jsonb(b) - 'org_id' - 'created_by',
    'phones', app.dedup_arr(a.phones || b.phones), 'emails', app.dedup_arr(a.emails || b.emails));
end $$;

create or replace function public.merge_contacts(p_keep uuid, p_remove uuid, p_picks jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); a public.contacts; b public.contacts; v_id uuid; v_moved jsonb := '{}'::jsonb; v_ids uuid[]; v_diff jsonb := '{}'::jsonb; v_fld text; v_val jsonb; v_new jsonb; v_old jsonb;
  v_pick text; v_pii boolean := app.has_permission('contacts.view_pii'); v_plan jsonb; v_acc uuid; v_phones text[]; v_emails text[];
  v_fields text[] := array['salutation', 'nickname', 'account_id', 'job_title', 'department', 'management_level', 'preferred_channel', 'work_address', 'province', 'source_id', 'owner_id', 'priority', 'next_care_date', 'note', 'date_of_birth'];
begin
  if not app.has_permission('contacts.merge') then raise exception 'Bạn không có quyền gộp liên hệ' using errcode = '42501'; end if;
  if p_keep = p_remove then raise exception 'Chọn hai hồ sơ khác nhau' using errcode = '22023'; end if;
  select * into a from public.contacts where id = p_keep and org_id = v_org and deleted_at is null for update;
  select * into b from public.contacts where id = p_remove and org_id = v_org and deleted_at is null for update;
  if a.id is null or b.id is null or not app.can_see_contact(p_keep) or not app.can_see_contact(p_remove) then raise exception 'Không tìm thấy liên hệ' using errcode = 'P0002'; end if;
  v_plan := app.merge_move_plan(p_keep, p_remove);
  v_old := to_jsonb(a); v_new := '{}'::jsonb;
  foreach v_fld in array v_fields loop
    if v_fld = 'date_of_birth' and not v_pii then continue; end if;
    v_pick := coalesce(p_picks ->> v_fld, 'auto');
    if v_pick not in ('keep', 'remove', 'auto') then raise exception 'Lựa chọn trường "%" không hợp lệ', v_fld using errcode = '22023'; end if;
    v_val := to_jsonb(b) -> v_fld;
    if (v_pick = 'remove' and v_val is not null and v_val <> 'null'::jsonb) or (v_pick = 'auto' and (v_old -> v_fld is null or v_old -> v_fld = 'null'::jsonb or v_old ->> v_fld = '') and v_val is not null and v_val <> 'null'::jsonb) then
      v_new := v_new || jsonb_build_object(v_fld, v_val);
      v_diff := v_diff || jsonb_build_object(v_fld, jsonb_build_object('from', v_old -> v_fld, 'to', v_val));
    end if;
  end loop;
  v_phones := app.dedup_arr(a.phones || b.phones);
  v_emails := app.dedup_arr(a.emails || b.emails);
  v_acc := case when v_new ? 'account_id' then nullif(v_new ->> 'account_id', '')::uuid else a.account_id end;
  if v_acc is not null and not app.can_see_account(v_acc) then raise exception 'Bạn không có quyền với công ty được chọn' using errcode = '42501'; end if;

  insert into public.contact_merges (org_id, kept_id, merged_id, picks, kept_before, merged_before) values (v_org, p_keep, p_remove, '{}'::jsonb, to_jsonb(a), to_jsonb(b)) returning id into v_id;

  -- chuyển tham chiếu (ghi lại id đã chuyển để khôi phục)
  with m as (update public.account_activities set contact_id = p_keep where contact_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('activities', v_ids);
  with m as (update public.tasks set related_id = p_keep where related_type = 'contact' and related_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('tasks', v_ids);
  with m as (update public.crm_notes set entity_id = p_keep where entity_type = 'contact' and entity_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('notes', v_ids);
  with m as (update public.opportunities set contact_id = p_keep where contact_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('opportunities', v_ids);
  with m as (update public.opportunity_contacts t set contact_id = p_keep where t.contact_id = p_remove and not exists (select 1 from public.opportunity_contacts k where k.contact_id = p_keep and k.opportunity_id = t.opportunity_id and k.role = t.role) returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('committee', v_ids);
  with m as (update public.document_contacts t set contact_id = p_keep where t.contact_id = p_remove and not exists (select 1 from public.document_contacts k where k.contact_id = p_keep and k.doc_type = t.doc_type and k.doc_id = t.doc_id and k.role = t.role) returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('documents', v_ids);
  with m as (update public.project_contacts t set contact_id = p_keep where t.contact_id = p_remove and not exists (select 1 from public.project_contacts k where k.contact_id = p_keep and k.project_id = t.project_id) returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('projects', v_ids);
  with m as (update public.support_tickets set contact_id = p_keep where contact_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('tickets', v_ids);
  with m as (update public.crm_files set entity_id = p_keep where entity_type = 'contact' and entity_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('files', v_ids);
  with m as (update public.leads set converted_contact_id = p_keep where converted_contact_id = p_remove returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('leads', v_ids);
  with m as (update public.contact_affiliations t set contact_id = p_keep where t.contact_id = p_remove and not (t.is_current and exists (select 1 from public.contact_affiliations k where k.contact_id = p_keep and k.account_id = t.account_id and k.is_current)) returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('affiliations', v_ids);
  with m as (update public.contact_relationships t set from_contact_id = p_keep where t.from_contact_id = p_remove and t.to_contact_id <> p_keep and not exists (select 1 from public.contact_relationships k where k.from_contact_id = p_keep and k.to_contact_id = t.to_contact_id and k.kind = t.kind) returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('rel_from', v_ids);
  with m as (update public.contact_relationships t set to_contact_id = p_keep where t.to_contact_id = p_remove and t.from_contact_id <> p_keep and not exists (select 1 from public.contact_relationships k where k.to_contact_id = p_keep and k.from_contact_id = t.from_contact_id and k.kind = t.kind) returning id) select coalesce(array_agg(id), '{}') into v_ids from m; v_moved := v_moved || jsonb_build_object('rel_to', v_ids);
  insert into public.contact_label_links (org_id, contact_id, label_id) select org_id, p_keep, label_id from public.contact_label_links where contact_id = p_remove on conflict do nothing;

  -- cập nhật hồ sơ giữ lại
  update public.contacts set
    phones = v_phones, emails = v_emails, account_id = v_acc,
    salutation = case when v_new ? 'salutation' then v_new ->> 'salutation' else salutation end, nickname = case when v_new ? 'nickname' then v_new ->> 'nickname' else nickname end,
    job_title = case when v_new ? 'job_title' then v_new ->> 'job_title' else job_title end, department = case when v_new ? 'department' then v_new ->> 'department' else department end,
    management_level = case when v_new ? 'management_level' then v_new ->> 'management_level' else management_level end, preferred_channel = case when v_new ? 'preferred_channel' then v_new ->> 'preferred_channel' else preferred_channel end,
    work_address = case when v_new ? 'work_address' then v_new ->> 'work_address' else work_address end, province = case when v_new ? 'province' then v_new ->> 'province' else province end,
    source_id = case when v_new ? 'source_id' then (v_new ->> 'source_id')::uuid else source_id end, owner_id = case when v_new ? 'owner_id' then (v_new ->> 'owner_id')::uuid else owner_id end,
    priority = case when v_new ? 'priority' then v_new ->> 'priority' else priority end, next_care_date = case when v_new ? 'next_care_date' then (v_new ->> 'next_care_date')::date else next_care_date end,
    note = case when v_new ? 'note' then v_new ->> 'note' else note end, date_of_birth = case when v_new ? 'date_of_birth' then (v_new ->> 'date_of_birth')::date else date_of_birth end,
    is_primary = a.is_primary or b.is_primary, is_decision_maker = a.is_decision_maker or b.is_decision_maker, do_not_contact = a.do_not_contact or b.do_not_contact, do_not_call = a.do_not_call or b.do_not_call,
    consent_status = case when a.consent_status = 'opted_out' or b.consent_status = 'opted_out' then 'opted_out' when a.consent_status = 'unknown' then b.consent_status else a.consent_status end,
    avatar_file_id = coalesce(avatar_file_id, b.avatar_file_id), card_file_id = coalesce(card_file_id, b.card_file_id)
  where id = p_keep;
  if v_acc is distinct from a.account_id then perform app.contact_apply_company(p_keep, v_org, v_acc, (select job_title from public.contacts where id = p_keep), (select department from public.contacts where id = p_keep)); end if;

  update public.contacts set deleted_at = now(), status = 'archived', merged_into_id = p_keep, is_primary = false, avatar_file_id = null, card_file_id = null where id = p_remove;
  update public.contact_merges set picks = jsonb_build_object('requested', coalesce(p_picks, '{}'::jsonb), 'diff', v_diff), moved = v_moved where id = v_id;
  perform app.write_audit(v_org, 'contact.merge_done', 'contact', p_keep, jsonb_build_object('merge_id', v_id, 'merged', p_remove, 'merged_code', b.code, 'moved', v_plan, 'diff', v_diff));
  return v_id;
end $$;

create or replace function public.restore_contact_merge(p_merge uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); m public.contact_merges; k text; v_ids uuid[]; v_cur public.contacts; v_f text; v_ch jsonb;
begin
  if not app.has_permission('contacts.merge') then raise exception 'Bạn không có quyền khôi phục liên hệ đã gộp' using errcode = '42501'; end if;
  select * into m from public.contact_merges where id = p_merge and org_id = v_org for update;
  if not found then raise exception 'Không tìm thấy lần gộp' using errcode = 'P0002'; end if;
  if m.restored_at is not null then raise exception 'Lần gộp này đã được khôi phục' using errcode = '22023'; end if;
  select * into v_cur from public.contacts where id = m.kept_id and org_id = v_org;
  if v_cur.id is null or v_cur.deleted_at is not null then raise exception 'Hồ sơ giữ lại không còn hoạt động nên không khôi phục được' using errcode = '22023'; end if;
  if not exists (select 1 from public.contacts where id = m.merged_id and merged_into_id = m.kept_id) then raise exception 'Hồ sơ đã gộp không còn ở trạng thái gộp' using errcode = '22023'; end if;
  -- trả lại các bản ghi đã chuyển (chỉ những bản ghi còn gắn với hồ sơ giữ lại)
  for k in select jsonb_object_keys(m.moved) loop
    v_ids := array(select (x)::uuid from jsonb_array_elements_text(m.moved -> k) x);
    if coalesce(cardinality(v_ids), 0) = 0 then continue; end if;
    if k = 'activities' then update public.account_activities set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'tasks' then update public.tasks set related_id = m.merged_id where id = any (v_ids) and related_id = m.kept_id;
    elsif k = 'notes' then update public.crm_notes set entity_id = m.merged_id where id = any (v_ids) and entity_id = m.kept_id;
    elsif k = 'opportunities' then update public.opportunities set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'committee' then update public.opportunity_contacts set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'documents' then update public.document_contacts set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'projects' then update public.project_contacts set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'tickets' then update public.support_tickets set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'files' then update public.crm_files set entity_id = m.merged_id where id = any (v_ids) and entity_id = m.kept_id;
    elsif k = 'leads' then update public.leads set converted_contact_id = m.merged_id where id = any (v_ids) and converted_contact_id = m.kept_id;
    elsif k = 'affiliations' then update public.contact_affiliations set contact_id = m.merged_id where id = any (v_ids) and contact_id = m.kept_id;
    elsif k = 'rel_from' then update public.contact_relationships set from_contact_id = m.merged_id where id = any (v_ids) and from_contact_id = m.kept_id;
    elsif k = 'rel_to' then update public.contact_relationships set to_contact_id = m.merged_id where id = any (v_ids) and to_contact_id = m.kept_id;
    end if;
  end loop;
  -- trả lại giá trị các trường đã đổi do gộp — chỉ khi hồ sơ giữ lại chưa bị sửa tiếp ở trường đó
  v_ch := m.picks -> 'diff';
  for v_f in select jsonb_object_keys(v_ch) loop
    if to_jsonb(v_cur) -> v_f is not distinct from v_ch -> v_f -> 'to' then
      execute format('update public.contacts set %I = (select %I from jsonb_populate_record(null::public.contacts, $1)) where id = $2', v_f, v_f) using m.kept_before, m.kept_id;
    end if;
  end loop;
  update public.contacts set phones = coalesce((select array(select jsonb_array_elements_text(m.kept_before -> 'phones'))), '{}'), emails = coalesce((select array(select jsonb_array_elements_text(m.kept_before -> 'emails'))), '{}') where id = m.kept_id;
  update public.contacts set deleted_at = null, merged_into_id = null, status = (m.merged_before ->> 'status')::public.contact_status, is_primary = (m.merged_before ->> 'is_primary')::boolean,
    avatar_file_id = nullif(m.merged_before ->> 'avatar_file_id', '')::uuid, card_file_id = nullif(m.merged_before ->> 'card_file_id', '')::uuid where id = m.merged_id;
  update public.contact_merges set restored_at = now(), restored_by = auth.uid() where id = p_merge;
  perform app.write_audit(v_org, 'contact.merge_restore', 'contact', m.kept_id, jsonb_build_object('merge_id', p_merge, 'restored', m.merged_id));
end $$;

create or replace function public.contact_merge_list(p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('contacts.merge') then raise exception 'Bạn không có quyền xem lịch sử gộp' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'at', m.merged_at, 'by', pr.full_name, 'kept_id', m.kept_id, 'kept', k.code || ' · ' || app.contact_name(k.first_name, k.last_name), 'merged_id', m.merged_id,
    'merged', g.code || ' · ' || app.contact_name(g.first_name, g.last_name), 'restored_at', m.restored_at) order by m.merged_at desc)
    from (select * from public.contact_merges where org_id = app.current_org_id() order by merged_at desc limit least(coalesce(p_limit, 30), 100)) m
    join public.contacts k on k.id = m.kept_id join public.contacts g on g.id = m.merged_id left join public.profiles pr on pr.id = m.merged_by), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Cấu hình điểm, automation, nhật ký xuất / nhập, góc nhìn
-- ---------------------------------------------------------------------
create or replace function public.save_contact_score_settings(p_weights jsonb, p_influence_weights jsonb, p_thresholds jsonb, p_stale_days int, p_lost_days int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); k text; v_sum numeric := 0;
begin
  if v_org is null or not app.has_permission('crm.settings') then raise exception 'Bạn không có quyền cấu hình chấm điểm' using errcode = '42501'; end if;
  foreach k in array array['frequency', 'recency', 'response', 'satisfaction', 'project', 'opportunity', 'completeness'] loop
    if (p_weights ->> k) is null or (p_weights ->> k)::numeric < 0 or (p_weights ->> k)::numeric > 100 then raise exception 'Trọng số tương tác "%" phải từ 0 đến 100', k using errcode = '22023'; end if;
    v_sum := v_sum + (p_weights ->> k)::numeric;
  end loop;
  if v_sum <= 0 then raise exception 'Tổng trọng số tương tác phải lớn hơn 0' using errcode = '22023'; end if;
  foreach k in array array['role', 'influence'] loop
    if (p_influence_weights ->> k) is null or (p_influence_weights ->> k)::numeric < 0 or (p_influence_weights ->> k)::numeric > 100 then raise exception 'Trọng số ảnh hưởng "%" phải từ 0 đến 100', k using errcode = '22023'; end if;
  end loop;
  if (p_influence_weights ->> 'role')::numeric + (p_influence_weights ->> 'influence')::numeric <= 0 then raise exception 'Tổng trọng số ảnh hưởng phải lớn hơn 0' using errcode = '22023'; end if;
  if (p_thresholds ->> 'inf_high') is null or (p_thresholds ->> 'eng_high') is null or (p_thresholds ->> 'eng_low') is null
     or not ((p_thresholds ->> 'eng_high')::numeric > (p_thresholds ->> 'eng_low')::numeric and (p_thresholds ->> 'eng_low')::numeric >= 0 and (p_thresholds ->> 'eng_high')::numeric <= 100 and (p_thresholds ->> 'inf_high')::numeric between 1 and 100) then
    raise exception 'Ngưỡng không hợp lệ: ngưỡng tương tác cao phải lớn hơn ngưỡng thấp (0–100), ngưỡng ảnh hưởng 1–100' using errcode = '22023';
  end if;
  insert into public.contact_score_settings (org_id, weights, influence_weights, thresholds, stale_days, lost_days, updated_by) values (v_org, p_weights, p_influence_weights, p_thresholds, p_stale_days, p_lost_days, auth.uid())
  on conflict (org_id) do update set weights = excluded.weights, influence_weights = excluded.influence_weights, thresholds = excluded.thresholds, stale_days = excluded.stale_days, lost_days = excluded.lost_days, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'contact.score_settings', 'contact_score', null, jsonb_build_object('weights', p_weights, 'influence_weights', p_influence_weights, 'thresholds', p_thresholds));
end $$;

create or replace function public.save_automation_rule(p_kind text, p_enabled boolean, p_params jsonb default '{}'::jsonb, p_recipients text default 'owner') returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); k text; v numeric;
begin
  if v_org is null or not app.has_permission('contacts.automation') then raise exception 'Bạn không có quyền cấu hình automation' using errcode = '42501'; end if;
  if p_recipients not in ('owner', 'managers', 'both') then raise exception 'Người nhận không hợp lệ' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(p_params, '{}'::jsonb)) loop
    if k not in ('days', 'hours', 'min_pct') then raise exception 'Tham số "%" không hợp lệ', k using errcode = '22023'; end if;
    v := (p_params ->> k)::numeric;
    if v < 0 or v > 3650 then raise exception 'Tham số "%" phải từ 0 đến 3650', k using errcode = '22023'; end if;
  end loop;
  insert into public.automation_rules (org_id, kind, enabled, params, recipients, updated_by) values (v_org, p_kind, coalesce(p_enabled, false), coalesce(p_params, '{}'::jsonb), p_recipients, auth.uid())
  on conflict (org_id, kind) do update set enabled = excluded.enabled, params = excluded.params, recipients = excluded.recipients, updated_by = auth.uid(), updated_at = now();
  perform app.write_audit(v_org, 'contact.automation_rule', 'contact_automation', null, jsonb_build_object('kind', p_kind, 'enabled', coalesce(p_enabled, false), 'params', p_params, 'recipients', p_recipients));
end $$;

-- Chạy các quy tắc đã bật (idempotent: mỗi sự kiện đúng một lần; lỗi được thử lại tối đa 3 lần). Chỉ thông báo trong ứng dụng / tạo công việc.
create or replace function public.run_contact_automations(p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); v_today date := app.today(); v_n int := 0; r record; v_days numeric; v_last timestamptz; v_msg text; v_cfg public.contact_score_settings; v_tz text;
begin
  if v_org is null or not app.can_crm(false) then return jsonb_build_object('ran', false, 'created', 0); end if;
  if p_force and not app.has_permission('contacts.automation') then raise exception 'Bạn không có quyền chạy automation' using errcode = '42501'; end if;
  select last_run_at into v_last from public.automation_state where org_id = v_org;
  if not p_force and v_last is not null and v_last > now() - interval '10 minutes' then return jsonb_build_object('ran', false, 'created', 0); end if;
  insert into public.automation_state (org_id, last_run_at) values (v_org, now()) on conflict (org_id) do update set last_run_at = now();
  select * into v_cfg from public.contact_score_settings where org_id = v_org;
  select coalesce(timezone, 'Asia/Ho_Chi_Minh') into v_tz from public.organizations where id = v_org;

  -- 1) chưa chăm sóc / 7) mất tương tác
  for r in select c.id, c.owner_id, app.contact_name(c.first_name, c.last_name) nm, max(li.t) t from public.contacts c
      left join lateral (select max(x) t from (select max(a.occurred_at) x from public.account_activities a where a.contact_id = c.id union all select max(n.created_at) from public.crm_notes n where n.entity_type = 'contact' and n.entity_id = c.id and n.deleted_at is null
        union all select max(t.updated_at) from public.tasks t where t.related_type = 'contact' and t.related_id = c.id and t.status = 'completed') z) li on true
      where c.org_id = v_org and c.deleted_at is null and c.owner_id is not null and not c.do_not_contact and c.status not in ('invalid', 'moved', 'archived', 'paused', 'lost_contact') group by c.id loop
    v_days := app.rule_param(v_org, 'uncared', 'days', coalesce(v_cfg.stale_days, 30));
    if app.rule_on(v_org, 'uncared') and (r.t is null or r.t::date < v_today - v_days::int) then
      perform app.auto_notify(v_org, 'uncared', 'contact', r.id, 'uncared:' || r.id || ':' || to_char(v_today, 'YYYY-MM'), format('Liên hệ %s lâu chưa được chăm sóc', r.nm), '/lien-he/' || r.id, r.owner_id);
    end if;
    v_days := app.rule_param(v_org, 'lost_interaction', 'days', coalesce(v_cfg.lost_days, 90));
    if app.rule_on(v_org, 'lost_interaction') and r.t is not null and r.t::date < v_today - v_days::int then
      perform app.auto_notify(v_org, 'lost_interaction', 'contact', r.id, 'lost:' || r.id || ':' || to_char(v_today, 'YYYY-MM'), format('Liên hệ %s có nguy cơ mất tương tác', r.nm), '/lien-he/' || r.id, r.owner_id);
    end if;
  end loop;
  -- 2) nhắc lịch hẹn trong N giờ tới
  if app.rule_on(v_org, 'appointment_reminder') then
    for r in select t.id, t.title, t.scheduled_at, ta.user_id from public.tasks t join public.task_assignees ta on ta.task_id = t.id
        where t.org_id = v_org and t.related_type = 'contact' and t.deleted_at is null and t.status not in ('completed', 'cancelled') and t.scheduled_at between now() and now() + make_interval(hours => app.rule_param(v_org, 'appointment_reminder', 'hours', 24)::int) loop
      if app.auto_claim(v_org, 'appointment_reminder', 'task', r.id, 'appt:' || r.id || ':' || r.user_id || ':' || r.scheduled_at::date, 'Nhắc lịch: ' || r.title) then
        perform app.notify_direct(v_org, r.user_id, 'automation', 'Sắp đến lịch: ' || r.title, '/cong-viec'); end if;
    end loop;
  end if;
  -- 3) theo dõi sau cuộc họp
  if app.rule_on(v_org, 'meeting_follow_up') then
    for r in select a.id, a.contact_id, c.owner_id, app.contact_name(c.first_name, c.last_name) nm from public.account_activities a join public.contacts c on c.id = a.contact_id
        where a.org_id = v_org and a.kind = 'meeting' and a.occurred_at between now() - make_interval(days => app.rule_param(v_org, 'meeting_follow_up', 'days', 3)::int) and now() - interval '1 day' and c.deleted_at is null
          and not exists (select 1 from public.account_activities b where b.contact_id = a.contact_id and b.occurred_at > a.occurred_at)
          and not exists (select 1 from public.tasks t where t.related_type = 'contact' and t.related_id = a.contact_id and t.deleted_at is null and t.status not in ('completed', 'cancelled')) loop
      perform app.auto_notify(v_org, 'meeting_follow_up', 'activity', r.id, 'mfu:' || r.id, format('Cần theo dõi sau cuộc họp với %s', r.nm), '/lien-he/' || r.contact_id, r.owner_id);
    end loop;
  end if;
  -- 4) báo giá đã gửi chưa phản hồi
  if app.rule_on(v_org, 'quote_response') then
    for r in select q.id, q.code, c.id cid, c.owner_id from public.quotes q join public.opportunities o on o.id = q.opportunity_id join public.contacts c on c.id = o.contact_id
        where q.org_id = v_org and q.deleted_at is null and q.status = 'sent' and q.updated_at < now() - make_interval(days => app.rule_param(v_org, 'quote_response', 'days', 5)::int) and c.deleted_at is null loop
      perform app.auto_notify(v_org, 'quote_response', 'quote', r.id, 'qr:' || r.id, format('Báo giá %s đã gửi nhưng chưa có phản hồi', r.code), '/bao-gia/' || r.id, r.owner_id);
    end loop;
  end if;
  -- 5) hồ sơ thiếu thông tin
  if app.rule_on(v_org, 'incomplete_profile') then
    for r in select c.id, c.owner_id, app.contact_name(c.first_name, c.last_name) nm from public.contacts c where c.org_id = v_org and c.deleted_at is null and c.owner_id is not null
        and app.contact_completeness(c) < app.rule_param(v_org, 'incomplete_profile', 'min_pct', 60) loop
      perform app.auto_notify(v_org, 'incomplete_profile', 'contact', r.id, 'inc:' || r.id || ':' || to_char(v_today, 'YYYY-MM'), format('Hồ sơ liên hệ %s còn thiếu thông tin quan trọng', r.nm), '/lien-he/' || r.id, r.owner_id);
    end loop;
  end if;
  -- 6) nghi trùng (cặp mạnh)
  if app.rule_on(v_org, 'duplicate_suspect') then
    for r in select p.a, p.b, app.contact_name(ca.first_name, ca.last_name) na, app.contact_name(cb.first_name, cb.last_name) nb from app.contact_dup_pairs(v_org) p join public.contacts ca on ca.id = p.a join public.contacts cb on cb.id = p.b where p.level = 'strong' loop
      perform app.auto_notify(v_org, 'duplicate_suspect', 'contact', r.a, 'dup:' || r.a || ':' || r.b, format('Nghi trùng: %s và %s', r.na, r.nb), '/lien-he/trung-lap', null);
    end loop;
  end if;
  -- 8) công việc chăm sóc định kỳ cho liên hệ quan trọng
  if app.rule_on(v_org, 'periodic_care_task') then
    v_days := app.rule_param(v_org, 'periodic_care_task', 'days', 30);
    for r in select c.id, c.owner_id, app.contact_name(c.first_name, c.last_name) nm from public.contacts c where c.org_id = v_org and c.deleted_at is null and c.owner_id is not null and not c.do_not_contact
        and c.status in ('active', 'caring', 'interacting') and (c.priority = 'high' or c.is_decision_maker or exists (select 1 from public.opportunity_contacts m where m.contact_id = c.id and m.verified and m.role in ('decision_maker', 'economic_buyer', 'champion')))
        and not exists (select 1 from public.tasks t where t.related_type = 'contact' and t.related_id = c.id and t.deleted_at is null and t.status not in ('completed', 'cancelled') and t.title like 'Chăm sóc định kỳ%') loop
      if app.auto_claim(v_org, 'periodic_care_task', 'contact', r.id, 'care:' || r.id || ':' || floor(extract(epoch from now()) / 86400 / greatest(v_days, 1))::bigint, 'Tạo công việc chăm sóc định kỳ') then
        with t as (insert into public.tasks (org_id, title, task_type, priority, scheduled_at, content, related_type, related_id) values (v_org, 'Chăm sóc định kỳ: ' || r.nm, 'call', 'normal', now() + interval '2 days', 'Công việc do automation tạo theo chu kỳ chăm sóc.', 'contact', r.id) returning id)
        insert into public.task_assignees (org_id, task_id, user_id) select v_org, t.id, r.owner_id from t;
        v_n := v_n + 1;
      end if;
    end loop;
  end if;
  -- 10) sinh nhật (chỉ khi có ngày sinh, không từ chối nhận thông tin, và quy tắc được bật)
  if app.rule_on(v_org, 'birthday') then
    for r in select c.id, c.owner_id, app.contact_name(c.first_name, c.last_name) nm from public.contacts c where c.org_id = v_org and c.deleted_at is null and c.owner_id is not null and c.date_of_birth is not null and c.consent_status <> 'opted_out' and not c.do_not_contact
        and to_char(c.date_of_birth, 'MM-DD') = to_char(v_today, 'MM-DD') loop
      perform app.auto_notify(v_org, 'birthday', 'contact', r.id, 'bday:' || r.id || ':' || extract(year from v_today), format('Hôm nay là sinh nhật của %s', r.nm), '/lien-he/' || r.id, r.owner_id);
    end loop;
  end if;
  -- 11) liên hệ chuyển công tác chưa có công việc xác minh
  if app.rule_on(v_org, 'job_change_verify') then
    for r in select c.id, c.owner_id, app.contact_name(c.first_name, c.last_name) nm from public.contacts c where c.org_id = v_org and c.deleted_at is null and c.status = 'moved' loop
      perform app.auto_notify(v_org, 'job_change_verify', 'contact', r.id, 'jcn:' || r.id, format('Xác minh thông tin công tác mới của %s', r.nm), '/lien-he/' || r.id, r.owner_id);
    end loop;
  end if;
  return jsonb_build_object('ran', true, 'created', v_n);
end $$;

create or replace function public.log_contact_export(p_count int, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.current_org_id() is null or not app.has_permission('crm.export') then raise exception 'Bạn không có quyền xuất dữ liệu liên hệ' using errcode = '42501'; end if;
  perform app.write_audit(app.current_org_id(), 'contact.export', 'contact', null, jsonb_build_object('count', p_count, 'note', left(coalesce(p_note, ''), 300)));
end $$;
create or replace function public.log_import_run(p_kind text, p_file text, p_total int, p_inserted int, p_updated int, p_skipped int, p_errors int, p_detail jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.require_crm_write(); v_id uuid;
begin
  insert into public.import_runs (org_id, kind, file_name, total, inserted, updated, skipped, errors, detail) values (v_org, p_kind, left(p_file, 200), p_total, p_inserted, p_updated, p_skipped, p_errors, coalesce(p_detail, '{}'::jsonb)) returning id into v_id;
  return v_id;
end $$;
create or replace function public.save_contact_view(p_name text, p_params text, p_shared boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if app.current_org_id() is null or not app.can_crm(false) then raise exception 'Bạn không có quyền' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Nhập tên góc nhìn' using errcode = '22023'; end if;
  if coalesce(p_shared, false) and not app.can_crm(true) then raise exception 'Chỉ người quản lý CRM mới lưu góc nhìn dùng chung' using errcode = '42501'; end if;
  insert into public.saved_views (org_id, user_id, scope, name, params, shared) values (app.current_org_id(), auth.uid(), 'contact', trim(p_name), coalesce(p_params, ''), coalesce(p_shared, false))
  on conflict (user_id, scope, name) do update set params = excluded.params, shared = excluded.shared returning id into v_id;
  return v_id;
end $$;

-- Quyền thực thi
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'save_contact', 'set_contact_status', 'set_contacts_status', 'assign_contacts', 'archive_contacts', 'restore_contacts', 'save_contact_label', 'delete_contact_label', 'label_contacts',
    'save_affiliation', 'delete_affiliation', 'save_relationship', 'delete_relationship', 'set_opportunity_contact', 'remove_opportunity_contact', 'add_document_contact', 'remove_document_contact',
    'add_project_contact', 'remove_project_contact', 'log_contact_activity', 'save_ticket', 'add_crm_file', 'delete_crm_file', 'get_crm_file', 'log_crm_file_download', 'dismiss_contact_dup',
    'contact_merge_preview', 'merge_contacts', 'restore_contact_merge', 'contact_merge_list', 'save_contact_score_settings', 'save_automation_rule', 'run_contact_automations',
    'log_contact_export', 'log_import_run', 'save_contact_view']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
revoke all on function app.contact_completeness(public.contacts), app.rule_on(uuid, text), app.rule_param(uuid, text, text, numeric), app.rule_targets(uuid, text, uuid), app.auto_claim(uuid, text, text, uuid, text, text),
  app.auto_notify(uuid, text, text, uuid, text, text, text, uuid), app.contact_apply_company(uuid, uuid, uuid, text, text), app.contact_status_block(public.contacts, public.contact_status, text),
  app.contact_apply_status(uuid, public.contact_status, text), app.merge_move_plan(uuid, uuid) from public, anon, authenticated;
