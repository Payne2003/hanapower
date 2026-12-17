-- Cho phép xóa vĩnh viễn tài khoản nhân sự mà không bị chặn bởi khóa ngoại ở price_change_requests.
alter table public.price_change_requests
  alter column requested_by drop not null;

alter table public.price_change_requests
  drop constraint if exists price_change_requests_requested_by_fkey,
  add constraint price_change_requests_requested_by_fkey
    foreign key (requested_by) references auth.users(id) on delete set null;

alter table public.price_change_requests
  drop constraint if exists price_change_requests_decided_by_fkey,
  add constraint price_change_requests_decided_by_fkey
    foreign key (decided_by) references auth.users(id) on delete set null;
