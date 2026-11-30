-- 1000 · Cơ hội 360: thêm giá trị "tạm hoãn" cho enum giai đoạn gốc (tách file riêng vì giá trị enum mới chỉ dùng được sau khi giao dịch này kết thúc).
-- Chỉ THÊM giá trị; mọi dữ liệu / hàm cũ giữ nguyên. Rollback: docs/co-hoi-360.md.
alter type public.opportunity_stage add value if not exists 'on_hold';
