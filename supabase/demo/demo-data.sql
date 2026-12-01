-- =====================================================================
-- DỮ LIỆU ẢO ĐỂ XEM DEMO — phủ mọi bảng của ứng dụng.
--   Chạy:  node scripts/seed-demo.mjs [--org "Tên doanh nghiệp"] [--password "..."]
--   Gỡ:    node scripts/seed-demo.mjs --remove
-- Mọi bản ghi demo có id dạng dede????-0000-4000-a000-???????????? nên gỡ được chính xác, không đụng dữ liệu thật.
-- Chạy lại nhiều lần an toàn (không nhân đôi). Ngày tháng tính theo hôm nay nên luôn "mới".
-- Tài khoản demo: demo.<tên>@hanamedia.demo  (mật khẩu do bạn đặt khi chạy) — nhớ gỡ sau khi demo xong.
-- =====================================================================
create or replace function pg_temp.did(k int, n int) returns uuid language sql immutable as $$
  select ('dede' || lpad(to_hex(k), 4, '0') || '-0000-4000-a000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
create or replace function pg_temp.h(seed text, n int) returns int language sql immutable as $$ select abs(hashtext(seed)) % n $$;
create or replace function pg_temp.pick(arr text[], seed text) returns text language sql immutable as $$ select arr[1 + abs(hashtext(seed)) % array_length(arr, 1)] $$;
create or replace function pg_temp.lk(tbl text, p_org uuid, p_name text) returns uuid language plpgsql as $$
declare r uuid;
begin
  execute format('select id from public.%I where org_id = $1 and name = $2 limit 1', tbl) into r using p_org, p_name;
  return r;
end $$;

do $demo$
declare
  v_org uuid := current_setting('demo.org')::uuid;
  v_pw text := current_setting('demo.password');
  v_tz text; v_today date;
  i int; j int; k int; n int;
  -- người dùng demo: key | họ tên | chức danh | vai trò | bộ phận (1 kinh doanh, 2 kế toán-nhân sự, 3 content, 4 edit) | chức vụ
  u_key text[] := array['quanly','truongnhom1','truongnhom2','content1','content2','content3','editor1','editor2','editor3','ketoan','nhansu','ctv1','ctv2'];
  u_name text[] := array['Nguyễn Hoàng Long','Trần Minh Khoa','Lê Thu Hằng','Phạm Quốc Bảo','Đỗ Ngọc Anh','Vũ Thị Lan','Hoàng Văn Tùng','Bùi Thanh Hải','Ngô Phương Thảo','Đặng Thị Mai','Lý Thu Trang','Trịnh Công Sơn','Mai Thị Hoa'];
  u_job text[] := array['Giám đốc điều hành','Trưởng nhóm Content','Trưởng nhóm Edit','Content','Content','Content','Editor','Editor','Editor','Kế toán','Nhân sự','Cộng tác viên thiết kế','Cộng tác viên lồng tiếng'];
  u_role text[] := array['manager','team_lead','team_lead','content','content','content','editor','editor','editor','accountant','hr','collaborator','collaborator'];
  u_dept int[] := array[1,3,4,3,3,3,4,4,4,2,2,4,4];
  u_pos text[] := array['Giám đốc','Trưởng nhóm','Trưởng nhóm','Content','Content','Content','Editor','Editor','Editor','Kế toán','Nhân sự','Editor','Editor'];
  d_name text[] := array['Kinh doanh','Kế toán – Nhân sự','Sản xuất Content','Hậu kỳ – Edit'];
  d_id uuid[] := array[]::uuid[];
  u uuid; usr uuid[] := array[]::uuid[];
  ch uuid[] := array[]::uuid[];
  v_stage text[] := array['idea','preparing','handover','editing','review','ready','published','published','editing','published','on_hold','cancelled','preparing','editing','handover','review','published','published','idea','editing'];
  v_title text[] := array['Cá sấu và đàn sư tử giành mồi','Báo tuyết săn dê núi','Gấu xám bắt cá hồi','Chim ưng vượt đỉnh Himalaya','Cáo Fennec giữa sa mạc','Linh cẩu và sư tử đối đầu','Cuộc di cư của linh dương đầu bò','Hổ Bengal vượt sông','Sói xám săn tuần lộc','Đại bàng đầu trắng bắt cá','Kangaroo và dingo','Rắn hổ mang đấu chồn mangut','Voi con lạc đàn','Cá voi sát thủ săn hải cẩu','Mèo Pallas trên thảo nguyên','Chó rừng châu Phi săn mồi','Tê giác và đàn chim sáo','Rùa biển trở về bờ cát','Gấu trúc con tập leo cây','Trăn khổng lồ siết mồi'];
  v_id uuid; v_code text; v_no int; v_st text; v_rep date; v_own uuid; v_ed uuid; v_hand text; v_prog int; v_cat text;
  acc_name text[] := array['Công ty CP Nông sản Sạch Việt','Du lịch Sóng Xanh','Cà phê Tây Nguyên Origin','Mỹ phẩm Hoa Sen','Trường Quốc tế Á Châu','Bất động sản Phúc An','Ngân hàng Số Tân Việt','Thời trang Lụa Việt','Công nghệ Sao Mai','Nhà hàng Hương Quê','Khu nghỉ dưỡng Biển Xanh','Siêu thị Mini Gia Đình','Viện Thẩm mỹ Ngọc Trai','Vận tải Đại Phát','Nhà sách Tri Thức'];
  acc_ind text[] := array['Thương mại điện tử','Du lịch','Thương mại điện tử','Thương mại điện tử','Giáo dục','Bất động sản','Tài chính / Ngân hàng','Thương mại điện tử','Công nghệ','Du lịch','Du lịch','Thương mại điện tử','Y tế','Sản xuất','Giáo dục'];
  con_last text[] := array['Nguyễn Thu','Trần Văn','Lê Minh','Phạm Thị','Hoàng Quốc','Vũ Ngọc','Đặng Thanh','Bùi Gia','Ngô Hữu','Dương Mỹ','Lý Anh','Đỗ Khánh'];
  con_first text[] := array['Hà','Bình','Tuấn','Lan','Hưng','Mai','Sơn','Linh','Phúc','Trang','Dũng','Châu'];
  prod_name text[] := array['Video quảng cáo 60 giây','Video giới thiệu doanh nghiệp 3–5 phút','Dựng hậu kỳ video','Quay phóng sự sự kiện','Kịch bản và lồng tiếng','Quản lý kênh YouTube theo tháng','Thiết kế thumbnail','Video AI theo yêu cầu'];
  prod_cat text[] := array['Sản xuất video','Sản xuất video','Hậu kỳ','Sản xuất video','Kịch bản / nội dung','Quản lý kênh','Hậu kỳ','Sản xuất video'];
  prod_unit text[] := array['Video','Video','Video','Gói','Gói','Tháng','Video','Video'];
  prod_price numeric[] := array[18000000,32000000,4500000,12000000,3500000,15000000,600000,9000000];
  pb uuid[]; pr uuid[] := array[]::uuid[];
  acc uuid[] := array[]::uuid[]; con uuid[] := array[]::uuid[];
  o_id uuid; o_stage text; o_acc int; q_id uuid; c_id uuid; p_id uuid; v_amt numeric; v_sub numeric; v_tot numeric;
  o_stages text[] := array['needs_analysis','presentation','negotiation','won','needs_analysis','negotiation','won','presentation','won','lost','negotiation','won','presentation','needs_analysis'];
  q_status text[] := array['draft','pending_approval','approved','sent','accepted','rejected','expired','accepted','accepted','accepted'];
  v_status text; v_cs text; v_ps text;
  proj uuid[] := array[]::uuid[]; v_m uuid; v_mgr uuid;
  fl uuid[] := array[]::uuid[]; fl_name text[] := array['Trịnh Công Sơn','Mai Thị Hoa','Lương Văn Hậu','Tô Bảo Ngọc','Kiều Minh Tâm','Phan Đức Thịnh'];
  fl_skill text[] := array['Thiết kế thumbnail,Đồ họa','Lồng tiếng,Thu âm','Dựng phim,Màu sắc','Viết kịch bản','Motion graphics','Quay phim ngoại cảnh'];
  v_exp uuid; v_inc numeric;
  v_period uuid; v_line uuid; v_y int; v_mo int; v_from date; v_to date; v_worked numeric; v_base numeric; v_status_p text;
  v_sal numeric; v_ins numeric; d date; v_att text;
  adv uuid;
begin
  perform set_config('app.price_apply', 'on', true); -- cho phép nạp / gỡ dòng giá của bảng giá demo có chế độ phê duyệt

  select coalesce(timezone, 'Asia/Ho_Chi_Minh') into v_tz from public.organizations where id = v_org;
  if not found then raise exception 'Không tìm thấy doanh nghiệp %', v_org; end if;
  v_today := (now() at time zone v_tz)::date;
  insert into public.org_counters (org_id) values (v_org) on conflict do nothing;
  insert into public.payroll_settings (org_id) values (v_org) on conflict do nothing;
  perform public.seed_crm_defaults(v_org);
  perform public.seed_finance_defaults(v_org);

  update public.organizations set address = coalesce(address, '25 Nguyễn Văn Linh, Quận 7, TP.HCM'), phone = coalesce(phone, '028 3999 8888'), email = coalesce(email, 'lienhe@hanamedia.vn'),
    website = coalesce(website, 'hanamedia.vn'), tax_code = coalesce(tax_code, '0312345678'), bank_info = coalesce(bank_info, 'Vietcombank – 0011223344 – CÔNG TY TNHH HANA MEDIA') where id = v_org;

  -- ---------------- Phòng ban, chức vụ -----------------
  for i in 1..4 loop
    insert into public.departments (id, org_id, name) values (pg_temp.did(30, i), v_org, d_name[i]) on conflict (id) do nothing;
    d_id := d_id || pg_temp.did(30, i);
  end loop;

  -- ---------------- Tài khoản demo -----------------
  for i in 1..13 loop
    u := pg_temp.did(1, i); usr := usr || u;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'demo.' || u_key[i] || '@hanamedia.demo', extensions.crypt(v_pw, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', u_name[i]), now(), now(), '', '', '', '', '', '', '', '')
    on conflict (id) do nothing;
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (u::text, u, jsonb_build_object('sub', u::text, 'email', 'demo.' || u_key[i] || '@hanamedia.demo', 'email_verified', true), 'email', now(), now(), now()) on conflict do nothing;
    insert into public.profiles (id, org_id, department_id, full_name, email, job_title, phone) values
      (u, v_org, d_id[u_dept[i]], u_name[i], 'demo.' || u_key[i] || '@hanamedia.demo', u_job[i], '09' || lpad((10000000 + pg_temp.h('ph' || i, 89999999))::text, 8, '0')) on conflict (id) do nothing;
    insert into public.user_roles (org_id, user_id, role) values (v_org, u, u_role[i]::public.app_role) on conflict do nothing;
    if i = 1 then insert into public.user_roles (org_id, user_id, role) values (v_org, u, 'system_admin') on conflict do nothing; end if;
    insert into public.user_departments_positions (org_id, user_id, department_id, position_id)
      values (v_org, u, d_id[u_dept[i]], pg_temp.lk('positions', v_org, u_pos[i])) on conflict do nothing;
  end loop;
  insert into public.department_managers (org_id, department_id, user_id, position_id) values
    (v_org, d_id[1], usr[1], pg_temp.lk('positions', v_org, 'Giám đốc')), (v_org, d_id[3], usr[2], pg_temp.lk('positions', v_org, 'Trưởng nhóm')),
    (v_org, d_id[4], usr[3], pg_temp.lk('positions', v_org, 'Trưởng nhóm')), (v_org, d_id[2], usr[10], pg_temp.lk('positions', v_org, 'Kế toán')) on conflict do nothing;
  update public.departments set manager_id = usr[1] where id = d_id[1] and manager_id is null;

  -- Hồ sơ nhân viên demo: hình thức làm việc, loại nhân sự, thông tin cá nhân, liên hệ, tài liệu, kiêm chức vụ / kiêm phòng
  for i in 1..array_length(usr, 1) loop
    update public.profiles set work_form = (array['office', 'office', 'hybrid', 'remote'])[1 + i % 4]::public.work_form,
      employment_type = (case when i % 6 = 0 then 'probation' when i % 7 = 0 then 'intern' else 'official' end)::public.employment_type,
      employment_status = (case when i = 12 then 'on_leave' else 'working' end)::public.employment_status, joined_on = v_today - (200 + i * 37)
    where id = usr[i];
    insert into public.staff_personal (user_id, org_id, date_of_birth, gender, address, id_number, tax_code)
    values (usr[i], v_org, date '1990-01-15' + i * 211, (array['male', 'female'])[1 + i % 2], (100 + i)::text || ' Nguyễn Huệ, Quận 1, TP.HCM', '0790' || lpad((90000000 + i)::text, 8, '0'), '80' || lpad((10000000 + i)::text, 8, '0'))
    on conflict (user_id) do nothing;
    insert into public.user_emails (id, org_id, user_id, email, is_primary) values (pg_temp.did(32, i), v_org, usr[i], 'demo.canhan' || i || '@gmail.example', true) on conflict (id) do nothing;
    insert into public.user_phones (id, org_id, user_id, country_code, phone, is_primary) values (pg_temp.did(33, i), v_org, usr[i], '+84', '09' || lpad((20000000 + i * 7919)::text, 8, '0'), true) on conflict (id) do nothing;
  end loop;
  insert into public.user_phones (id, org_id, user_id, country_code, phone, is_primary) values (pg_temp.did(33, 101), v_org, usr[3], '+84', '0283822' || '0000', false) on conflict (id) do nothing;
  for i in 1..3 loop
    insert into public.user_documents (id, org_id, user_id, name, mime, size_bytes, uploaded_by)
    values (pg_temp.did(34, i), v_org, usr[3 + i], (array['Hop-dong-lao-dong.txt', 'Bang-cap.txt', 'CCCD-ban-sao.txt'])[i], 'text/plain', 38, usr[1]) on conflict (id) do nothing;
    insert into public.user_document_files (document_id, content) values (pg_temp.did(34, i), convert_to('Tài liệu demo — không phải hồ sơ thật.', 'UTF8')) on conflict do nothing;
  end loop;
  -- Ảnh đại diện (ảnh PNG 1×1 màu xanh) và yêu cầu tài liệu ở đủ các trạng thái
  for i in 1..3 loop
    insert into public.user_avatars (user_id, org_id, mime, content, updated_at)
    values (usr[i], v_org, 'image/png', decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), now())
    on conflict (user_id) do nothing;
    update public.profiles set avatar_updated_at = now() where id = usr[i] and avatar_updated_at is null;
  end loop;
  for i in 1..8 loop
    insert into public.document_requests (id, org_id, user_id, type_id, is_required, due_date, note, status, reject_reason, submitted_at, reviewed_by, reviewed_at, created_by)
    select pg_temp.did(35, i), v_org, usr[3 + i], t.id, t.is_required, v_today + 5 + i, 'Nộp bản quét rõ nét',
      (array['approved', 'submitted', 'rejected', 'pending'])[1 + i % 4]::public.doc_request_status,
      case when i % 4 = 2 then 'Ảnh bị mờ, vui lòng chụp lại' end,
      case when i % 4 in (0, 1, 2) then now() - interval '2 days' end, case when i % 4 in (0, 2) then usr[10] end, case when i % 4 in (0, 2) then now() - interval '1 day' end, usr[10]
    from public.document_types t where t.org_id = v_org and t.name = (array['Căn cước công dân (2 mặt)', 'Hợp đồng lao động đã ký', 'Bằng cấp / chứng chỉ'])[1 + i % 3]
    on conflict (id) do nothing;
    if i % 4 in (0, 1, 2) then
      insert into public.user_documents (id, org_id, user_id, name, mime, size_bytes, uploaded_by, request_id)
      values (pg_temp.did(34, 10 + i), v_org, usr[3 + i], 'tai-lieu-demo-' || i || '.txt', 'text/plain', 38, usr[3 + i], pg_temp.did(35, i)) on conflict (id) do nothing;
      insert into public.user_document_files (document_id, content) values (pg_temp.did(34, 10 + i), convert_to('Tài liệu demo — không phải hồ sơ thật.', 'UTF8')) on conflict do nothing;
      update public.document_requests set document_id = pg_temp.did(34, 10 + i) where id = pg_temp.did(35, i) and document_id is null;
    end if;
  end loop;
  insert into public.user_departments_positions (org_id, user_id, department_id, position_id, sort_order) values
    (v_org, usr[3], d_id[u_dept[3]], pg_temp.lk('positions', v_org, 'Trưởng nhóm'), 1),
    (v_org, usr[4], d_id[1], pg_temp.lk('positions', v_org, 'Content'), 1) on conflict do nothing;

  -- ---------------- Kênh -----------------
  for i in 1..3 loop
    insert into public.channels (id, org_id, name, platform, url) values (pg_temp.did(2, i), v_org, (array['Thế giới hoang dã HANA','Khám phá thiên nhiên','HANA Shorts'])[i], 'YouTube', 'https://www.youtube.com/@hana-demo-' || i) on conflict (id) do nothing;
    ch := ch || pg_temp.did(2, i);
  end loop;

  -- ---------------- Khách hàng, liên hệ, lead -----------------
  for i in 1..15 loop
    insert into public.accounts (id, org_id, name, type, industry_id, employee_count, annual_revenue, phones, emails, websites, billing_address, tax_code, owner_id, note)
    values (pg_temp.did(4, i), v_org, acc_name[i], (case when i = 14 then 'competitor' when i = 15 then 'partner' else 'customer' end)::public.account_type,
      pg_temp.lk('industries', v_org, acc_ind[i]), 20 + pg_temp.h('emp' || i, 400), (1 + pg_temp.h('rev' || i, 80)) * 1000000000::numeric,
      array['09' || lpad((10000000 + pg_temp.h('ap' || i, 89999999))::text, 8, '0')], array['lienhe@khach' || i || '.demo.vn'], array['https://khach' || i || '.demo.vn'],
      (10 + i) || ' Lê Lợi, Quận ' || (1 + i % 11) || ', TP.HCM', '03' || lpad((10000000 + pg_temp.h('tx' || i, 89999999))::text, 8, '0'), usr[1 + pg_temp.h('ao' || i, 3)],
      case when i % 4 = 0 then 'Khách hàng thân thiết, thường đặt video theo mùa vụ' end) on conflict (id) do nothing;
    acc := acc || pg_temp.did(4, i);
  end loop;
  for i in 1..24 loop
    insert into public.contacts (id, org_id, salutation, first_name, last_name, account_id, job_title, phones, emails, date_of_birth, owner_id)
    values (pg_temp.did(5, i), v_org, case when i % 2 = 0 then 'Chị' else 'Anh' end, con_first[1 + (i - 1) % 12], con_last[1 + (i * 5) % 12], acc[1 + (i - 1) % 12],
      (array['Giám đốc marketing','Trưởng phòng truyền thông','Chủ thương hiệu','Giám đốc điều hành','Chuyên viên truyền thông'])[1 + i % 5],
      array['09' || lpad((10000000 + pg_temp.h('cp' || i, 89999999))::text, 8, '0')], array['lienhe' || i || '@khach' || (1 + (i - 1) % 12) || '.demo.vn'],
      date '1985-01-01' + pg_temp.h('dob' || i, 5000), usr[1 + pg_temp.h('co' || i, 3)]) on conflict (id) do nothing;
    con := con || pg_temp.did(5, i);
  end loop;
  for i in 1..24 loop
    insert into public.leads (id, org_id, title, first_name, last_name, job_title, company, industry_id, status, rating, source_id, phones, emails, address, note, owner_id,
        is_converted, converted_account_id, converted_contact_id, converted_at)
    values (pg_temp.did(6, i), v_org, case when i % 2 = 0 then 'Chị' else 'Anh' end, con_first[1 + (i * 7) % 12], con_last[1 + (i * 3) % 12],
      (array['Giám đốc','Chủ thương hiệu','Trưởng phòng marketing','Founder'])[1 + i % 4], (array['Studio','Công ty','Thương hiệu','Cửa hàng'])[1 + i % 4] || ' Lead ' || i,
      pg_temp.lk('industries', v_org, acc_ind[1 + i % 15]),
      (array['new','new','contacted','working','qualified','nurturing','unqualified','working'])[1 + i % 8]::public.lead_status, (array['hot','warm','cold'])[1 + i % 3]::public.lead_rating,
      pg_temp.lk('lead_sources', v_org, (array['Website','Facebook','YouTube','Giới thiệu','Sự kiện','Gọi điện','Email'])[1 + i % 7]),
      array['09' || lpad((10000000 + pg_temp.h('lp' || i, 89999999))::text, 8, '0')], array['lead' || i || '@demo-lead.vn'], 'Hà Nội',
      case when i % 5 = 0 then 'Quan tâm gói quản lý kênh, hẹn gọi lại tuần sau' end, usr[1 + pg_temp.h('lo' || i, 3)],
      i > 21, case when i > 21 then acc[i - 20] end, case when i > 21 then con[i - 20] end, case when i > 21 then now() - (i - 20) * interval '9 days' end)
    on conflict (id) do nothing;
  end loop;
  update public.leads set status = 'converted' where id in (pg_temp.did(6, 22), pg_temp.did(6, 23), pg_temp.did(6, 24));

  -- ---------------- Sản phẩm, bảng giá -----------------
  for i in 1..8 loop
    insert into public.products (id, org_id, name, code, category_id, unit_id, list_price, description)
    values (pg_temp.did(8, i), v_org, prod_name[i], 'DM-' || lpad(i::text, 2, '0'), pg_temp.lk('product_categories', v_org, prod_cat[i]), pg_temp.lk('product_units', v_org, prod_unit[i]), prod_price[i],
      'Dịch vụ mẫu cho bản demo') on conflict (id) do nothing;
    pr := pr || pg_temp.did(8, i);
  end loop;
  insert into public.price_books (id, org_id, name, description) values (pg_temp.did(7, 1), v_org, 'Bảng giá chuẩn 2026', 'Giá niêm yết dịch vụ sản xuất nội dung'),
    (pg_temp.did(7, 2), v_org, 'Bảng giá khách doanh nghiệp lớn', 'Chiết khấu 10% cho hợp đồng từ 100 triệu') on conflict (id) do nothing;
  pb := array[pg_temp.did(7, 1), pg_temp.did(7, 2)];
  for i in 1..8 loop
    insert into public.price_book_products (id, org_id, price_book_id, product_id, unit_price, tax_percent) values
      (pg_temp.did(31, i), v_org, pb[1], pr[i], prod_price[i], 8), (pg_temp.did(31, 10 + i), v_org, pb[2], pr[i], round(prod_price[i] * 0.9, -3), 8) on conflict (id) do nothing;
  end loop;

  -- ---------------- Cơ hội, báo giá, hợp đồng, đơn hàng -----------------
  -- quy trình bán hàng mặc định (nếu doanh nghiệp chưa có): đánh dấu để gỡ demo trả về đúng trạng thái ban đầu
  if not exists (select 1 from public.sales_pipelines where org_id = v_org) then
    perform app.ensure_pipeline(v_org);
    update public.sales_pipelines set description = 'Dữ liệu demo' where org_id = v_org;
  end if;
  for i in 1..14 loop
    o_id := pg_temp.did(9, i); o_stage := o_stages[i]; o_acc := 1 + (i - 1) % 12;
    insert into public.opportunities (id, org_id, name, account_id, contact_id, price_book_id, stage, win_probability, forecast, expected_close_date, lost_reason, needs, owner_id)
    values (o_id, v_org, 'Chiến dịch video ' || acc_name[o_acc], acc[o_acc], con[o_acc], pb[1 + i % 2], o_stage::public.opportunity_stage,
      case o_stage when 'needs_analysis' then 20 when 'presentation' then 40 when 'negotiation' then 70 when 'won' then 100 else 0 end,
      (case o_stage when 'won' then 'closed' when 'lost' then 'omitted' when 'negotiation' then 'best_case' else 'pipeline' end)::public.opportunity_forecast,
      v_today + (i * 6) - 30, case when o_stage = 'lost' then 'Khách chọn đơn vị khác có giá thấp hơn' end,
      'Cần bộ video phục vụ chiến dịch quý này', usr[1 + pg_temp.h('oo' || i, 3)]) on conflict (id) do nothing;
    for j in 1..(1 + i % 3) loop
      k := case when o_stages[i] = 'won' and j = 1 then 2 else 1 + (i + j * 2) % 8 end;
      insert into public.opportunity_products (id, org_id, opportunity_id, product_id, description, unit, unit_price, quantity, tax_percent)
      values (pg_temp.did(32, i * 10 + j), v_org, o_id, pr[k], prod_name[k], prod_unit[k], prod_price[k], 1 + (i + j) % 4, 8) on conflict (id) do nothing;
    end loop;
  end loop;
  -- Báo giá (chụp từ dòng sản phẩm) cho cơ hội 2..13
  for i in 2..13 loop
    o_id := pg_temp.did(9, i); q_id := pg_temp.did(10, i);
    v_status := case when o_stages[i] = 'won' then 'accepted' else q_status[1 + (i - 2) % 7] end;
    if not exists (select 1 from public.quotes where id = q_id) then
      v_no := app.next_no(v_org, 'quote');
      select coalesce(sum(round(unit_price * quantity * (1 + fee_percent / 100), 2)), 0), coalesce(sum(total), 0) into v_sub, v_tot from public.opportunity_products where opportunity_id = o_id;
      insert into public.quotes (id, org_id, code, opportunity_id, owner_id, version, status, expiry_date, subtotal, tax_amount, total, recipient_name, billing_address, accepted_at)
      values (q_id, v_org, 'BG' || lpad(v_no::text, 4, '0'), o_id, usr[1], 1, v_status::public.quote_status, v_today + 10 - i * 3, v_sub, v_tot - v_sub, v_tot,
        (select first_name || ' ' || last_name from public.contacts where id = con[1 + (i - 1) % 12]), 'TP.HCM', case when v_status = 'accepted' then now() - i * interval '2 days' end);
      insert into public.quote_items (id, org_id, quote_id, position, description, unit, quantity, unit_price, fee_percent, tax_percent, amount)
      select pg_temp.did(33, i * 10 + row_number() over (order by created_at, id)::int), v_org, q_id, row_number() over (order by created_at, id)::int, description, unit, quantity, unit_price, fee_percent, tax_percent, total
      from public.opportunity_products where opportunity_id = o_id;
    end if;
  end loop;
  -- Hợp đồng cho các cơ hội đã thắng (4, 7, 9, 12) + một hợp đồng chờ hiệu lực cho cơ hội 6
  for k in 1..5 loop
    i := (array[4, 7, 9, 12, 6])[k]; o_id := pg_temp.did(9, i); c_id := pg_temp.did(11, k);
    if not exists (select 1 from public.contracts where id = c_id) and exists (select 1 from public.quotes where id = pg_temp.did(10, i)) then
      select total into v_tot from public.quotes where id = pg_temp.did(10, i);
      v_no := app.next_no(v_org, 'contract');
      v_cs := (array['active','active','expired','active','pending'])[k];
      insert into public.contracts (id, org_id, code, opportunity_id, quote_id, status, effective_date, expiry_date, duration_months, initial_value, current_value,
        customer_signed_by, customer_signed_date, company_signed_by_id, company_signed_date, note)
      values (c_id, v_org, 'HD' || lpad(v_no::text, 4, '0'), o_id, case when i <> 6 then pg_temp.did(10, i) end, v_cs::public.contract_status,
        v_today - 70 + k * 12, v_today + (case when k = 3 then -5 else 60 + k * 20 end), 3, greatest(v_tot, 1), greatest(v_tot, 1),
        'Đại diện ' || acc_name[1 + (i - 1) % 12], v_today - 72 + k * 12, usr[1], v_today - 72 + k * 12, 'Thanh toán theo tiến độ nghiệm thu') ;
      update public.quotes set status = 'accepted' where id = pg_temp.did(10, i) and k < 5;
    end if;
  end loop;
  for k in 1..3 loop
    c_id := pg_temp.did(11, k);
    if exists (select 1 from public.contracts where id = c_id) and not exists (select 1 from public.orders where id = pg_temp.did(12, k)) then
      v_no := app.next_no(v_org, 'order');
      insert into public.orders (id, org_id, code, contract_id, owner_id, status, activated_at, total, billing_address)
      select pg_temp.did(12, k), v_org, 'DH' || lpad(v_no::text, 4, '0'), c_id, usr[1], 'active', now() - k * interval '20 days', current_value, 'TP.HCM' from public.contracts where id = c_id
      on conflict (id) do nothing;
    end if;
  end loop;

  -- ---------------- Dự án, thành viên, ngân sách, mốc -----------------
  for k in 1..5 loop
    p_id := pg_temp.did(13, k); proj := proj || p_id;
    if not exists (select 1 from public.projects where id = p_id) then
      v_no := app.next_no(v_org, 'project');
      c_id := pg_temp.did(11, k);
      v_ps := (array['in_progress','in_progress','completed','acceptance','planning'])[k];
      v_mgr := usr[(array[2, 3, 2, 3, 1])[k]];
      if k <= 4 and exists (select 1 from public.contracts where id = c_id) then
        select current_value into v_tot from public.contracts where id = c_id;
        insert into public.projects (id, org_id, code, name, kind, customer_id, opportunity_id, contract_id, stage, manager_id, start_date, end_date, description)
        select p_id, v_org, 'DA' || lpad(v_no::text, 4, '0'), o.name, 'client', o.account_id, o.id, c.id, v_ps::public.project_stage, v_mgr, v_today - 75 + k * 12, v_today + 20 + k * 15,
          'Dự án khách hàng thực hiện theo hợp đồng ' || c.code from public.contracts c join public.opportunities o on o.id = c.opportunity_id where c.id = c_id;
      else
        v_tot := 25000000;
        insert into public.projects (id, org_id, code, name, kind, stage, manager_id, start_date, end_date, description)
        values (p_id, v_org, 'DA' || lpad(v_no::text, 4, '0'), 'Series nội bộ: Hành trình hoang dã mùa 2', 'internal', 'planning', v_mgr, v_today - 5, v_today + 90, 'Dự án nội dung của kênh HANA, không thu phí khách hàng');
      end if;
      insert into public.project_budgets (project_id, org_id, contract_value, budget_cost) values (p_id, v_org, v_tot, round(v_tot * 0.55, -3));
      insert into public.project_members (org_id, project_id, user_id, role_label) values
        (v_org, p_id, v_mgr, 'Quản lý dự án'), (v_org, p_id, usr[3 + k % 3], 'Content'), (v_org, p_id, usr[7 + k % 3], 'Editor') on conflict do nothing;
      insert into public.project_members (org_id, project_id, user_id, role_label) values (v_org, p_id, usr[1 + k % 3], 'Giám sát') on conflict do nothing;
      -- mốc thanh toán: 50% tạm ứng đã thu, 50% còn lại theo tiến độ dự án
      insert into public.project_milestones (id, org_id, project_id, name, amount, due_date, acceptance, accepted_at, payment, invoice_no, paid_at, sort_order) values
        (pg_temp.did(14, k * 10 + 1), v_org, p_id, 'Tạm ứng 50% khi ký hợp đồng', round(v_tot * 0.5, 0), v_today - 70 + k * 12, 'accepted', now() - (70 - k * 12) * interval '1 day', 'paid', 'HDDT-D' || k || '1', now() - (65 - k * 12) * interval '1 day', 0),
        (pg_temp.did(14, k * 10 + 2), v_org, p_id, 'Thanh toán 50% khi nghiệm thu', v_tot - round(v_tot * 0.5, 0), v_today + 20 + k * 15,
          case when v_ps in ('completed', 'acceptance') then 'accepted' else 'pending' end, case when v_ps in ('completed', 'acceptance') then now() - interval '6 days' end,
          case v_ps when 'completed' then 'paid' when 'acceptance' then 'invoiced' else 'unpaid' end, case when v_ps in ('completed', 'acceptance') then 'HDDT-D' || k || '2' end,
          case when v_ps = 'completed' then now() - interval '2 days' end, 1) on conflict (id) do nothing;
    end if;
  end loop;

  -- ---------------- Video (36) + hạng mục + lịch sử + trao đổi -----------------
  for i in 1..36 loop
    v_id := pg_temp.did(3, i);
    if exists (select 1 from public.videos where id = v_id) then continue; end if;
    -- số thứ tự mã video: lớn hơn cả bộ đếm lẫn mã lớn nhất đang có (an toàn khi dữ liệu cũ nhập tay mã)
    select greatest((select last_video_no from public.org_counters where org_id = v_org), coalesce((select max(nullif(regexp_replace(code, '\D', '', 'g'), '')::int) from public.videos where org_id = v_org), 0)) + 1 into v_no;
    update public.org_counters set last_video_no = v_no where org_id = v_org;
    v_st := v_stage[1 + (i - 1) % 20];
    v_rep := v_today - case when v_st in ('published', 'cancelled') then (i * 3) % 55 else (i * 3) % 12 end;
    v_own := usr[4 + i % 3]; v_ed := usr[7 + i % 3];
    v_hand := case when v_st in ('handover') then 'pending' when v_st in ('editing', 'review', 'ready', 'published', 'on_hold') then 'received' end;
    v_prog := case v_st when 'editing' then 20 + pg_temp.h('pg' || i, 60) when 'review' then 100 when 'ready' then 100 when 'published' then 100 when 'on_hold' then 35 else 0 end;
    insert into public.videos (id, org_id, code, title, brief, channel_id, priority, stage, stage_before_hold, report_date, due_date, content_owner_id, resource_url, content_note,
        editor_id, handover_status, handover_submitted_at, handover_confirmed_at, editor_note, supplement_count, edit_progress, draft_url, review_note, revision_count,
        approved_by, approved_at, published_url, published_at, hold_reason, created_by)
    values (v_id, v_org, 'D' || lpad(v_no::text, 4, '0'), v_title[1 + (i - 1) % 20] || case when i > 20 then ' (phần 2)' else '' end,
      'Video thuộc loạt phim động vật hoang dã, tập ' || i, ch[1 + i % 3], (array['low','medium','medium','high','urgent'])[1 + i % 5]::public.video_priority, v_st::public.video_stage,
      case when v_st = 'on_hold' then 'editing'::public.video_stage end, v_rep, v_rep + 14, v_own,
      case when v_st <> 'idea' then 'https://drive.google.com/drive/folders/DEMO-' || i end, case when i % 4 = 0 then 'Ưu tiên cảnh săn mồi cận cảnh' end,
      case when v_st not in ('idea', 'preparing') then v_ed end, v_hand::public.handover_status,
      case when v_hand is not null then (v_rep + 1)::timestamptz end, case when v_hand = 'received' then (v_rep + 2)::timestamptz end,
      case when i % 6 = 0 and v_hand = 'received' then 'Bổ sung thêm cảnh chạy rượt đuổi' end, case when i % 6 = 0 and v_hand = 'received' then 1 else 0 end, v_prog,
      case when v_st in ('review', 'ready', 'published') then 'https://drive.google.com/file/d/DEMO-DRAFT-' || i end,
      case when v_st = 'review' and i % 2 = 0 then 'Chỉnh nhạc nền nhỏ hơn ở đoạn đầu' end, case when v_st in ('ready', 'published') and i % 3 = 0 then 1 else 0 end,
      case when v_st in ('ready', 'published') then usr[1] end, case when v_st in ('ready', 'published') then (v_rep + 5)::timestamptz end,
      case when v_st = 'published' then 'https://www.youtube.com/watch?v=DEMO' || i end, case when v_st = 'published' then least(v_rep + 7, v_today)::timestamptz end,
      case when v_st = 'on_hold' then 'Chờ khách xác nhận kịch bản' end, usr[1]);
    insert into public.video_items (org_id, video_id, kind, status, updated_by)
    select v_org, v_id, kd, (case when v_st in ('handover', 'editing', 'review', 'ready', 'published', 'on_hold') then 'done'
      else (array['todo', 'doing', 'done'])[1 + pg_temp.h(kd || i, 3)] end)::public.item_status, v_own
    from unnest(array['real_footage', 'ai_video', 'script_vo', 'edit_map']) kd;
    insert into public.video_events (org_id, video_id, actor_id, event_type, from_stage, to_stage, note, created_at)
    values (v_org, v_id, usr[1], 'created', null, 'idea', null, v_rep::timestamptz);
    if v_hand is not null then
      insert into public.video_events (org_id, video_id, actor_id, event_type, from_stage, to_stage, created_at) values (v_org, v_id, v_own, 'handover_submit', 'preparing', 'handover', (v_rep + 1)::timestamptz);
    end if;
    if v_hand = 'received' then
      insert into public.video_events (org_id, video_id, actor_id, event_type, from_stage, to_stage, created_at) values (v_org, v_id, v_ed, 'handover_received', 'handover', 'editing', (v_rep + 2)::timestamptz);
    end if;
    if v_st = 'published' then
      insert into public.video_events (org_id, video_id, actor_id, event_type, from_stage, to_stage, created_at) values (v_org, v_id, usr[1], 'published', 'ready', 'published', least(v_rep + 7, v_today)::timestamptz);
    end if;
    if i % 3 = 0 then
      insert into public.video_comments (org_id, video_id, author_id, body, created_at) values
        (v_org, v_id, v_own, 'Em đã gửi đủ tài nguyên, anh chị kiểm tra giúp em nhé.', (v_rep + 1)::timestamptz + interval '3 hours'),
        (v_org, v_id, usr[2], 'Đã nhận. Phần mở đầu cần thêm cảnh toàn cảnh để tạo không khí.', (v_rep + 1)::timestamptz + interval '5 hours');
    end if;
  end loop;
  -- ---------------- Video BelAZ: đang dựng 65%, hạn thứ Sáu — dùng để thử Bảng công việc -----------------
  v_id := pg_temp.did(3, 37);
  if not exists (select 1 from public.videos where id = v_id) then
    select greatest((select last_video_no from public.org_counters where org_id = v_org), coalesce((select max(nullif(regexp_replace(code, '\D', '', 'g'), '')::int) from public.videos where org_id = v_org), 0)) + 1 into v_no;
    update public.org_counters set last_video_no = v_no where org_id = v_org;
    insert into public.videos (id, org_id, code, title, brief, channel_id, priority, stage, report_date, due_date, content_owner_id, resource_url, content_note,
        editor_id, handover_status, handover_submitted_at, handover_confirmed_at, edit_progress, draft_url, created_by)
    values (v_id, v_org, 'D' || lpad(v_no::text, 4, '0'), 'BelAZ', 'Xe tải mỏ BelAZ 75710 — phim giới thiệu thông số và cảnh vận hành', ch[1], 'high', 'editing', v_today - 4,
      v_today + ((5 - extract(isodow from v_today)::int + 7) % 7), usr[4], 'https://drive.google.com/drive/folders/DEMO-BELAZ', 'Ưu tiên cảnh xe đổ tải',
      usr[7], 'received', (v_today - 3)::timestamptz, (v_today - 2)::timestamptz, 65, 'https://drive.google.com/file/d/DEMO-DRAFT-BELAZ', usr[1]);
    insert into public.video_items (org_id, video_id, kind, status, updated_by)
    select v_org, v_id, kd, 'done', usr[4] from unnest(array['real_footage', 'ai_video', 'script_vo', 'edit_map']) kd;
    insert into public.video_events (org_id, video_id, actor_id, event_type, from_stage, to_stage, created_at) values
      (v_org, v_id, usr[1], 'created', null, 'idea', (v_today - 4)::timestamptz),
      (v_org, v_id, usr[4], 'handover_submit', 'preparing', 'handover', (v_today - 3)::timestamptz),
      (v_org, v_id, usr[7], 'handover_received', 'handover', 'editing', (v_today - 2)::timestamptz);
  end if;
  -- ---------------- Nhóm công việc: xếp đầu việc của video demo vào nhóm -----------------
  insert into public.task_groups (id, org_id, name, sort_order, created_by) values
    (pg_temp.did(31, 1), v_org, 'Content & kịch bản', 1, usr[1]),
    (pg_temp.did(31, 2), v_org, 'Dựng & hậu kỳ', 2, usr[1]),
    (pg_temp.did(31, 3), v_org, 'Quản lý giao việc', 3, usr[1])
  on conflict (id) do nothing;
  update public.tasks set group_id = case kind when 'content' then pg_temp.did(31, 1) else pg_temp.did(31, 2) end
    where video_id::text like 'dede%' and group_id is null;
  update public.tasks set group_id = pg_temp.did(31, 3) where group_id is null and video_id is null and id::text like 'dede%';

  for i in 1..36 loop
    if i % 4 = 0 then update public.videos set project_id = proj[1 + (i / 4) % 4] where id = pg_temp.did(3, i) and project_id is null; end if;
  end loop;

  -- ---------------- Thu / chi / tạm ứng -----------------
  for k in 1..4 loop
    for j in 1..2 loop
      if exists (select 1 from public.project_milestones where id = pg_temp.did(14, k * 10 + j) and payment = 'paid') then
        insert into public.incomes (id, org_id, occurred_on, project_id, source_id, milestone_id, amount, description, invoice_no, payment_method, created_by)
        select pg_temp.did(15, k * 10 + j), v_org, (paid_at)::date, project_id, pg_temp.lk('income_sources', v_org, 'Sản xuất video theo đơn hàng'), id, amount, 'Thu ' || lower(name), invoice_no, 'Chuyển khoản', usr[10]
        from public.project_milestones where id = pg_temp.did(14, k * 10 + j) on conflict (id) do nothing;
      end if;
    end loop;
  end loop;
  for i in 0..5 loop
    for j in 1..2 loop
      insert into public.incomes (id, org_id, occurred_on, channel_id, source_id, amount, description, payment_method, created_by) values
        (pg_temp.did(15, 100 + i * 2 + j), v_org, (date_trunc('month', v_today) - i * interval '1 month' + interval '14 days')::date, ch[j], pg_temp.lk('income_sources', v_org, 'YouTube AdSense'),
         8000000 + pg_temp.h('ad' || i || j, 22000000), 'Doanh thu AdSense tháng ' || to_char(date_trunc('month', v_today) - i * interval '1 month', 'MM/YYYY') || ' – kênh ' || j, 'Chuyển khoản', usr[10])
      on conflict (id) do nothing;
    end loop;
  end loop;
  for i in 1..4 loop
    insert into public.incomes (id, org_id, occurred_on, source_id, amount, description, invoice_no, payment_method, created_by) values
      (pg_temp.did(15, 200 + i), v_org, v_today - i * 17, pg_temp.lk('income_sources', v_org, 'Tài trợ / hợp tác thương hiệu'), 15000000 + i * 5000000,
       'Tài trợ video ' || acc_name[1 + i], 'TT-' || lpad(i::text, 3, '0'), 'Chuyển khoản', usr[10]) on conflict (id) do nothing;
  end loop;
  for i in 1..46 loop
    v_status := (array['draft','submitted','paid','approved','paid','rejected'])[1 + i % 6];
    insert into public.expenses (id, org_id, occurred_on, project_id, category_id, payee_type, payee_name, amount, due_date, description, approval, requested_by, approved_by, approved_at,
        reject_reason, payment, paid_on, paid_by, payment_method)
    values (pg_temp.did(16, i), v_org, v_today - ((i * 2) % 80), case when i % 3 <> 0 then proj[1 + i % 4] end,
      pg_temp.lk('expense_categories', v_org, (array['Thù lao cộng tác viên','Công cụ AI / phần mềm','Thiết bị / thuê thiết bị','Di chuyển / ăn ở','Giọng đọc / thu âm','Bản quyền nhạc / footage','Marketing / quảng cáo','Văn phòng / hành chính','Khác'])[1 + i % 9]),
      (array['vendor','vendor','freelancer','employee','other'])[1 + i % 5]::public.payee_type, (array['Phòng thu Âm Sắc','Dịch vụ AI Vision','Thuê máy quay Hải Long','Taxi Mai Linh','Nhạc bản quyền SoundHub','Văn phòng phẩm Hồng Hà'])[1 + i % 6],
      300000 + pg_temp.h('ex' || i, 3500000), v_today - ((i * 2) % 80) + 15, (array['Thu giọng đọc','Gói tạo cảnh AI tháng này','Thuê thiết bị quay ngoại cảnh','Di chuyển quay phim','Mua bản quyền nhạc nền','Văn phòng phẩm'])[1 + i % 6],
      (case v_status when 'draft' then 'draft' when 'submitted' then 'submitted' when 'rejected' then 'rejected' else 'approved' end)::public.approval_status, usr[4 + i % 6],
      case when v_status in ('paid', 'approved') then usr[10] end, case when v_status in ('paid', 'approved') then now() - (i % 20) * interval '1 day' end,
      case when v_status = 'rejected' then 'Thiếu chứng từ, vui lòng bổ sung hóa đơn' end,
      (case when v_status = 'paid' then 'paid' else 'unpaid' end)::public.expense_payment, case when v_status = 'paid' then v_today - ((i * 2) % 80) + 3 end, case when v_status = 'paid' then usr[10] end,
      case when v_status = 'paid' then 'Chuyển khoản' end) on conflict (id) do nothing;
  end loop;
  for i in 1..6 loop
    v_status := (array['requested','approved','disbursed','settled','rejected','disbursed'])[i];
    insert into public.advances (id, org_id, user_id, project_id, amount, purpose, status, approved_by, approved_at, reject_reason, disbursed_on, disbursed_by, settled_on, settled_amount, refund_amount)
    values (pg_temp.did(17, i), v_org, usr[4 + i], proj[1 + i % 4], 2000000 + i * 1000000, (array['Đi quay ngoại cảnh Đà Lạt','Thuê địa điểm quay','Mua đạo cụ','Di chuyển và ăn ở đoàn quay','Thuê flycam','Thu âm tại phòng thu'])[i],
      v_status::public.advance_status, case when v_status <> 'requested' then usr[10] end, case when v_status <> 'requested' then now() - i * interval '3 days' end,
      case when v_status = 'rejected' then 'Dự án chưa duyệt ngân sách ngoại cảnh' end, case when v_status in ('disbursed', 'settled') then v_today - i * 5 end,
      case when v_status in ('disbursed', 'settled') then usr[10] end, case when v_status = 'settled' then v_today - 2 end,
      case when v_status = 'settled' then 3500000 else 0 end, case when v_status = 'settled' then 500000 else 0 end) on conflict (id) do nothing;
  end loop;

  -- ---------------- Cộng tác viên -----------------
  for i in 1..6 loop
    insert into public.freelancers (id, org_id, user_id, full_name, phones, emails, skills, rate_note, note) values
      (pg_temp.did(18, i), v_org, case when i <= 2 then usr[11 + i] end, fl_name[i], array['09' || lpad((10000000 + pg_temp.h('fp' || i, 89999999))::text, 8, '0')], array['ctv' || i || '@demo.vn'],
       string_to_array(fl_skill[i], ','), (array['300k / thumbnail','150k / phút lồng tiếng','2 triệu / video dựng','500k / kịch bản','1,5 triệu / motion','Theo ngày: 1,2 triệu'])[i], 'Hợp tác ổn định từ đầu năm') on conflict (id) do nothing;
    insert into public.freelancer_payment_info (freelancer_id, org_id, bank_name, account_no, account_name, tax_code) values
      (pg_temp.did(18, i), v_org, (array['Vietcombank','Techcombank','MB Bank','ACB','BIDV','VPBank'])[i], '00' || lpad((1000000 + pg_temp.h('fb' || i, 8999999))::text, 8, '0'), upper(fl_name[i]), null) on conflict do nothing;
    fl := fl || pg_temp.did(18, i);
  end loop;
  for i in 1..14 loop
    v_status := (array['assigned','accepted','delivered','approved','approved','declined','cancelled','approved','accepted','delivered','approved','assigned','approved','accepted'])[i];
    v_exp := null;
    if v_status = 'approved' then
      v_exp := pg_temp.did(16, 100 + i);
      insert into public.expenses (id, org_id, occurred_on, project_id, category_id, payee_type, payee_name, amount, description, approval, requested_by, approved_by, approved_at, payment, paid_on, paid_by, payment_method)
      values (v_exp, v_org, v_today - i * 4, proj[1 + i % 4], pg_temp.lk('expense_categories', v_org, 'Thù lao cộng tác viên'), 'freelancer', fl_name[1 + i % 6], 600000 + i * 150000,
        'Thù lao đầu việc cộng tác viên #' || i, 'approved', usr[2], usr[10], now() - i * interval '2 days', (case when i % 2 = 0 then 'paid' else 'unpaid' end)::public.expense_payment,
        case when i % 2 = 0 then v_today - i * 3 end, case when i % 2 = 0 then usr[10] end, case when i % 2 = 0 then 'Chuyển khoản' end) on conflict (id) do nothing;
    end if;
    insert into public.freelance_assignments (id, org_id, freelancer_id, project_id, context, title, description, due_date, fee, status, delivered_url, delivered_at, review_note, reviewed_by, approved_at,
        expense_id, payment, paid_on, created_by)
    values (pg_temp.did(19, i), v_org, fl[1 + i % 6], proj[1 + i % 4], 'Dự án demo ' || (1 + i % 4),
      (array['Thiết kế 4 thumbnail','Lồng tiếng tập 12','Dựng teaser 30 giây','Viết kịch bản tập mới','Motion graphics mở đầu','Quay cảnh ngoại cảnh'])[1 + i % 6] || ' #' || i,
      'Theo brief đính kèm trong dự án', v_today + 10 - i * 2, 600000 + i * 150000, v_status::public.assignment_status,
      case when v_status in ('delivered', 'approved') then 'https://drive.google.com/file/d/DEMO-CTV-' || i end, case when v_status in ('delivered', 'approved') then now() - i * interval '2 days' end,
      case when v_status = 'declined' then 'Em đang kẹt lịch tuần này' end, case when v_status = 'approved' then usr[2] end, case when v_status = 'approved' then now() - i * interval '2 days' end,
      v_exp, case when v_status = 'approved' and i % 2 = 0 then 'paid' else 'unpaid' end, case when v_status = 'approved' and i % 2 = 0 then v_today - i * 3 end, usr[2]) on conflict (id) do nothing;
  end loop;

  -- ---------------- Công việc -----------------
  for i in 1..20 loop
    insert into public.tasks (id, org_id, title, task_type, status, priority, scheduled_at, remind_before_minutes, reminder_at, content, related_type, related_id, created_by)
    values (pg_temp.did(20, i), v_org, (array['Gọi tư vấn gói quản lý kênh','Gửi báo giá cho khách','Họp duyệt kịch bản tuần','Kiểm tra bản dựng video','Hẹn gặp khách tại văn phòng','Gửi hợp đồng bản cứng','Nhắc thanh toán đợt 2','Chốt lịch quay ngoại cảnh','Xem lại thumbnail','Cập nhật báo cáo tháng'])[1 + i % 10],
      (array['to_do','call','email','meeting','appointment','visit','other'])[1 + i % 7]::public.task_type, (array['not_started','in_progress','completed','deferred','not_started','completed'])[1 + i % 6]::public.task_status,
      (array['low','normal','normal','high','urgent'])[1 + i % 5]::public.task_priority, now() + (i - 8) * interval '1 day', 30, now() + (i - 8) * interval '1 day' - interval '30 minutes',
      'Công việc mẫu cho bản demo', (array['lead','account','opportunity','project','video'])[1 + i % 5],
      case i % 5 when 0 then pg_temp.did(6, 1 + i % 20) when 1 then acc[1 + i % 15] when 2 then pg_temp.did(9, 1 + i % 14) when 3 then proj[1 + i % 5] else pg_temp.did(3, 1 + i % 36) end, usr[1 + i % 3]) on conflict (id) do nothing;
    insert into public.task_assignees (org_id, task_id, user_id) values (v_org, pg_temp.did(20, i), usr[1 + i % 11]) on conflict do nothing;
    if i % 3 = 0 then insert into public.task_assignees (org_id, task_id, user_id) values (v_org, pg_temp.did(20, i), usr[1 + (i + 4) % 11]) on conflict do nothing; end if;
  end loop;

  -- ---------------- Lương: hồ sơ, phụ cấp, chấm công, thưởng, kỳ lương -----------------
  for i in 1..11 loop
    v_sal := (array[30000000, 18000000, 18000000, 12000000, 12000000, 12500000, 11000000, 11000000, 11500000, 13000000, 12000000])[i];
    insert into public.salary_profiles (user_id, org_id, base_salary, bank_name, account_no, account_name) values
      (usr[i], v_org, v_sal, (array['Vietcombank','Techcombank','MB Bank','ACB'])[1 + i % 4], '19' || lpad((10000000 + pg_temp.h('sa' || i, 89999999))::text, 8, '0'), upper(u_name[i])) on conflict do nothing;
    if i <= 3 or i = 10 then insert into public.salary_allowances (id, org_id, user_id, name, amount) values (pg_temp.did(34, i), v_org, usr[i], 'Phụ cấp trách nhiệm', 2000000 + i * 500000) on conflict (id) do nothing; end if;
    insert into public.salary_allowances (id, org_id, user_id, name, amount) values (pg_temp.did(34, 20 + i), v_org, usr[i], 'Phụ cấp ăn trưa', 730000) on conflict (id) do nothing;
  end loop;
  insert into public.attendance_records (org_id, user_id, work_date, status, check_in, check_out, note)
  select v_org, usr[uu], dd::date,
    (case when (extract(day from dd)::int * 7 + uu * 3) % 29 = 0 then 'absent' when (extract(day from dd)::int * 5 + uu) % 17 = 0 then 'leave_paid' when (extract(day from dd)::int + uu * 2) % 13 = 0 then 'half' else 'present' end)::public.attendance_status,
    ((dd::date::timestamp + interval '8 hours' + ((uu * 7 + extract(day from dd)::int * 3) % 50) * interval '1 minute') at time zone v_tz),
    ((dd::date::timestamp + interval '17 hours 30 minutes' + ((uu * 11 + extract(day from dd)::int) % 40) * interval '1 minute') at time zone v_tz),
    null
  from generate_series(1, 11) uu, generate_series(date_trunc('month', v_today - interval '2 months')::date, v_today, interval '1 day') dd
  where extract(isodow from dd) <= 5 on conflict (user_id, work_date) do nothing;
  update public.attendance_records set check_in = null, check_out = null where user_id = any(usr) and status in ('absent', 'leave_paid');
  update public.attendance_records set check_out = null where user_id = any(usr) and work_date = v_today;

  -- Thưởng theo dự án
  for i in 1..5 loop
    insert into public.project_bonuses (id, org_id, project_id, user_id, month_date, amount, reason, status, requested_by, decided_by, decided_at, reject_reason) values
      (pg_temp.did(23, i), v_org, proj[1 + i % 4], usr[3 + i], (date_trunc('month', v_today) - interval '1 month')::date, 1000000 + i * 500000, 'Hoàn thành dự án trước hạn',
       (case when i = 5 then 'requested' else 'approved' end)::public.bonus_status, usr[2], case when i < 5 then usr[10] end, case when i < 5 then now() - interval '9 days' end, null) on conflict (id) do nothing;
  end loop;

  -- Hai kỳ lương gần nhất
  for n in 1..2 loop
    d := (date_trunc('month', v_today) - (3 - n) * interval '1 month')::date; v_y := extract(year from d); v_mo := extract(month from d);
    v_from := d; v_to := (d + interval '1 month - 1 day')::date; v_status_p := case n when 1 then 'paid' else 'approved' end;
    insert into public.payroll_periods (id, org_id, year, month, status, standard_days, insurance_rate, created_by, checked_by, checked_at, approved_by, approved_at, paid_by, paid_on)
    values (pg_temp.did(21, n), v_org, v_y, v_mo, v_status_p::public.payroll_status, 26, 10.5, usr[11], usr[11], v_to::timestamptz, usr[10], (v_to + 2)::timestamptz,
      case n when 1 then usr[10] end, case n when 1 then v_to + 5 end) on conflict do nothing;
    if exists (select 1 from public.payroll_periods where id = pg_temp.did(21, n)) then
      for i in 1..11 loop
        v_line := pg_temp.did(22, n * 100 + i);
        select coalesce(sum(case status when 'present' then 1 when 'half' then 0.5 when 'leave_paid' then 1 when 'holiday' then 1 else 0 end), 0) into v_worked
          from public.attendance_records where user_id = usr[i] and work_date between v_from and v_to;
        select base_salary into v_sal from public.salary_profiles where user_id = usr[i];
        v_worked := least(v_worked, 26);
        insert into public.payroll_lines (id, org_id, period_id, user_id, base_salary, worked_days, base_pay) values (v_line, v_org, pg_temp.did(21, n), usr[i], v_sal, v_worked, round(v_sal * v_worked / 26, 2)) on conflict (id) do nothing;
        if exists (select 1 from public.payroll_items where line_id = v_line) then continue; end if;
        insert into public.payroll_items (org_id, line_id, kind, name, amount, is_manual, bonus_id)
          select v_org, v_line, 'allowance', name, amount, false, null from public.salary_allowances where user_id = usr[i] and is_active;
        insert into public.payroll_items (org_id, line_id, kind, name, amount) values (v_org, v_line, 'insurance', 'Bảo hiểm (10.5%)', round(v_sal * 0.105, 2));
        if n = 2 then
          insert into public.payroll_items (org_id, line_id, kind, name, amount, bonus_id)
            select v_org, v_line, 'bonus', 'Thưởng dự án ' || p.code, b.amount, b.id from public.project_bonuses b join public.projects p on p.id = b.project_id
            where b.user_id = usr[i] and b.status = 'approved' and b.month_date = (date_trunc('month', v_today) - interval '1 month')::date;
        end if;
        if v_sal >= 18000000 then insert into public.payroll_items (org_id, line_id, kind, name, amount, is_manual) values (v_org, v_line, 'tax', 'Thuế TNCN (nhập tay)', round(v_sal * 0.03, 0), true); end if;
        if i % 5 = 0 then insert into public.payroll_items (org_id, line_id, kind, name, amount, is_manual) values (v_org, v_line, 'deduction', 'Tạm ứng trừ lương', 500000, true); end if;
        perform app.recalc_line(v_line);
      end loop;
    end if;
  end loop;

  -- ---------------- Ghi chú trên bản ghi + lịch sử hoạt động -----------------
  for i in 1..36 loop
    n := (array[6, 4, 5, 9, 13])[1 + i % 5];
    insert into public.crm_notes (id, org_id, entity_type, entity_id, body, pinned, created_by, created_at) values
      (pg_temp.did(35, i), v_org, (array['lead', 'account', 'contact', 'opportunity', 'project'])[1 + i % 5],
       case i % 5 when 0 then pg_temp.did(6, 1 + i % 24) when 1 then acc[1 + i % 15] when 2 then con[1 + i % 24] when 3 then pg_temp.did(9, 1 + i % 14) else proj[1 + i % 5] end,
       (array['Khách hẹn gặp trực tiếp tuần sau, chuẩn bị bản demo video mẫu.','Đã gửi báo giá qua email, chờ phản hồi.','Khách quan tâm gói quản lý kênh theo tháng, cần thêm case study.','Liên hệ lần 2: khách yêu cầu giảm 5% nếu ký trọn gói 6 tháng.','Đã thống nhất kịch bản, bắt đầu quay từ thứ Hai.','Cần xuất hóa đơn trước ngày 25 hằng tháng.'])[1 + i % 6],
       i % 9 = 0, usr[1 + i % 3], now() - (i % 20) * interval '1 day' - (i % 7) * interval '3 hours') on conflict (id) do nothing;
  end loop;
  if not exists (select 1 from public.audit_logs where action = 'opportunity.stage' and details->>'demo' = 'true') then
    for i in 1..14 loop
      insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, details, created_at) values
        (v_org, usr[1 + i % 3], 'opportunity.stage', 'opportunity', pg_temp.did(9, i), jsonb_build_object('from', 'needs_analysis', 'to', case when o_stages[i] = 'lost' then 'lost' else 'presentation' end, 'demo', true), now() - (20 + i) * interval '1 day'),
        (v_org, usr[1 + i % 3], 'opportunity.stage', 'opportunity', pg_temp.did(9, i), jsonb_build_object('from', 'presentation', 'to', case when o_stages[i] in ('negotiation', 'won') then 'negotiation' else 'presentation' end, 'demo', true), now() - (10 + i) * interval '1 day');
    end loop;
    for i in 2..13 loop
      insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, details, created_at) values
        (v_org, usr[2], 'quote.create', 'quote', pg_temp.did(10, i), jsonb_build_object('code', (select code from public.quotes where id = pg_temp.did(10, i)), 'demo', true), now() - (8 + i) * interval '1 day');
    end loop;
    for k in 1..5 loop
      insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, details, created_at) values
        (v_org, usr[1], 'contract.status', 'contract', pg_temp.did(11, k), jsonb_build_object('from', 'pending', 'to', 'active', 'demo', true), now() - (60 - k * 10) * interval '1 day');
    end loop;
  end if;

  -- ---------------- Nâng cấp Dự án / Thu chi: tiến độ, rủi ro, quản lý phụ, tài liệu, chứng từ, kỳ tài chính, góc nhìn -----------------
  for k in 1..5 loop
    p_id := pg_temp.did(13, k);
    update public.projects set progress = (array[45, 70, 100, 90, 10])[k], risk_level = (array['medium', 'low', 'low', 'high', 'low'])[k]::public.risk_level,
      risk_note = case k when 1 then 'Khách chậm duyệt kịch bản tập 2' when 4 then 'Mốc nghiệm thu trễ so với kế hoạch' end,
      payment_terms = 'Chuyển khoản 2 đợt: 50% tạm ứng, 50% sau nghiệm thu' where id = p_id;
    insert into public.project_managers (org_id, project_id, user_id) values (v_org, p_id, usr[1]) on conflict do nothing;
    insert into public.project_files (id, org_id, project_id, kind, name, mime, size_bytes, uploaded_by) values
      (pg_temp.did(41, k * 10 + 1), v_org, p_id, 'plan', 'ke-hoach-san-xuat.txt', 'text/plain', 56, usr[2]),
      (pg_temp.did(41, k * 10 + 2), v_org, p_id, 'quote', 'bao-gia-da-duyet.txt', 'text/plain', 56, usr[2]) on conflict (id) do nothing;
    insert into public.project_file_blobs (file_id, content) values
      (pg_temp.did(41, k * 10 + 1), convert_to('Tài liệu demo — kế hoạch sản xuất, không phải tài liệu thật.', 'UTF8')),
      (pg_temp.did(41, k * 10 + 2), convert_to('Tài liệu demo — báo giá đã duyệt, không phải tài liệu thật.', 'UTF8')) on conflict do nothing;
  end loop;
  -- phòng ban / người phụ trách của chính giao dịch (báo cáo theo phòng ban dùng các cột này)
  update public.incomes set department_id = d_id[1], owner_id = usr[10] where id::text like 'dede%' and department_id is null;
  update public.expenses e set department_id = d_id[3 + (hashtext(e.id::text) & 1)] where e.id::text like 'dede%' and e.department_id is null;
  -- chứng từ: phiếu thu cho các khoản thu theo mốc, hóa đơn cho khoản chi đã duyệt (ba tệp cho một khoản thu để thử "một khoản, nhiều chứng từ")
  for k in 1..4 loop
    for j in 1..2 loop
      if exists (select 1 from public.incomes where id = pg_temp.did(15, k * 10 + j)) then
        insert into public.finance_files (id, org_id, kind, ref_id, name, mime, size_bytes, uploaded_by)
        values (pg_temp.did(42, k * 10 + j), v_org, 'income', pg_temp.did(15, k * 10 + j), 'phieu-thu-' || k || j || '.txt', 'text/plain', 52, usr[10]) on conflict (id) do nothing;
        insert into public.finance_file_blobs (file_id, content) values (pg_temp.did(42, k * 10 + j), convert_to('Chứng từ demo — phiếu thu, không phải chứng từ thật.', 'UTF8')) on conflict do nothing;
      end if;
    end loop;
  end loop;
  for i in 1..46 loop
    if i % 2 = 0 and exists (select 1 from public.expenses where id = pg_temp.did(16, i) and approval = 'approved') then
      insert into public.finance_files (id, org_id, kind, ref_id, name, mime, size_bytes, uploaded_by)
      values (pg_temp.did(42, 100 + i), v_org, 'expense', pg_temp.did(16, i), 'hoa-don-' || i || '.txt', 'text/plain', 52, usr[10]) on conflict (id) do nothing;
      insert into public.finance_file_blobs (file_id, content) values (pg_temp.did(42, 100 + i), convert_to('Chứng từ demo — hóa đơn, không phải chứng từ thật.', 'UTF8')) on conflict do nothing;
    end if;
  end loop;
  insert into public.finance_files (id, org_id, kind, ref_id, name, mime, size_bytes, uploaded_by)
  select pg_temp.did(42, 300 + g), v_org, 'income', pg_temp.did(15, 11), 'chung-tu-bo-sung-' || g || '.txt', 'text/plain', 52, usr[10]
  from generate_series(1, 2) g where exists (select 1 from public.incomes where id = pg_temp.did(15, 11)) on conflict (id) do nothing;
  insert into public.finance_file_blobs (file_id, content)
  select pg_temp.did(42, 300 + g), convert_to('Chứng từ demo — bổ sung, không phải chứng từ thật.', 'UTF8') from generate_series(1, 2) g
  where exists (select 1 from public.finance_files where id = pg_temp.did(42, 300 + g)) on conflict do nothing;
  -- kỳ tài chính: một kỳ có ghi chú, một kỳ đã chốt (snapshot tổng tại thời điểm chốt)
  insert into public.finance_periods (org_id, year, month, note)
  select v_org, extract(year from x.pd)::int, extract(month from x.pd)::int, 'Dữ liệu demo — đã đối chiếu sao kê ngân hàng tháng này'
  from (select (date_trunc('month', v_today) - interval '1 month')::date pd) x on conflict do nothing;
  insert into public.finance_periods (org_id, year, month, note, closed_at, closed_by, closed_income, closed_expense)
  select v_org, extract(year from x.pd)::int, extract(month from x.pd)::int, 'Dữ liệu demo — kỳ đã chốt', now(), usr[10],
    coalesce((select sum(amount) from public.incomes where org_id = v_org and status = 'confirmed' and date_trunc('month', occurred_on) = x.pd), 0),
    coalesce((select sum(amount) from public.expenses where org_id = v_org and deleted_at is null and approval = 'approved' and date_trunc('month', occurred_on) = x.pd), 0)
  from (select (date_trunc('month', v_today) - interval '2 months')::date pd) x on conflict do nothing;
  insert into public.finance_reminders (org_id, kind, ref_id) values (v_org, 'demo', pg_temp.did(14, 12)) on conflict do nothing;
  insert into public.saved_views (id, org_id, user_id, scope, name, params) values
    (pg_temp.did(44, 1), v_org, usr[1], 'project', 'Rủi ro cao', 'view=risk&sort=end'),
    (pg_temp.did(44, 2), v_org, usr[1], 'project', 'Đến hạn thu 7 ngày', 'view=pay7'),
    (pg_temp.did(44, 3), v_org, usr[10], 'finance', 'Thiếu chứng từ', 'tab=chung-tu&voucher=missing') on conflict do nothing;

  -- ---------------- Sản phẩm & Bảng giá: bảng mặc định, tệp, đề nghị đổi giá ở đủ trạng thái -----------------
  for i in 1..6 loop
    update public.products set default_price_book_id = pg_temp.did(7, 1) where id = pg_temp.did(8, i) and default_price_book_id is null;
  end loop;
  update public.price_books set requires_approval = true where id = pg_temp.did(7, 2);
  insert into public.product_files (id, org_id, product_id, kind, name, mime, size_bytes, uploaded_by) values
    (pg_temp.did(51, 1), v_org, pg_temp.did(8, 1), 'image', 'anh-san-pham.png', 'image/png', 68, usr[1]),
    (pg_temp.did(51, 2), v_org, pg_temp.did(8, 1), 'document', 'tai-lieu-ban-hang.txt', 'text/plain', 58, usr[1]) on conflict (id) do nothing;
  insert into public.product_file_blobs (file_id, content) values
    (pg_temp.did(51, 1), decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')),
    (pg_temp.did(51, 2), convert_to('Tài liệu bán hàng demo — không phải tài liệu thật.', 'UTF8')) on conflict do nothing;
  update public.products set image_file_id = pg_temp.did(51, 1) where id = pg_temp.did(8, 1) and image_file_id is null;
  for k in 1..6 loop
    insert into public.price_change_requests (id, org_id, code, price_book_id, reason, effective_date, status, requested_by, submitted_at, decided_by, decided_at, decision_note, applied_at, base_version)
    values (pg_temp.did(52, k), v_org, 'DNG-DEMO-' || k, pg_temp.did(7, 2), (array['Điều chỉnh giá theo chi phí sản xuất', 'Khuyến mãi đối tác quý mới', 'Thêm dịch vụ mới vào bảng', 'Tăng giá quản lý kênh', 'Giảm giá gói dựng hậu kỳ', 'Đề nghị nhầm bảng'])[k],
      v_today + (array[10, 20, 5, 15, -3, 7])[k], (array['draft', 'pending', 'changes_requested', 'approved', 'approved', 'cancelled'])[k], usr[2],
      case when k >= 2 then now() - k * interval '1 day' end, case when k in (3, 4, 5) then usr[1] end, case when k in (3, 4, 5) then now() - interval '1 day' end,
      case k when 3 then 'Chia nhỏ theo gói rồi gửi lại' when 4 then 'Đồng ý' when 5 then 'Đồng ý, áp dụng ngay' end, case when k = 5 then now() - interval '2 days' end, 1)
    on conflict (id) do nothing;
    insert into public.price_change_lines (id, org_id, request_id, product_id, is_new, old_unit_price, old_fee_percent, old_tax_percent, new_unit_price, new_fee_percent, new_tax_percent)
    select pg_temp.did(53, k * 10 + gs.jj), v_org, pg_temp.did(52, k), pg_temp.did(8, gs.jj + k % 3), false, round(prod_price[gs.jj + k % 3] * 0.9, -3), 0, 8, round(prod_price[gs.jj + k % 3] * (0.95 + gs.jj * 0.05), -3), 0, 8
    from generate_series(1, 2) as gs(jj) on conflict (id) do nothing;
    insert into public.price_change_events (org_id, request_id, actor_id, action, note, created_at)
    select v_org, pg_temp.did(52, k), usr[2], 'created', null, now() - (k + 2) * interval '1 day' where not exists (select 1 from public.price_change_events where request_id = pg_temp.did(52, k));
  end loop;
  insert into public.price_change_events (org_id, request_id, actor_id, action, note) select v_org, pg_temp.did(52, gs.kk), usr[2], 'submitted', null from generate_series(2, 5) as gs(kk)
    where not exists (select 1 from public.price_change_events where request_id = pg_temp.did(52, gs.kk) and action = 'submitted');
  insert into public.price_change_events (org_id, request_id, actor_id, action, note) select v_org, pg_temp.did(52, gs.kk), usr[1], (array['changes_requested', 'approved', 'approved'])[gs.kk - 2], 'Ý kiến demo' from generate_series(3, 5) as gs(kk)
    where not exists (select 1 from public.price_change_events where request_id = pg_temp.did(52, gs.kk) and action in ('approved', 'changes_requested'));

  -- ---------------- Thông báo, nhật ký -----------------
  if not exists (select 1 from public.audit_logs where action = 'demo.seed' and org_id = v_org) then
  for i in 1..13 loop
    insert into public.notifications (org_id, user_id, video_id, kind, message, link, read_at) values
      (v_org, usr[i], case when i <= 9 then pg_temp.did(3, i) end, 'demo', case when i <= 9 then 'Video của bạn đang chờ xử lý' else 'Bạn được giao một đầu việc mới' end,
       case when i > 9 then '/cong-tac-vien/viec/' || pg_temp.did(19, i - 5)::text end, case when i % 3 = 0 then now() - interval '1 day' end),
      (v_org, usr[i], null, 'demo', 'Chào mừng bạn đến với bản demo HANA Studio', '/', now());
  end loop;
  insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, details)
  select v_org, usr[1 + g % 3], 'demo.seed', 'organization', v_org, jsonb_build_object('note', 'Dữ liệu demo #' || g) from generate_series(1, 6) g;
  end if;

  -- ---------------- Khách hàng 360: vòng đời suy từ dữ liệu thật, phân khúc, khu vực, tương tác -----------------
  update public.accounts a set stage = case
      when exists (select 1 from public.projects p where p.customer_id = a.id and p.deleted_at is null and p.stage in ('planning', 'in_progress', 'acceptance')) then 'implementing'::public.account_stage
      when exists (select 1 from public.contracts c join public.opportunities o on o.id = c.opportunity_id where o.account_id = a.id and c.deleted_at is null and c.status in ('active', 'expired')) then 'signed'
      when exists (select 1 from public.opportunities o where o.account_id = a.id and o.deleted_at is null and o.stage = 'negotiation') then 'negotiating'
      when exists (select 1 from public.quotes q join public.opportunities o on o.id = q.opportunity_id where o.account_id = a.id and q.deleted_at is null and q.status in ('sent', 'accepted', 'approved')) then 'quoted'
      when exists (select 1 from public.opportunities o where o.account_id = a.id and o.deleted_at is null) then 'consulting'
      else a.stage end
    where a.org_id = v_org and a.type = 'customer' and a.stage = 'prospect' and a.id::text like 'dede%';
  update public.accounts a set
      segment = coalesce(a.segment, (array['enterprise', 'sme', 'sme', 'startup', 'government', 'individual'])[1 + (abs(hashtext(a.name)) % 6)]),
      province = coalesce(a.province, (array['Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng', 'Cần Thơ', 'Hải Phòng'])[1 + (abs(hashtext(a.name)) % 5)]),
      priority = (array['normal', 'high', 'normal', 'low'])[1 + (abs(hashtext(a.code)) % 4)],
      representative = coalesce(a.representative, 'Giám đốc ' || split_part(a.name, ' ', 1)),
      next_care_date = coalesce(a.next_care_date, (current_date + (abs(hashtext(a.code)) % 21) - 5)::date)
    where a.org_id = v_org and a.id::text like 'dede%';
  insert into public.account_activities (org_id, account_id, kind, summary, occurred_at, created_by)
  select v_org, a.id, (array['call', 'meeting', 'email', 'care'])[1 + (g + abs(hashtext(a.code))) % 4],
    (array['Gọi hỏi thăm tình hình sử dụng dịch vụ', 'Họp trao đổi kế hoạch quý tới', 'Gửi tài liệu giới thiệu dịch vụ mới', 'Chăm sóc định kỳ, nhắc lịch thanh toán'])[1 + (g + abs(hashtext(a.code))) % 4],
    now() - ((g * 9 + abs(hashtext(a.code)) % 40) || ' days')::interval, usr[1 + (abs(hashtext(a.code)) % 3)]
  from public.accounts a cross join generate_series(1, 3) g
  where a.org_id = v_org and a.id::text like 'dede%' and a.type = 'customer' and (abs(hashtext(a.code)) % 4) > 0 and g <= 1 + (abs(hashtext(a.code)) % 3)
    and not exists (select 1 from public.account_activities x where x.account_id = a.id);

  -- ---------------- Contact 360: trạng thái, quan hệ, Buying Committee, hỗ trợ, tệp, trùng lặp, gộp, cấu hình, automation -----------------
  insert into public.contacts (id, org_id, salutation, first_name, last_name, account_id, job_title, phones, emails, owner_id)
  values (pg_temp.did(5, 25), v_org, 'Anh', 'Đăng', 'Phạm Hải', pg_temp.did(4, 2), 'Giám đốc kinh doanh', array['0911555001'], array['hai.dang@khach2.demo.vn'], usr[2]),
         (pg_temp.did(5, 26), v_org, 'Anh', 'Đăng', 'Phạm Hải', pg_temp.did(4, 2), 'GĐ kinh doanh', array['0911555001'], array['hdang@khach2.demo.vn'], usr[2]),
         (pg_temp.did(5, 27), v_org, 'Chị', 'Hà', 'Nguyễn Thu', pg_temp.did(4, 3), 'Phó phòng', array['0911555777'], (select emails from public.contacts where id = pg_temp.did(5, 3)), usr[3]) on conflict (id) do nothing;
  update public.contacts set deleted_at = now(), status = 'archived', merged_into_id = pg_temp.did(5, 25) where id = pg_temp.did(5, 26) and deleted_at is null;
  insert into public.contact_merges (id, org_id, kept_id, merged_id, picks, moved, kept_before, merged_before, merged_by)
  select pg_temp.did(61, 1), v_org, pg_temp.did(5, 25), pg_temp.did(5, 26), '{"requested": {}, "diff": {}}'::jsonb, '{}'::jsonb, to_jsonb(kc), to_jsonb(mc), usr[1]
  from public.contacts kc, public.contacts mc where kc.id = pg_temp.did(5, 25) and mc.id = pg_temp.did(5, 26) on conflict (id) do nothing;
  update public.contacts c set
      department = (array['Marketing', 'Truyền thông', 'Ban giám đốc', 'Kinh doanh', 'Mua hàng'])[1 + (abs(hashtext(c.code)) % 5)],
      management_level = (array['executive', 'director', 'manager', 'lead', 'staff'])[1 + (abs(hashtext(c.code || 'm')) % 5)],
      preferred_channel = (array['phone', 'email', 'zalo', 'meeting'])[1 + (abs(hashtext(c.code || 'c')) % 4)],
      province = (array['Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng'])[1 + (abs(hashtext(c.code || 'p')) % 3)],
      source_id = (select ls.id from public.lead_sources ls where ls.org_id = v_org order by ls.id limit 1 offset (abs(hashtext(c.code)) % 3)),
      priority = (array['normal', 'high', 'normal', 'low'])[1 + (abs(hashtext(c.code || 'r')) % 4)],
      is_decision_maker = (abs(hashtext(c.code)) % 5 = 0), consent_status = (array['opted_in', 'unknown', 'opted_in'])[1 + (abs(hashtext(c.code || 'k')) % 3)],
      consent_source = 'Biểu mẫu đăng ký demo', next_care_date = current_date + (abs(hashtext(c.code)) % 20) - 4,
      status = case when exists (select 1 from public.opportunities o where o.contact_id = c.id) then 'interacting'::public.contact_status when abs(hashtext(c.code)) % 4 = 0 then 'caring' else 'verified' end
    where c.org_id = v_org and c.id::text like 'dede%' and c.deleted_at is null;
  insert into public.contact_labels (id, org_id, name, color) values (pg_temp.did(63, 1), v_org, 'Người ra quyết định', '#7a5ac8'), (pg_temp.did(63, 2), v_org, 'Đối tác truyền thông', '#2f8fb8'),
    (pg_temp.did(63, 3), v_org, 'VIP', '#e0a22a'), (pg_temp.did(63, 4), v_org, 'Cần xác minh', '#b4513f') on conflict (id) do nothing;
  insert into public.contact_label_links (org_id, contact_id, label_id)
  select v_org, pg_temp.did(5, gs.kk), pg_temp.did(63, 1 + gs.kk % 4) from generate_series(1, 24) as gs(kk) where gs.kk % 2 = 0 on conflict do nothing;
  insert into public.contact_affiliations (org_id, contact_id, account_id, job_title, department, started_on, is_current)
  select v_org, c.id, c.account_id, c.job_title, c.department, current_date - 200 - (abs(hashtext(c.code)) % 500), true from public.contacts c where c.org_id = v_org and c.id::text like 'dede%' and c.account_id is not null and c.deleted_at is null
    and not exists (select 1 from public.contact_affiliations x where x.contact_id = c.id and x.is_current);
  insert into public.contact_affiliations (org_id, contact_id, account_id, job_title, department, started_on, ended_on, is_current)
  select v_org, pg_temp.did(5, gs.kk), pg_temp.did(4, 13 + gs.kk % 3), 'Chuyên viên', 'Marketing', current_date - 900, current_date - 400, false from generate_series(1, 4) as gs(kk)
    where not exists (select 1 from public.contact_affiliations x where x.contact_id = pg_temp.did(5, gs.kk) and not x.is_current);
  insert into public.contact_relationships (id, org_id, from_contact_id, to_contact_id, kind, verified, source)
  select pg_temp.did(64, gs.kk), v_org, pg_temp.did(5, 12 + gs.kk), pg_temp.did(5, gs.kk), (array['reports_to', 'influences', 'referred_by'])[1 + gs.kk % 3], gs.kk % 2 = 0, case when gs.kk % 2 = 0 then 'Xác nhận trong buổi họp' end
  from generate_series(1, 11) as gs(kk) on conflict (id) do nothing;
  insert into public.opportunity_contacts (id, org_id, opportunity_id, contact_id, role, influence, verified, verification_source)
  select pg_temp.did(65, gs.kk * 10 + r.rr), v_org, pg_temp.did(9, gs.kk), pg_temp.did(5, case when r.rr = 1 then 1 + (gs.kk - 1) % 12 else 12 + (gs.kk - 1) % 12 + 1 end),
    (array['decision_maker', 'champion', 'technical_buyer'])[r.rr], (array['high', 'medium', 'low'])[r.rr], r.rr = 1, case when r.rr = 1 then 'Xác nhận bằng email' end
  from generate_series(1, 12) as gs(kk) cross join generate_series(1, 3) as r(rr) where exists (select 1 from public.opportunities o where o.id = pg_temp.did(9, gs.kk)) and (r.rr = 1 or gs.kk % 2 = 0)
    and exists (select 1 from public.contacts c where c.id = pg_temp.did(5, case when r.rr = 1 then 1 + (gs.kk - 1) % 12 else 12 + (gs.kk - 1) % 12 + 1 end)) on conflict (id) do nothing;
  insert into public.opportunity_contact_history (org_id, opportunity_id, contact_id, role, action, details, changed_by)
  select m.org_id, m.opportunity_id, m.contact_id, m.role, 'added', jsonb_build_object('verified', m.verified, 'demo', true), usr[1] from public.opportunity_contacts m where m.id::text like 'dede%'
    and not exists (select 1 from public.opportunity_contact_history h where h.contact_id = m.contact_id and h.opportunity_id = m.opportunity_id and h.role = m.role);
  insert into public.document_contacts (id, org_id, doc_type, doc_id, contact_id, role)
  select pg_temp.did(66, (row_number() over ())::int), v_org, 'contract', c.id, o.contact_id, 'signer' from public.contracts c join public.opportunities o on o.id = c.opportunity_id where c.id::text like 'dede%' and o.contact_id is not null on conflict (id) do nothing;
  insert into public.document_contacts (id, org_id, doc_type, doc_id, contact_id, role)
  select pg_temp.did(67, (row_number() over ())::int), v_org, 'quote', q.id, o.contact_id, 'quote_recipient' from public.quotes q join public.opportunities o on o.id = q.opportunity_id where q.id::text like 'dede%' and o.contact_id is not null on conflict (id) do nothing;
  insert into public.project_contacts (id, org_id, project_id, contact_id, role)
  select pg_temp.did(68, (row_number() over ())::int), v_org, p.id, o.contact_id, 'Đầu mối nghiệm thu' from public.projects p join public.opportunities o on o.id = p.opportunity_id where p.id::text like 'dede%' and o.contact_id is not null on conflict (id) do nothing;
  insert into public.support_tickets (id, org_id, code, account_id, contact_id, kind, subject, description, priority, status, assignee_id, due_at, first_response_at, resolved_at, resolution, satisfaction, created_by, created_at)
  select pg_temp.did(62, gs.kk), v_org, 'TKD' || lpad(gs.kk::text, 3, '0'), pg_temp.did(4, 1 + (gs.kk - 1) % 12), pg_temp.did(5, gs.kk), (array['support', 'complaint', 'feedback'])[1 + gs.kk % 3],
    (array['Không tải được bản dựng', 'Khiếu nại chậm tiến độ', 'Góp ý về chất lượng âm thanh', 'Cần thêm tài khoản xem', 'Hỏi về hóa đơn', 'Yêu cầu chỉnh sửa lần 3'])[gs.kk], 'Yêu cầu demo do khách gửi qua hotline',
    (array['normal', 'high', 'low', 'urgent', 'normal', 'high'])[gs.kk], (array['open', 'in_progress', 'resolved', 'closed', 'waiting', 'resolved'])[gs.kk], usr[2],
    now() + interval '6 hours', case when gs.kk <> 1 then now() - interval '1 day' end, case when gs.kk in (3, 4, 6) then now() - interval '12 hours' end,
    case when gs.kk in (3, 4, 6) then 'Đã xử lý và xác nhận với khách' end, case when gs.kk in (3, 4, 6) then 3 + gs.kk % 3 end, usr[1], now() - (gs.kk || ' days')::interval
  from generate_series(1, 6) as gs(kk) on conflict (id) do nothing;
  insert into public.crm_files (id, org_id, entity_type, entity_id, kind, name, mime, size_bytes, uploaded_by)
  select pg_temp.did(69, gs.kk), v_org, 'contact', pg_temp.did(5, gs.kk), (array['business_card', 'meeting_minutes', 'profile'])[gs.kk], (array['danh-thiep.pdf', 'bien-ban-hop.pdf', 'ho-so-nang-luc.pdf'])[gs.kk], 'application/pdf', 29, usr[1]
  from generate_series(1, 3) as gs(kk) on conflict (id) do nothing;
  insert into public.crm_file_blobs (file_id, content) select f.id, decode('JVBERi0xLjQKMSAwIG9iago8PD4+CmVuZG9iagoK', 'base64') from public.crm_files f where f.id::text like 'dede%' on conflict do nothing;
  insert into public.contact_dup_decisions (id, org_id, contact_a, contact_b, decision, note, decided_by)
  values (pg_temp.did(70, 1), v_org, least(pg_temp.did(5, 7), pg_temp.did(5, 19)), greatest(pg_temp.did(5, 7), pg_temp.did(5, 19)), 'not_duplicate', 'Hai người khác nhau cùng họ tên', usr[1]) on conflict (id) do nothing;
  insert into public.account_activities (org_id, account_id, contact_id, kind, summary, occurred_at, direction, result, created_by)
  select v_org, c.account_id, c.id, (array['call', 'meeting', 'email', 'message'])[1 + gs.kk % 4], (array['Gọi hỏi nhu cầu quý tới', 'Họp trao đổi kịch bản', 'Gửi báo giá điều chỉnh', 'Nhắn Zalo xác nhận lịch'])[1 + gs.kk % 4],
    now() - ((gs.kk * 4 + abs(hashtext(c.code)) % 25) || ' days')::interval, case when gs.kk % 2 = 0 then 'outbound' else 'inbound' end, (array['responded', 'positive', 'no_answer', 'neutral'])[1 + gs.kk % 4], usr[1 + gs.kk % 3]
  from public.contacts c cross join generate_series(1, 4) as gs(kk) where c.org_id = v_org and c.id::text like 'dede%' and c.deleted_at is null and abs(hashtext(c.code)) % 3 <> 0 and gs.kk <= 1 + abs(hashtext(c.code)) % 4
    and not exists (select 1 from public.account_activities x where x.contact_id = c.id and x.direction is not null);
  insert into public.contact_score_settings (org_id, updated_by) values (v_org, usr[1]) on conflict (org_id) do nothing;
  insert into public.automation_rules (org_id, kind, enabled, params, recipients, updated_by) values (v_org, 'uncared', true, '{"days": 30}'::jsonb, 'owner', usr[1]), (v_org, 'duplicate_suspect', true, '{}'::jsonb, 'managers', usr[1]),
    (v_org, 'periodic_care_task', false, '{"days": 45}'::jsonb, 'owner', usr[1]) on conflict (org_id, kind) do nothing;
  insert into public.automation_runs (org_id, rule_kind, entity_type, entity_id, dedup_key, status, message) select v_org, 'uncared', 'contact', pg_temp.did(5, gs.kk), 'demo-uncared:' || gs.kk, 'ok', 'Nhắc chăm sóc (demo)' from generate_series(1, 3) as gs(kk)
    on conflict (org_id, rule_kind, dedup_key) do nothing;
  insert into public.automation_state (org_id, last_run_at) values (v_org, now()) on conflict (org_id) do nothing;
  insert into public.import_runs (id, org_id, kind, file_name, total, inserted, updated, skipped, errors, detail, created_by) values
    (pg_temp.did(71, 1), v_org, 'contacts', 'lien-he-quy-3.xlsx', 40, 32, 3, 3, 2, '{"demo": true}'::jsonb, usr[1]), (pg_temp.did(71, 2), v_org, 'accounts', 'khach-hang-moi.xlsx', 12, 12, 0, 0, 0, '{"demo": true}'::jsonb, usr[1]) on conflict (id) do nothing;

  -- ---------------- Báo giá 360: cấu hình, lịch thanh toán, phê duyệt theo phiên bản -----------------
  insert into public.sales_settings (org_id, updated_by) values (v_org, usr[1]) on conflict (org_id) do nothing;
  insert into public.quote_payment_lines (id, org_id, quote_id, position, label, percent, due_rule, due_days)
  select pg_temp.did(82, gs.kk * 10 + r.rr), v_org, pg_temp.did(10, gs.kk), r.rr, (array['Đặt cọc khi ký hợp đồng', 'Thanh toán sau nghiệm thu'])[r.rr], (array[30, 70])[r.rr], (array['on_signing', 'after_acceptance'])[r.rr], (array[null, 15])[r.rr]
  from generate_series(2, 13) as gs(kk) cross join generate_series(1, 2) as r(rr) where exists (select 1 from public.quotes where id = pg_temp.did(10, gs.kk)) on conflict (id) do nothing;
  insert into public.quote_approvals (id, org_id, quote_id, level, perm, label, status, reasons, fingerprint, requested_by, requested_at, decided_by, decided_at, comment)
  select pg_temp.did(83, gs.kk), v_org, q.id, 1, 'quotes.approve_l1', 'Trưởng nhóm kinh doanh', case when q.status = 'pending_approval' then 'pending' else 'approved' end, array['Bắt buộc theo quy trình'], app.quote_fingerprint(q.id), usr[2],
    now() - (gs.kk || ' days')::interval, case when q.status <> 'pending_approval' then usr[1] end, case when q.status <> 'pending_approval' then now() - ((gs.kk - 1) || ' days')::interval end, case when q.status <> 'pending_approval' then 'Đồng ý' end
  from generate_series(2, 13) as gs(kk) join public.quotes q on q.id = pg_temp.did(10, gs.kk) where q.status in ('pending_approval', 'approved', 'sent', 'accepted') on conflict (id) do nothing;
  update public.quotes set submitted_at = now() - interval '3 days', approved_at = case when status <> 'pending_approval' then now() - interval '2 days' end where id::text like 'dede%' and status in ('pending_approval', 'approved', 'sent', 'accepted') and submitted_at is null;

  -- ---------------- Hợp đồng 360: lịch thanh toán, phê duyệt, chữ ký, nghĩa vụ, nghiệm thu, phụ lục, mẫu & điều khoản -----------------
  update public.contracts c set legal_stage = case c.status when 'active' then 'effective' when 'expired' then 'effective' else 'pending_signature' end, legal_reviewed_at = now() - interval '40 days', legal_reviewed_by = usr[1],
    customer_address = coalesce(c.customer_address, 'Tầng 5, 12 Nguyễn Huệ, Quận 1, TP.HCM'), customer_rep_name = coalesce(c.customer_rep_name, 'Đại diện khách hàng'), activated_at = case when c.status in ('active', 'expired') then now() - interval '60 days' end
  where c.id::text like 'dede%';
  insert into public.contract_payment_lines (id, org_id, contract_id, position, label, percent, amount, trigger, due_date, status, paid_on, paid_amount)
  select pg_temp.did(84, k.kk * 10 + r.rr), v_org, c.id, r.rr, (array['Đặt cọc khi ký hợp đồng', 'Thanh toán sau nghiệm thu'])[r.rr], 50,
    case when r.rr = 1 then round(c.initial_value / 2, 2) else c.initial_value - round(c.initial_value / 2, 2) end, (array['on_signing', 'after_acceptance'])[r.rr], v_today - 30 + r.rr * 40,
    case when r.rr = 1 and c.status in ('active', 'expired') then 'paid' else 'planned' end, case when r.rr = 1 and c.status in ('active', 'expired') then v_today - 55 end,
    case when r.rr = 1 and c.status in ('active', 'expired') then round(c.initial_value / 2, 2) else 0 end
  from generate_series(1, 5) as k(kk) join public.contracts c on c.id = pg_temp.did(11, k.kk) cross join generate_series(1, 2) as r(rr) on conflict (id) do nothing;
  insert into public.contract_approvals (id, org_id, contract_id, level, step, perm, label, status, reasons, fingerprint, requested_by, requested_at, decided_by, decided_at, comment)
  select pg_temp.did(85, k.kk * 10 + r.rr), v_org, c.id, r.rr, (array['business', 'production', 'legal'])[r.rr], (array['contracts.approve', 'orders.manage', 'contracts.legal'])[r.rr], (array['Kinh doanh', 'Quản lý sản xuất', 'Pháp chế'])[r.rr],
    'approved', array['Bắt buộc theo quy trình'], app.contract_fingerprint(c.id), usr[2], now() - interval '75 days', usr[1], now() - ((70 - r.rr) || ' days')::interval, 'Đồng ý'
  from generate_series(1, 5) as k(kk) join public.contracts c on c.id = pg_temp.did(11, k.kk) cross join generate_series(1, 3) as r(rr) where c.status in ('active', 'expired') on conflict (id) do nothing;
  insert into public.contract_signatures (id, org_id, contract_id, party, signer_name, signer_title, signed_on, method, status, recorded_by, note)
  select pg_temp.did(86, k.kk * 10 + r.rr), v_org, c.id, (array['customer', 'company'])[r.rr], (array[coalesce(c.customer_rep_name, 'Đại diện khách hàng'), 'Đại diện công ty'])[r.rr], 'Giám đốc', v_today - 70, 'wet', 'recorded', usr[1], 'Dữ liệu demo — chưa đính kèm bản scan'
  from generate_series(1, 5) as k(kk) join public.contracts c on c.id = pg_temp.did(11, k.kk) cross join generate_series(1, 2) as r(rr) where c.status in ('active', 'expired') on conflict (id) do nothing;
  insert into public.contract_obligations (id, org_id, contract_id, party, owner_id, kind, title, due_date, priority, status)
  select pg_temp.did(87, k.kk * 10 + r.rr), v_org, c.id, (array['customer', 'company', 'company'])[r.rr], usr[1 + r.rr % 3], (array['brief', 'production', 'delivery'])[r.rr], (array['Khách gửi brief và tài liệu gốc', 'Hoàn thành bản dựng đầu tiên', 'Bàn giao sản phẩm cuối'])[r.rr],
    v_today - 20 + r.rr * 25 + k.kk, (array['normal', 'high', 'normal'])[r.rr], case when r.rr = 1 then 'done' else 'open' end
  from generate_series(1, 5) as k(kk) join public.contracts c on c.id = pg_temp.did(11, k.kk) cross join generate_series(1, 3) as r(rr) where c.status in ('active', 'expired') on conflict (id) do nothing;
  insert into public.contract_acceptances (id, org_id, contract_id, scope, subject, quantity, value, status, accepted_on, confirmed_by_name, recorded_by, note)
  select pg_temp.did(88, k.kk), v_org, c.id, 'stage', 'Nghiệm thu đợt 1 (demo)', 0, round(c.current_value / 4, 2), 'accepted', v_today - 20, coalesce(c.customer_rep_name, 'Đại diện khách hàng'), usr[1], 'Biên bản demo'
  from generate_series(1, 5) as k(kk) join public.contracts c on c.id = pg_temp.did(11, k.kk) where c.status in ('active', 'expired') and k.kk <> 3 on conflict (id) do nothing;
  insert into public.contract_amendments (id, org_id, contract_id, no, kind, title, description, delta_value, status, requested_by, effective_date, effective_at, signed_on, signed_by_name)
  select pg_temp.did(89, 1), v_org, c.id, 1, 'price', 'Bổ sung gói video ngắn (demo)', 'Phụ lục điều chỉnh giá theo phạm vi bổ sung', 5000000, 'draft', usr[2], null, null, null, null
  from public.contracts c where c.id = pg_temp.did(11, 1) on conflict (id) do nothing;
  insert into public.contract_templates (id, org_id, kind, name, body, version, status, approved_by, approved_at, created_by) values
    (pg_temp.did(90, 1), v_org, 'video_production', 'Mẫu hợp đồng sản xuất video (demo)', 'Điều khoản chung về phạm vi, nghiệm thu, bản quyền và thanh toán.', 1, 'approved', usr[1], now() - interval '30 days', usr[1]) on conflict (id) do nothing;
  insert into public.contract_clauses (id, org_id, code, title, body, version, status, approved_by, approved_at, created_by) values
    (pg_temp.did(91, 1), v_org, 'BQ-01', 'Bản quyền sản phẩm (demo)', 'Bản quyền thuộc bên A sau khi thanh toán đủ giá trị hợp đồng.', 1, 'approved', usr[1], now() - interval '30 days', usr[1]) on conflict (id) do nothing;

  -- ---------------- Đơn hàng 360: kế hoạch (WBS), nguồn lực, QC, chỉnh sửa, bàn giao -----------------
  update public.orders set start_date = activated_at::date, due_date = v_today + 10 + (abs(hashtext(code)) % 30), priority = (array['normal', 'high', 'normal'])[1 + abs(hashtext(code)) % 3], production_lead_id = usr[2], confirmed_at = activated_at
  where id::text like 'dede%' and due_date is null;
  update public.order_items i set status = (array['in_production', 'planned', 'delivered'])[k.kk], owner_id = usr[2], due_date = o.due_date
  from generate_series(1, 3) k(kk) join public.orders o on o.id = pg_temp.did(12, k.kk) where i.order_id = o.id;
  update public.orders set status = 'in_production' where id = pg_temp.did(12, 1); update public.orders set status = 'active' where id = pg_temp.did(12, 2); update public.orders set status = 'delivered', delivered_at = now() - interval '3 days' where id = pg_temp.did(12, 3);
  insert into public.order_wbs (id, org_id, order_id, order_item_id, position, name, kind, weight, owner_id, planned_start, planned_end, status)
  select pg_temp.did(92, k.kk * 10 + s.ss), v_org, o.id, i.id, s.ss, (array['Tiếp nhận brief & kịch bản', 'Quay / thu thập tư liệu', 'Dựng & hậu kỳ', 'Duyệt nội bộ & QC', 'Bàn giao cho khách'])[s.ss],
    (array['preproduction', 'production', 'post', 'qc', 'delivery'])[s.ss], (array[1, 3, 3, 1, 1])[s.ss], usr[2], v_today - 25 + s.ss * 5, v_today - 21 + s.ss * 5,
    case when k.kk = 3 or s.ss <= k.kk + 1 then 'done' else 'todo' end
  from generate_series(1, 3) k(kk) join public.orders o on o.id = pg_temp.did(12, k.kk) join public.order_items i on i.order_id = o.id cross join generate_series(1, 5) s(ss) on conflict (id) do nothing;
  insert into public.order_resources (id, org_id, order_id, user_id, role, planned_hours, start_date, end_date)
  select pg_temp.did(93, k.kk * 10 + r.rr), v_org, o.id, usr[1 + r.rr], (array['Quản lý sản xuất', 'Dựng phim'])[r.rr], (array[16, 60])[r.rr], v_today - 5, v_today + 20
  from generate_series(1, 3) k(kk) join public.orders o on o.id = pg_temp.did(12, k.kk) cross join generate_series(1, 2) r(rr) on conflict (id) do nothing;
  insert into public.order_qc_checks (id, org_id, order_id, order_item_id, label, required, result, checked_by, checked_at)
  select pg_temp.did(94, k.kk * 10 + q.qq), v_org, o.id, i.id, (array['Hình ảnh / âm thanh đạt chuẩn', 'Đúng brief và kịch bản đã duyệt'])[q.qq], true, case when k.kk = 3 then 'passed' else 'pending' end, case when k.kk = 3 then usr[1] end, case when k.kk = 3 then now() - interval '5 days' end
  from generate_series(1, 3) k(kk) join public.orders o on o.id = pg_temp.did(12, k.kk) join public.order_items i on i.order_id = o.id cross join generate_series(1, 2) q(qq) on conflict (id) do nothing;
  insert into public.order_revisions (id, org_id, order_id, order_item_id, seq, requested_on, requested_by_name, content, status, chargeable, resolution, resolved_at)
  select pg_temp.did(95, 1), v_org, o.id, i.id, 1, v_today - 8, 'Đại diện khách hàng', 'Chỉnh màu và đổi nhạc nền đoạn mở đầu', 'done', false, 'Đã chỉnh theo yêu cầu', now() - interval '6 days'
  from public.orders o join public.order_items i on i.order_id = o.id where o.id = pg_temp.did(12, 1) on conflict (id) do nothing;
  insert into public.order_deliveries (id, org_id, order_id, order_item_id, quantity, delivered_on, method, url, note, status, delivered_by)
  select pg_temp.did(96, 1), v_org, o.id, i.id, i.quantity, v_today - 3, 'link', 'https://example.com/demo-ban-giao', 'Bàn giao bản chính thức (demo)', 'delivered', usr[2]
  from public.orders o join public.order_items i on i.order_id = o.id where o.id = pg_temp.did(12, 3) on conflict (id) do nothing;

  -- ---------------- Cơ hội 360: Deal Room, đối thủ, checklist, phê duyệt, chi phí, dự báo, chỉ tiêu, hoa hồng -----------------
  insert into public.opportunity_settings (org_id, updated_by) values (v_org, usr[1]) on conflict (org_id) do nothing;
  insert into public.opportunity_members (id, org_id, opportunity_id, user_id, role, responsibility)
  select pg_temp.did(78, gs.kk * 10 + r.rr), v_org, pg_temp.did(9, gs.kk), usr[1 + r.rr], (array['technical', 'sales_manager', 'finance'])[r.rr], (array['Tư vấn giải pháp sản xuất', 'Theo dõi đàm phán', 'Rà soát điều khoản thanh toán'])[r.rr]
  from generate_series(1, 14) as gs(kk) cross join generate_series(1, 3) as r(rr) where gs.kk % 3 = 1 and r.rr <= 1 + gs.kk % 3 and exists (select 1 from public.opportunities o where o.id = pg_temp.did(9, gs.kk)) on conflict (id) do nothing;
  insert into public.opportunity_competitors (id, org_id, opportunity_id, name, product, verified_price, strengths, weaknesses, our_advantage, risk_level, customer_feedback, source, strategy)
  select pg_temp.did(79, gs.kk), v_org, pg_temp.did(9, gs.kk), (array['Studio Ánh Sáng', 'Viral Media', 'Cinema One'])[1 + gs.kk % 3], 'Gói video chiến dịch', 38000000 + gs.kk * 1000000,
    'Giá cạnh tranh, giao nhanh', 'Ít kinh nghiệm quay thiên nhiên', 'Đội ngũ hậu kỳ mạnh và quy trình duyệt rõ ràng', (array['low', 'medium', 'high'])[1 + gs.kk % 3],
    'Khách hỏi thêm về tiến độ và bản quyền', 'Báo giá khách cung cấp trong buổi họp', 'Nhấn mạnh chất lượng hậu kỳ và cam kết tiến độ'
  from generate_series(1, 14) as gs(kk) where gs.kk in (2, 3, 5, 8, 10) and exists (select 1 from public.opportunities o where o.id = pg_temp.did(9, gs.kk)) on conflict (id) do nothing;
  insert into public.opportunity_checklist_items (id, org_id, opportunity_id, stage_id, key, label, required, done, done_by, done_at)
  select pg_temp.did(81, o.n * 10 + c.cc), v_org, o.id, o.stage_id, 'demo' || c.cc, (array['Xác nhận ngân sách với khách', 'Gửi tài liệu giới thiệu', 'Chốt phạm vi sản phẩm'])[c.cc], c.cc <= 2,
    c.cc = 1 or o.n % 2 = 0, case when c.cc = 1 or o.n % 2 = 0 then usr[1] end, case when c.cc = 1 or o.n % 2 = 0 then now() - interval '2 days' end
  from (select o2.id, o2.stage_id, row_number() over (order by o2.id)::int n from public.opportunities o2 where o2.id::text like 'dede%' and o2.org_id = v_org and o2.stage_id is not null) o cross join generate_series(1, 3) as c(cc)
  on conflict (id) do nothing;
  insert into public.opportunity_approvals (id, org_id, opportunity_id, kind, status, level, levels_required, payload, reason, requested_by, requested_at, decided_by, decided_at, comment)
  select pg_temp.did(77, gs.kk), v_org, pg_temp.did(9, gs.kk), (array['discount', 'payment_terms', 'low_margin'])[1 + gs.kk % 3], (array['pending', 'approved', 'rejected'])[1 + gs.kk % 3], 1, 1, '{}'::jsonb,
    (array['Khách yêu cầu chiết khấu theo gói dài hạn', 'Thanh toán 2 đợt 50/50', 'Biên lợi nhuận thấp do chi phí outsource'])[1 + gs.kk % 3], usr[3], now() - (gs.kk || ' days')::interval,
    case when gs.kk % 3 <> 0 then usr[1] end, case when gs.kk % 3 <> 0 then now() - ((gs.kk - 1) || ' days')::interval end, case when gs.kk % 3 = 2 then 'Chưa phù hợp, đề nghị điều chỉnh giá' when gs.kk % 3 = 1 then 'Đồng ý' end
  from generate_series(1, 14) as gs(kk) where gs.kk in (3, 4, 5, 6, 9) and exists (select 1 from public.opportunities o where o.id = pg_temp.did(9, gs.kk)) on conflict (id) do nothing;
  insert into public.opportunity_costs (id, org_id, opportunity_id, category, basis, amount, note)
  select pg_temp.did(80, gs.kk * 10 + r.rr), v_org, pg_temp.did(9, gs.kk), (array['production', 'freelancer', 'equipment'])[r.rr], case when r.rr = 3 then 'actual' else 'estimate' end, 3000000 * r.rr + gs.kk * 100000, 'Chi phí dự toán demo'
  from generate_series(1, 14) as gs(kk) cross join generate_series(1, 3) as r(rr) where gs.kk % 2 = 0 and exists (select 1 from public.opportunities o where o.id = pg_temp.did(9, gs.kk)) on conflict (id) do nothing;
  insert into public.opportunity_label_links (org_id, opportunity_id, label_id)
  select v_org, pg_temp.did(9, gs.kk), pg_temp.did(63, 1 + gs.kk % 4) from generate_series(1, 14) as gs(kk) where gs.kk % 3 <> 0 and exists (select 1 from public.opportunities o where o.id = pg_temp.did(9, gs.kk)) on conflict do nothing;
  insert into public.sales_targets (id, org_id, scope_type, scope_id, period_type, period_start, amount, note, created_by)
  values (pg_temp.did(73, 1), v_org, 'org', null, 'month', date_trunc('month', v_today)::date, 600000000, 'Chỉ tiêu doanh số tháng (demo)', usr[1]),
    (pg_temp.did(73, 2), v_org, 'user', usr[2], 'month', date_trunc('month', v_today)::date, 250000000, 'Chỉ tiêu cá nhân (demo)', usr[1]),
    (pg_temp.did(73, 3), v_org, 'org', null, 'quarter', date_trunc('quarter', v_today)::date, 1800000000, 'Chỉ tiêu quý (demo)', usr[1]) on conflict (id) do nothing;
  insert into public.forecast_adjustments (id, org_id, scope_type, scope_id, period_start, period_type, amount, category, reason, created_by)
  values (pg_temp.did(74, 1), v_org, 'org', null, date_trunc('month', v_today)::date, 'month', 20000000, 'commit', 'Khách lớn đã xác nhận miệng, chờ ký hợp đồng', usr[1]) on conflict (id) do nothing;
  insert into public.forecast_snapshots (id, org_id, taken_on, label, kind, totals, taken_by)
  select pg_temp.did(72, gs.kk), v_org, v_today - gs.kk * 7, case when gs.kk = 1 then 'Chốt tuần trước' else 'Đầu tháng' end, 'manual', '{}'::jsonb, usr[1] from generate_series(1, 2) as gs(kk) on conflict (id) do nothing;
  insert into public.forecast_snapshot_lines (snapshot_id, opportunity_id, org_id, value, probability, category, expected_close_date, owner_id, stage_name, account_id)
  select pg_temp.did(72, gs.kk), o.id, v_org, o.expected_revenue, o.win_probability, o.forecast, o.expected_close_date + gs.kk * 3, o.owner_id, st.name, o.account_id
  from public.opportunities o join public.pipeline_stages st on st.id = o.stage_id cross join generate_series(1, 2) as gs(kk)
  where o.org_id = v_org and o.id::text like 'dede%' and st.kind = 'open' and o.deleted_at is null on conflict do nothing;
  update public.forecast_snapshots s set totals = (select jsonb_build_object('count', count(*), 'open_value', coalesce(sum(l.value), 0), 'weighted', coalesce(sum(l.value * l.probability / 100), 0),
      'commit', coalesce(sum(l.value) filter (where l.category = 'commit'), 0), 'best_case', coalesce(sum(l.value) filter (where l.category = 'best_case'), 0), 'pipeline', coalesce(sum(l.value) filter (where l.category = 'pipeline'), 0))
    from public.forecast_snapshot_lines l where l.snapshot_id = s.id) where s.id::text like 'dede%' and s.totals = '{}'::jsonb;
  insert into public.commission_rules (id, org_id, name, kind, params, pay_condition, created_by)
  values (pg_temp.did(75, 1), v_org, 'Hoa hồng 3% doanh số (demo)', 'rate', '{"pct": 3}'::jsonb, 'contract_active', usr[1]) on conflict (id) do nothing;
  insert into public.commission_records (id, org_id, opportunity_id, user_id, rule_id, split_pct, basis_value, expected_amount, eligible_amount, status, created_by)
  select pg_temp.did(76, gs.kk), v_org, pg_temp.did(9, gs.kk), coalesce(o.owner_id, usr[1]), pg_temp.did(75, 1), 100, o.expected_revenue, round(o.expected_revenue * 0.03, 2), round(o.expected_revenue * 0.03, 2), 'eligible', usr[1]
  from generate_series(1, 14) as gs(kk) join public.opportunities o on o.id = pg_temp.did(9, gs.kk) where gs.kk in (4, 7) on conflict (id) do nothing;
  insert into public.automation_rules (org_id, kind, enabled, params, recipients, updated_by) values (v_org, 'opp_stale', true, '{"days": 14}'::jsonb, 'owner', usr[1]), (v_org, 'opp_snapshot', true, '{}'::jsonb, 'owner', usr[1]) on conflict (org_id, kind) do nothing;

  -- cấu hình chấm điểm (đánh dấu bằng người cập nhật là tài khoản demo để gỡ đúng phần của demo) và cấu hình KPI của quản lý demo
  insert into public.account_score_settings (org_id, updated_by) values (v_org, usr[1]) on conflict (org_id) do nothing;
  insert into public.user_prefs (user_id, org_id, key, value) values (usr[1], v_org, 'account.kpis', '["total", "customers", "active", "vip", "churn_risk", "contract_value", "revenue", "debt"]'::jsonb)
    on conflict (user_id, key) do nothing;

  raise notice 'Đã nạp dữ liệu demo cho doanh nghiệp %', v_org;
end
$demo$;
