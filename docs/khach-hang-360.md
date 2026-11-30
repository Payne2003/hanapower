# Tài khoản khách hàng → Customer 360

Route: `/tai-khoan` (danh sách + thanh chi tiết bên phải), `/tai-khoan/[id]` (trang đầy đủ), `/tai-khoan/bao-cao`, `/tai-khoan/cau-hinh` (chấm điểm), `/tai-khoan/xuat` (CSV).
Nhánh: `claude/internal-task-management-app-mau8my` · Migration mới: `20261127000990_account_360.sql`, `20261127000991_account_360_rpc.sql` (**chưa áp dụng lên cloud**: workflow tự áp dụng khi gộp vào `main`).

## 1. Nguyên tắc
- Dùng lại bảng `accounts`, `contacts`, `opportunities`, `quotes`, `contracts`, `projects`, `project_milestones`, `incomes`, `tasks`, `crm_notes`, `audit_logs`, `saved_views` đã có. Không tạo CRM riêng, không dữ liệu giả.
- Mọi quyền và quy tắc nghiệp vụ ở CSDL (RLS + hàm `SECURITY DEFINER`, `set search_path = ''`). Giao diện chỉ ẩn / hiện nút.
- Số liệu tổng hợp (hợp đồng, dự án, cơ hội, doanh thu, công nợ, tương tác, điểm) tính trong một nguồn duy nhất `app.account_rows()`; danh sách, KPI, chi tiết, báo cáo đều đọc từ đó nên không lệch nhau.
- Chỉ **thêm** cột / bảng; không xóa hay đổi dữ liệu cũ. Khách hàng cũ được cấp mã `KH0001…` và giai đoạn vòng đời suy từ dữ liệu thật.

## 2. Chức năng đã làm
| Nhóm | Nội dung |
|---|---|
| KPI | 16 chỉ số từ CSDL (tổng tài khoản / khách hàng, đang hoạt động, tiềm năng, VIP, nguy cơ rời bỏ, ngừng hợp tác, đối tác, đối thủ, mới trong tháng + tăng trưởng, giá trị hợp đồng, doanh thu, công nợ, cơ hội đang mở, chuyển đổi, giữ chân). Bấm KPI để lọc danh sách. Chọn KPI hiển thị riêng từng người. So sánh kỳ trước **chỉ** khi có dữ liệu kỳ trước (khách mới, doanh thu tháng). |
| Danh sách | Phân trang + tìm kiếm + sắp xếp **phía máy chủ**; 28 cột, ẩn / hiện, đổi thứ tự, tên khách hàng ghim bên trái; cấu hình cột lưu riêng từng người (`user_prefs`); chọn nhiều dòng; giao người phụ trách / đổi giai đoạn / lưu trữ / khôi phục / xuất dòng đã chọn; báo rõ dòng bị bỏ qua và lý do. |
| Bộ lọc | Tìm theo tên, mã, MST, email, điện thoại, website, người liên hệ; lọc loại, giai đoạn, phân khúc, ngành, người / phòng ban phụ trách, ưu tiên, nhóm điểm, khu vực, điểm, giá trị HĐ, doanh thu, công nợ, ngày tạo, ngày tương tác, chưa chăm sóc, sắp hết hạn HĐ, nợ quá hạn; ghép **AND / OR**; góc nhìn cá nhân và dùng chung; chế độ xem mặc định riêng. |
| Chế độ xem | Bảng · Kanban (kéo / chọn cột, có quy tắc) · Thẻ. |
| Customer 360 | Thanh bên phải (kéo đổi độ rộng, thu gọn / mở rộng, mở toàn màn hình, Esc đóng và trả tiêu điểm về dòng; ngăn trượt trên màn hẹp) + trang đầy đủ. 10 tab thật: Tổng quan, Người liên hệ, Cơ hội, Báo giá, Hợp đồng, Dự án, Tài chính, Công việc & lịch hẹn, Lịch sử tương tác, Nhật ký hệ thống (+ Chỉnh sửa). Nút nhanh chỉ khi hệ thống hỗ trợ: Chỉnh sửa, Gọi (`tel:`), Gửi email (`mailto:`), Ghi tương tác, Tạo công việc, Tạo cơ hội, Thêm ghi chú. |
| Vòng đời | 10 giai đoạn; quy tắc: “Đã ký / Tái ký” cần hợp đồng đã ký; “Đang triển khai / Chăm sóc” cần hợp đồng đã ký hoặc dự án; “Ngừng hợp tác” cần lý do; chỉ áp dụng cho khách hàng. Mọi thay đổi vào `account_stage_history` + nhật ký. |
| Chấm điểm | 0–100 từ dữ liệu thật: doanh thu, tần suất giao dịch 12 tháng, thanh toán đúng hạn, công nợ quá hạn, tương tác gần đây, giá trị hợp đồng, khả năng tái ký. Trọng số / ngưỡng / mục tiêu cấu hình được (`/tai-khoan/cau-hinh`). Hiển thị nguyên nhân từng yếu tố và thời điểm tính. **Chưa có giao dịch thật → “Chưa đủ dữ liệu”, không tự bịa điểm.** Mức hài lòng chưa có nguồn dữ liệu nên chưa tính. |
| Báo cáo | Tăng trưởng theo tháng, phễu vòng đời, theo ngành / khu vực / phòng ban, doanh thu theo ngành, top doanh thu, tuổi nợ, hiệu suất nhân viên, phân tích cơ hội, tỷ lệ chuyển đổi / giữ chân / tái ký / rời bỏ / thắng cơ hội, CLV (chỉ khi ≥ 5 khách có doanh thu). Có drill-down sang danh sách nguồn. |
| Xuất | CSV theo bộ lọc / dòng chọn / cột chọn; chống chèn công thức (`= + - @`); cột tiền bị bỏ nếu không có `finance.view`; ghi nhật ký `account.export`. Đường cũ `/xuat/tai-khoan` cũng cần `crm.export`. |
| Nhập | Giữ trình nhập Excel hiện có (`/nhap-khach-hang/tai-khoan`: mẫu, xem trước, trùng MST, lỗi theo dòng); mã `KH` tự cấp cho bản ghi nhập. |

## 3. Quyền
| Quyền | Ý nghĩa | system_admin | manager | team_lead | accountant |
|---|---|:-:|:-:|:-:|:-:|
| `crm.view` | Xem tài khoản | ✔ | ✔ | ✔ | ✔ |
| `crm.manage` | Thêm / sửa, vòng đời, liên hệ, tương tác | ✔ | ✔ | ✔ | — |
| `crm.view_all` *(mới)* | Xem toàn doanh nghiệp. Thiếu quyền này: chỉ thấy khách mình phụ trách (và dữ liệu con), kể cả khi gọi API / biết ID | ✔ | ✔ | ✔ | ✔ |
| `crm.assign` *(mới)* | Giao / đổi người phụ trách | ✔ | ✔ | ✔ | — |
| `crm.export` *(mới)* | Xuất dữ liệu | ✔ | ✔ | ✔ | ✔ |
| `crm.archive` *(mới)* | Lưu trữ, khôi phục, xem lưu trữ | ✔ | ✔ | — | — |
| `crm.audit` *(mới)* | Xem nhật ký hệ thống của khách | ✔ | ✔ | — | — |
| `crm.settings` *(mới)* | Cấu hình chấm điểm | ✔ | ✔ | — | — |
| `finance.view` | Xem doanh thu, công nợ, hạn mức, tab Tài chính | ✔ | ✔ | — | ✔ |

Các nhóm “Giám đốc kinh doanh / Trưởng phòng / Nhân viên kinh doanh…” trong yêu cầu được ánh xạ vào vai trò hiện có; quyền mới gán cho vai trò có sẵn để không đổi hành vi hiện tại. Quản trị có thể chỉnh trong Cài đặt → vai trò (vd. bỏ `crm.view_all` để giới hạn theo khách phụ trách). RLS đã đổi cho `accounts`, `contacts`, `opportunities`, `quotes`, `contracts` (cùng điều kiện phạm vi).

## 4. Cơ sở dữ liệu
### Trước → sau
- `accounts`: thêm `code` (unique theo doanh nghiệp, trigger tự cấp), `short_name`, `segment`, `priority`, `stage` (enum `account_stage`), `stage_changed_at`, `representative`, `source_id`, `province`, `credit_limit`, `next_care_date`.
- `contacts`: thêm `is_primary` (duy nhất / khách), `is_decision_maker`, `department`.
- Bảng mới: `account_stage_history`, `account_activities`, `account_score_settings`, `user_prefs`. `saved_views`: thêm `shared` và scope `account`. `org_counters.last_account_no`.
- Trigger `accounts_audit_*`: ghi `account.create / update / owner_change / stage_change / archive / restore` với giá trị trước–sau (mọi đường ghi: biểu mẫu, Excel, RPC).
- Chỉ mục: `accounts(org,stage|owner|created)`, MST, `contacts(account)`, `opportunities(account)`, `projects(customer)`, `tasks(related)`, `project_milestones(project)`, `incomes(project)`.

### Quan hệ
```mermaid
erDiagram
  accounts ||--o{ contacts : "account_id"
  accounts ||--o{ opportunities : "account_id"
  opportunities ||--o{ quotes : ""
  opportunities ||--o{ contracts : ""
  accounts ||--o{ projects : "customer_id"
  projects ||--o{ project_milestones : "công nợ"
  projects ||--o{ incomes : "doanh thu"
  accounts ||--o{ account_activities : "tương tác"
  accounts ||--o{ account_stage_history : "vòng đời"
  accounts ||--o{ crm_notes : "ghi chú"
  accounts ||--o{ tasks : "related_type=account"
  accounts }o--|| profiles : "owner_id"
  accounts }o--o| industries : ""
  accounts }o--o| lead_sources : "source_id"
```
Nguồn chuẩn: doanh thu = `incomes` (đã xác nhận) của dự án có `customer_id`; công nợ = mốc `project_milestones` chưa thu; hợp đồng qua cơ hội. Khoản thu không gắn dự án chưa tính vào khách hàng (nêu rõ trên giao diện).

### API (RPC; tất cả kiểm tra quyền trong CSDL)
Đọc: `account_list`, `account_kpis`, `account_detail`, `account_timeline`, `account_history`, `account_finance`, `account_report`, `account_duplicates`.
Ghi: `save_account`, `set_account_stage`, `set_accounts_stage`, `assign_accounts`, `archive_accounts`, `restore_accounts`, `log_account_activity`, `save_account_contact`, `set_pref`, `save_account_view`, `save_score_settings`, `log_account_export`. Tái dùng `save_task`, `add_note`, `delete_view`, `project_list`.

## 5. Kiểm thử (kết quả thật)
- `tests/db/accounts360.test.ts`: **18 bài** — quyền (Content bị chặn, kế toán chỉ đọc, người ngoài doanh nghiệp, phạm vi “khách của tôi” kể cả truy vấn bảng trực tiếp / biết ID, che số tiền), tạo / sửa / trùng MST / định dạng, đổi người phụ trách cần `crm.assign`, nhật ký trước–sau, quy tắc vòng đời, hàng loạt, lưu trữ / khôi phục, tìm kiếm, phân trang, AND / OR, chống chèn câu lệnh, điểm + cấu hình, tương tác, liên hệ chính, cấu hình cá nhân, báo cáo.
- Hiệu năng (5.000 tài khoản, đo trên máy kiểm thử): danh sách một trang ≈ 0,2 s, tìm kiếm ≈ 0,2 s, KPI ≈ 0,2 s.
- `tests/e2e/accounts360.spec.ts`: **11 bài** — KPI / tìm kiếm / sắp xếp, panel 360 + Esc + toàn màn hình, tạo + cảnh báo trùng, vòng đời + nhật ký, tương tác / liên hệ / công việc / cơ hội, hàng loạt + Kanban + thẻ + lưu trữ, cột / góc nhìn / AND-OR / mặc định, phân quyền qua giao diện và đường dẫn trực tiếp, xuất CSV (công thức, cột chọn, nhật ký, 403), báo cáo + cấu hình điểm, màn hình 1100 px và điện thoại 390 px không tràn ngang.
- Toàn bộ: vitest **180/180**, Playwright **76/76** (gồm hồi quy các phân hệ khác); `tsc`, `eslint`, `next build` sạch.

## 6. Triển khai
1. Gộp nhánh vào `main` → workflow “Cập nhật cơ sở dữ liệu cloud” tự áp dụng 2 migration (hoặc chạy tay workflow đó).
2. Dữ liệu cũ: mã `KH…` và giai đoạn vòng đời được điền tự động; xem lại giai đoạn của các khách quan trọng.
3. Cần cấp thêm quyền mới cho vai trò đặc thù (Cài đặt → vai trò) nếu doanh nghiệp đã tùy chỉnh quyền.

## 7. Rollback
Chỉ dùng khi cần gỡ hẳn tính năng (mất dữ liệu vòng đời / tương tác / cấu hình mới):
```sql
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'account_list','account_kpis','account_detail','account_timeline','account_history','account_finance','account_report','account_duplicates','save_account','set_account_stage',
    'set_accounts_stage','assign_accounts','archive_accounts','restore_accounts','log_account_activity','save_account_contact','set_pref','save_account_view','save_score_settings','log_account_export']) loop
    execute 'drop function ' || r.sig; end loop; end $$;
drop function if exists app.account_rows(boolean, uuid[]), app.account_dups(uuid, uuid, text, text, text[], text[]), app.account_stage_block(public.accounts, public.account_stage, text),
  app.account_apply_stage(uuid, public.account_stage, text), app.jsonb_text_arr(jsonb), app.can_see_account(uuid) cascade;
drop trigger if exists accounts_audit_ins on public.accounts; drop trigger if exists accounts_audit_upd on public.accounts; drop trigger if exists accounts_code on public.accounts;
drop function if exists app.trg_account_audit(), app.trg_account_code();
drop table public.account_stage_history, public.account_activities, public.account_score_settings, public.user_prefs;
alter table public.saved_views drop column shared;
alter table public.saved_views drop constraint saved_views_scope_check, add constraint saved_views_scope_check check (scope in ('project', 'finance'));
alter table public.contacts drop column is_primary, drop column is_decision_maker, drop column department;
alter table public.accounts drop column code, drop column short_name, drop column segment, drop column priority, drop column stage, drop column stage_changed_at,
  drop column representative, drop column source_id, drop column province, drop column credit_limit, drop column next_care_date;
drop type public.account_stage;
delete from public.role_permissions where permission in ('crm.view_all','crm.assign','crm.export','crm.archive','crm.audit','crm.settings');
-- khôi phục chính sách đọc như migration 0500 (org + chưa xóa + can_crm)
do $$ declare t text; begin foreach t in array array['accounts','contacts','opportunities','quotes','contracts'] loop
  execute format('drop policy %I on public.%I', t || '_sel', t);
  execute format('create policy %I on public.%I for select to authenticated using (org_id = app.current_org_id() and deleted_at is null and app.can_crm(false))', t || '_sel', t);
end loop; end $$;
```
Sau đó đưa `app.next_no` về bản ở migration 0540 và xóa dòng 0990 / 0991 khỏi bảng theo dõi migration. Trong thực tế nên **sửa tiến** bằng migration mới thay vì gỡ.

## 8. Chưa làm / hạn chế (nói rõ, không giả định)
- **Hồ sơ và tài liệu** (upload, phiên bản, xem trước, phân quyền theo tệp), **Hỗ trợ khách hàng / ticket + SLA**: hệ thống chưa có bảng / luồng tương ứng; chưa xây nên **không hiển thị tab giả**. Cần thiết kế riêng (kho tệp theo mẫu `product_files`, bảng ticket).
- **Automation / Workflow cấu hình được** (trigger–condition–action, retry, idempotency): chưa xây. Đã có sẵn các nền tảng dùng lại được: cờ “chưa chăm sóc” (theo số ngày cấu hình), “sắp hết hạn hợp đồng”, nợ quá hạn, cảnh báo hạn mức tín dụng — hiện hiển thị trên giao diện / lọc, **chưa tự sinh thông báo**. Phát hiện trùng làm ở mức cảnh báo khi nhập + chặn MST trùng.
- Logo / ảnh doanh nghiệp (chưa có kho ảnh cho khách hàng; dùng chữ cái đầu), **chi nhánh** (chưa có bảng chi nhánh), chế độ **Timeline** của vòng đời, đổi độ rộng cột / kéo thả cột / ghim thêm cột (hiện: đổi thứ tự bằng nút, tên khách ghim sẵn), xuất **Excel .xlsx** (hiện CSV), nhập file lớn bằng background job, điểm **mức hài lòng**.
- Báo giá: chưa có “người phê duyệt / ngày gửi” trong dữ liệu gốc nên bảng báo giá hiển thị người lập, ngày lập, hết hạn, trạng thái, PDF. Hợp đồng: chưa có “tiến độ thực hiện” riêng — xem tiến độ ở tab Dự án.
- Doanh thu / công nợ chỉ tính cho khoản thu và mốc **gắn với dự án** của khách hàng.
- Rate limiting riêng cho API chưa thêm (dựa vào giới hạn của nền tảng); CSRF do cơ chế server action của Next.js (kiểm tra Origin).
- Phân quyền “theo phòng ban / nhóm / chi nhánh”: hiện hỗ trợ **toàn doanh nghiệp** hoặc **khách mình phụ trách** (qua `crm.view_all`); lọc / báo cáo theo phòng ban có sẵn nhưng chưa dùng làm phạm vi truy cập.
