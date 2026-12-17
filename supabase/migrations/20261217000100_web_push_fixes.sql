-- Sửa bảng trạng thái thông báo đẩy: xóa lỗi cũ khi gửi thành công trở lại.
create or replace function public.push_admin_report(p_sent int, p_error text)
returns void language sql security definer set search_path = '' as $$
  update app.push_settings set
    last_sent_at = case when p_sent > 0 then now() else last_sent_at end,
    last_error = case when p_error is not null then left(p_error, 500) when p_sent > 0 then null else last_error end,
    last_error_at = case when p_error is not null then now() when p_sent > 0 then null else last_error_at end
  where id = 1;
$$;
