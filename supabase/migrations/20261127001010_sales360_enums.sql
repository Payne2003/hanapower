-- =====================================================================
-- 1010 · Enterprise Sales 360 — giá trị enum bổ sung (tách riêng: giá trị enum mới chưa dùng được trong cùng giao dịch)
-- Giữ nguyên các giá trị cũ để mọi luồng đang chạy không đổi.
-- =====================================================================
-- Báo giá: đang thương lượng / bị thay thế bởi phiên bản mới / thu hồi
alter type public.quote_status add value if not exists 'negotiating';
alter type public.quote_status add value if not exists 'superseded';
alter type public.quote_status add value if not exists 'revoked';
-- Hợp đồng: vòng đời mở rộng (trạng thái pháp lý chi tiết nằm ở các trục riêng của bảng contracts)
alter type public.contract_status add value if not exists 'completed';
alter type public.contract_status add value if not exists 'liquidated';
alter type public.contract_status add value if not exists 'suspended';
alter type public.contract_status add value if not exists 'disputed';
-- Đơn hàng: vòng đời thực hiện (draft = chờ xác nhận, active = đã xác nhận / đang hiệu lực — giữ nghĩa cũ)
alter type public.order_status add value if not exists 'allocating';
alter type public.order_status add value if not exists 'ready';
alter type public.order_status add value if not exists 'in_production';
alter type public.order_status add value if not exists 'quality_check';
alter type public.order_status add value if not exists 'customer_review';
alter type public.order_status add value if not exists 'revision';
alter type public.order_status add value if not exists 'partial_delivery';
alter type public.order_status add value if not exists 'delivered';
alter type public.order_status add value if not exists 'accepted';
alter type public.order_status add value if not exists 'completed';
alter type public.order_status add value if not exists 'on_hold';
