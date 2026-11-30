-- Gỡ toàn bộ dữ liệu demo (id dạng dede????-0000-4000-a000-…). Không đụng dữ liệu thật.
do $rm$
declare v_org uuid := current_setting('demo.org')::uuid;
begin
  perform set_config('app.price_apply', 'on', true);
  delete from public.audit_logs where (action = 'demo.seed' and details->>'note' like 'Dữ liệu demo%') or details->>'demo' = 'true';
  delete from public.crm_notes where id::text like 'dede%';
  delete from public.payroll_periods where id::text like 'dede%';          -- kéo theo dòng lương, khoản lương
  delete from public.project_bonuses where id::text like 'dede%';
  delete from public.freelance_assignments where id::text like 'dede%';
  delete from public.finance_files where id::text like 'dede%';              -- kéo theo nội dung tệp
  delete from public.finance_periods where org_id = v_org and note like 'Dữ liệu demo%';
  delete from public.finance_reminders where kind = 'demo' and ref_id::text like 'dede%';
  delete from public.saved_views where id::text like 'dede%';
  delete from public.price_change_requests where id::text like 'dede%';      -- kéo theo dòng đề nghị và lịch sử xử lý
  delete from public.expenses where id::text like 'dede%';
  delete from public.advances where id::text like 'dede%';
  delete from public.incomes where id::text like 'dede%';
  delete from public.document_requests where id::text like 'dede%';          -- yêu cầu tài liệu (xóa trước tệp đã nộp)
  delete from public.user_documents where id::text like 'dede%';
  delete from public.tasks where id::text like 'dede%';                     -- kéo theo người được giao
  delete from public.task_groups where id::text like 'dede%';               -- việc còn lại tự về "Chưa phân nhóm"
  delete from public.projects where id::text like 'dede%';                  -- kéo theo thành viên, ngân sách, mốc
  delete from public.videos where id::text like 'dede%';                    -- kéo theo hạng mục, lịch sử, trao đổi
  delete from public.orders where id::text like 'dede%';
  delete from public.contracts where id::text like 'dede%';
  delete from public.quotes where id::text like 'dede%';                    -- kéo theo dòng báo giá
  delete from public.forecast_snapshots where id::text like 'dede%';        -- kéo theo dòng snapshot
  delete from public.forecast_adjustments where id::text like 'dede%';
  delete from public.sales_targets where id::text like 'dede%';
  delete from public.commission_rules where id::text like 'dede%';
  delete from public.opportunity_settings where updated_by::text like 'dede%';
  delete from public.contract_templates where id::text like 'dede%';
  delete from public.contract_clauses where id::text like 'dede%';
  delete from public.sales_settings where updated_by::text like 'dede%';
  delete from public.opportunities where id::text like 'dede%';             -- kéo theo dòng sản phẩm
  delete from public.sales_pipelines sp where sp.org_id = v_org and sp.description = 'Dữ liệu demo' and not exists (select 1 from public.opportunities o where o.pipeline_id = sp.id);   -- kéo theo giai đoạn
  delete from public.leads where id::text like 'dede%';
  delete from public.crm_files where id::text like 'dede%';                 -- kéo theo nội dung tệp
  delete from public.support_tickets where id::text like 'dede%';
  delete from public.opportunity_contact_history where opportunity_id::text like 'dede%';
  delete from public.import_runs where detail ->> 'demo' = 'true';
  delete from public.automation_runs where dedup_key like 'demo-%';
  delete from public.automation_rules where updated_by::text like 'dede%';
  delete from public.contact_score_settings where updated_by::text like 'dede%';
  delete from public.automation_state where org_id = v_org;
  delete from public.audit_logs where entity_type = 'contact' and entity_id::text like 'dede%';
  delete from public.contact_labels where id::text like 'dede%';
  delete from public.contacts where id::text like 'dede%';
  delete from public.audit_logs where entity_type = 'account' and entity_id::text like 'dede%';   -- nhật ký tạo / sửa khách hàng demo
  delete from public.account_score_settings where updated_by::text like 'dede%';
  delete from public.accounts where id::text like 'dede%';                     -- kéo theo lịch sử vòng đời, tương tác
  delete from public.price_books where id::text like 'dede%';               -- kéo theo giá trong bảng giá
  delete from public.products where id::text like 'dede%';
  delete from public.freelancers where id::text like 'dede%';               -- kéo theo thông tin thanh toán
  delete from public.channels where id::text like 'dede%';
  -- tài khoản demo: kéo theo hồ sơ, vai trò, lương, chấm công, thông báo, chức vụ
  delete from public.department_managers where department_id::text like 'dede%' or user_id::text like 'dede%';
  delete from public.user_departments_positions where user_id::text like 'dede%';
  delete from auth.users where id::text like 'dede%';
  delete from public.departments where id::text like 'dede%';
  delete from public.audit_logs where entity_id::text like 'dede%';        -- nhật ký do trigger ghi cho cơ hội / báo giá / dự báo demo
  raise notice 'Đã gỡ dữ liệu demo';
end
$rm$;
