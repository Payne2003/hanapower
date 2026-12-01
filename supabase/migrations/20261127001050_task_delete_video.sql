-- Cho phép quản lý sản xuất xóa một đầu việc sinh từ video (xóa mềm). Việc độc lập: người tạo hoặc quản lý CRM như cũ.
-- Lưu ý: đầu việc video được hệ thống sinh lại khi video đổi bước / hạng mục.
create or replace function public.delete_task(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype;
begin
  select * into t from public.tasks where id = p_id and org_id = app.current_org_id() and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy công việc' using errcode = 'P0002'; end if;
  if t.video_id is not null then
    if not app.is_manager() then raise exception 'Chỉ quản lý sản xuất được xóa đầu việc của video' using errcode = '42501'; end if;
  elsif not (t.created_by = auth.uid() or app.can_crm(true)) then raise exception 'Bạn không có quyền xóa công việc này' using errcode = '42501'; end if;
  update public.tasks set deleted_at = now() where id = p_id;
end $$;
