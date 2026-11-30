# Cơ hội kinh doanh → Sales Pipeline 360 / Opportunity 360

Route: `/co-hoi` (danh sách + Kanban + Dự báo + Lịch + Phân tích + Dòng thời gian, thanh chi tiết bên phải), `/co-hoi/[id]` (trang đầy đủ), `/co-hoi/bao-cao`, `/co-hoi/cau-hinh`, `/co-hoi/xuat` (CSV / Excel), `/co-hoi/tep/*` (tệp).
Nhánh: `claude/internal-task-management-app-mau8my` · Migration mới (8 file, chưa áp dụng lên cloud cho tới khi gộp vào `main`): `20261127001000` … `20261127001007` (`opp_stage_hold`, `opp_360`, `opp_360_rules`, `opp_360_read`, `opp_360_read2`, `opp_360_write`, `opp_360_forecast`, `opp_360_report`).

## 1. Nguyên tắc
- Xây **trong** HanaPower, dùng lại bảng `opportunities`, `opportunity_products`, `quotes`, `contracts`, `orders`, `projects`, `tasks`, `crm_notes`, `account_activities`, `crm_files`, `audit_logs`, `saved_views`, `user_prefs`, `automation_rules` và các hàm `app.*` sẵn có. Không dữ liệu giả, không nút / tab / biểu đồ không hoạt động.
- Chỉ **thêm** cột / bảng. Enum cũ `opportunity_stage` giữ nguyên (chỉ thêm `on_hold`); giai đoạn cấu hình được (`pipeline_stages`) ánh xạ về enum cũ qua `base_stage`, nên báo cáo / dashboard / API cũ vẫn chạy. Hàm cũ `set_opportunity_stage` là bản bao gọi vào luồng mới.
- **Một nguồn số liệu**: `app.opportunity_rows()` (≈ 90 cột gồm điểm sức khỏe) phục vụ danh sách, KPI, chi tiết, dự báo, báo cáo, xuất — nên các con số luôn khớp nhau (có test đối soát).
- **Mọi quy tắc nghiệp vụ ở CSDL** (trigger / RPC `security definer` + RLS): giao diện chỉ gọi RPC; Kanban kéo thả cũng đi qua cùng RPC `move_opportunity_stage`. Không tự gửi email / tin nhắn / ký hợp đồng ra ngoài.
- Giá trị cơ hội ≠ giá trị hợp đồng ≠ doanh thu kế toán ≠ tiền thực thu; Closed Won chỉ là kết quả bán hàng.

## 2. Chức năng đã làm
| Nhóm | Nội dung |
|---|---|
| KPI | 25 chỉ số (công thức ở mục 6), mỗi thẻ có chú giải công thức / nguồn / kỳ (hover + bàn phím); bấm để lọc danh sách tương ứng hoặc mở dự báo; chọn KPI hiển thị lưu theo người dùng; không chia cho 0 (không đủ mẫu → “Chưa có dữ liệu”). |
| Pipeline | Nhiều quy trình (`sales_pipelines`), mặc định 13 giai đoạn (Cơ hội mới → Xác định đủ điều kiện → Phân tích nhu cầu → Khảo sát yêu cầu → Trình bày giải pháp → Chuẩn bị báo giá → Đã gửi báo giá → Thương lượng → Chờ phê duyệt → Chờ ký hợp đồng → Đã thắng / Đã thua / Tạm hoãn). Mỗi giai đoạn: tên, màu, thứ tự, xác suất mặc định, thời gian dự kiến, nhóm dự báo, trường bắt buộc, checklist, quyền vào, cần phê duyệt, cần báo giá, Playbook. Sao chép quy trình, thêm giai đoạn, sửa ở `/co-hoi/cau-hinh`. |
| Danh sách | Phía máy chủ: tìm không dấu (tên, mã, khách hàng, sản phẩm), lọc AND / OR (giai đoạn, trạng thái, loại, nguồn, khách, liên hệ, ngành, phụ trách, phòng ban, sản phẩm, nhóm SP, ưu tiên, forecast, sức khỏe, nhãn, khoảng giá trị / lợi nhuận / xác suất, ngày chốt / đóng / tạo / hoạt động, quá hạn, lâu không hoạt động, chưa báo giá, thiếu người ra quyết định, cần phê duyệt, sắp chốt), sắp xếp, phân trang, 16 góc nhìn nhanh có số đếm, 35 cột (ẩn / hiện, kéo đổi thứ tự, kéo mép đổi độ rộng, ghim, lưu cấu hình riêng; cột chi phí / lợi nhuận chỉ khi có quyền), chọn nhiều + đổi giai đoạn / giao người / gắn nhãn / lưu trữ / khôi phục hàng loạt, sửa nhanh (ưu tiên, ngày chốt, bước tiếp theo), góc nhìn lưu cá nhân / chia sẻ, đặt góc nhìn mặc định, xuất CSV / Excel. |
| Kanban | Cột theo giai đoạn của quy trình, thẻ giàu thông tin (khách, giá trị, xác suất, ngày chốt, phụ trách, sức khỏe, cảnh báo quá hạn / rủi ro), tổng từng cột; kéo thả hoặc chọn “Chuyển đến”; **backend** kiểm tra quyền / điều kiện / trường bắt buộc / checklist / phê duyệt — không đạt thì thẻ **trở về** và hiện lý do; Thắng / Thua không kéo tay (cần nhập thông tin). |
| Dự báo | Kỳ tháng / quý / năm × nhóm theo nhân viên / phòng ban / giai đoạn / ngành / nguồn; Pipeline / Best Case / Commit / Closed Won / Omitted; ba kịch bản (thận trọng, cơ sở, lạc quan); chỉ tiêu, coverage; **snapshot** (thủ công + tự động hằng ngày) và so sánh với hiện tại (cơ hội mới, rời pipeline, dời ngày chốt, đổi giá trị); điều chỉnh của quản lý **bắt buộc lý do** + lịch sử; không đếm trùng. |
| Lịch / Dòng thời gian / Phân tích | Lịch tháng theo ngày dự kiến chốt (mở) / ngày đóng; dòng thời gian từ ngày tạo → ngày dự kiến chốt; phân tích: phễu, theo giai đoạn / nhân viên / phòng ban / ngành / nguồn / nhóm SP, thời gian TB mỗi giai đoạn, thắng / thua theo lý do + đối thủ, chu kỳ bán, dời ngày chốt, sức khỏe, top cơ hội, chiết khấu thắng vs thua, chất lượng dữ liệu. |
| Opportunity 360 | Thanh phải (kéo đổi độ rộng, thu gọn / mở rộng, toàn màn hình, Esc) hoặc trang `/co-hoi/[id]`; đầu trang có hành động thật: sửa, đổi giai đoạn, thêm sản phẩm, tạo báo giá, tạo hợp đồng (khi có báo giá được chấp nhận), tạo công việc / lịch hẹn, ghi nhận cuộc gọi, gửi email (`mailto:`), ghi chú, tải tài liệu, thắng / thua, chuyển người phụ trách. **14 tab**: Tổng quan · Khách hàng & liên hệ · Sản phẩm & CPQ · Báo giá · Hợp đồng & đơn hàng · Deal Room · Công việc & lịch hẹn · Sales Playbook · Đối thủ · Tài chính · Phê duyệt · Hồ sơ & tài liệu · Lịch sử hoạt động · Nhật ký hệ thống (+ tab Chỉnh sửa). |
| Deal Health Score | 0–100 từ 14 yếu tố có thể kiểm chứng (tương tác, thời gian ở giai đoạn, ngày chốt, bước tiếp theo, người ra quyết định, ngân sách, nhu cầu, checklist, báo giá, phản hồi, dời ngày chốt, đối thủ, phê duyệt, biên lợi nhuận) với trọng số / ngưỡng cấu hình được; hiển thị lý do từng yếu tố và hành động đề xuất; yếu tố thiếu dữ liệu **không tính**; cơ hội quá mới → “Chưa đủ dữ liệu”. Không phải xác suất thắng. |
| Buying Committee | Dùng chung `opportunity_contacts` với Contact 360; vai trò chỉ do người dùng gán / xác minh, không suy từ chức danh. |
| CPQ / Báo giá | Dòng sản phẩm: chiết khấu, phí, thuế, giá vốn (cần quyền), tùy chọn, định kỳ, ghi chú; công thức dòng một nơi (`app.line_calc`); giá tối thiểu theo bảng giá, biên lợi nhuận tối thiểu, chiết khấu theo cấp → tự yêu cầu phê duyệt; báo giá khi gửi **chụp bản điều kiện thương mại** (bất biến), mỗi lần là một phiên bản, không cộng giá trị các phiên bản; so sánh phiên bản. |
| Phê duyệt | Chiết khấu, giá dưới mức tối thiểu, biên thấp, điều khoản thanh toán… nhiều cấp (cấp 2 cần quản trị viên), chặn gửi báo giá / tạo hợp đồng khi chưa duyệt, **hết hiệu lực khi điều kiện thay đổi** (dấu vân tay điều kiện), hủy / từ chối kèm ý kiến. |
| Thắng / Thua / Mở lại | Thắng: cần báo giá được khách chấp nhận + lý do + bước bàn giao; Thua: cần mã lý do (lý do khác cần ghi chú) + đối thủ; Mở lại: cần quyền + lý do, tăng bộ đếm, ghi nhật ký; không mở lại khi có hợp đồng đang hiệu lực. |
| Tài chính | Dự toán vs thực tế tách biệt; lợi nhuận gộp / biên chỉ khi có `opportunities.view_cost`; hoa hồng 3 mức (dự kiến → đủ điều kiện → đã chi) theo quy tắc, không tự tạo lương / bút toán. |
| Chuyển đổi | Cơ hội → hợp đồng (từ báo giá chấp nhận) → đơn hàng; **Cơ hội → Dự án**: xem trước (tên, ngày, ngân sách, người quản lý, công việc theo mẫu video) rồi xác nhận; idempotent (mỗi hợp đồng một dự án — chỉ mục duy nhất). |
| Tự động hóa | 12 quy tắc cấu hình được (lâu không hoạt động, quá hạn / sắp chốt, rủi ro cao, thiếu người ra quyết định / ngân sách, báo giá sắp hết hạn, cơ hội lớn, bàn giao khi thắng (tạo công việc), nhắc khi thua, cơ hội gia hạn, snapshot hằng ngày); chỉ tạo thông báo / công việc / snapshot trong ứng dụng; chống trùng (idempotent), nhật ký chạy, “chạy ngay”. |
| Tệp | Tải lên / xem / tải xuống / xóa, phân loại, phiên bản, kiểm tra chữ ký + phần mở rộng + kích thước (≤ 10 MB), mọi lượt tải kiểm tra quyền và ghi nhật ký. |
| Nhật ký | Mọi thay đổi giai đoạn, giá trị, xác suất, ngày chốt, phụ trách, sản phẩm, phê duyệt, tệp, xuất dữ liệu, cấu hình đều vào `audit_logs` + bảng lịch sử riêng. |

## 3. Quyền
| Quyền | Ý nghĩa | system_admin | manager | team_lead | accountant |
|---|---|:-:|:-:|:-:|:-:|
| `crm.view` / `crm.manage` | Xem / tạo, sửa cơ hội (đã có từ trước) | ✔ | ✔ | ✔ (xem + sửa) | ✔ xem |
| `opportunities.close` | Đóng thắng / thua, vào giai đoạn Thắng / Thua | ✔ | ✔ | ✔ | — |
| `opportunities.reopen` | Mở lại cơ hội đã đóng | ✔ | ✔ | — | — |
| `opportunities.view_cost` | Xem giá vốn, chi phí, lợi nhuận, biên | ✔ | ✔ | — | ✔ |
| `opportunities.view_commission` | Xem hoa hồng | ✔ | ✔ | — | — |
| `opportunities.discount` | Đặt chiết khấu | ✔ | ✔ | ✔ | — |
| `opportunities.approve` | Phê duyệt / từ chối (cấp 2 cần quản trị viên) | ✔ | ✔ | — | — |
| `opportunities.forecast_view` | Xem dự báo | ✔ | ✔ | ✔ | ✔ |
| `opportunities.forecast_adjust` | Chụp snapshot, điều chỉnh dự báo | ✔ | ✔ | — | — |
| `opportunities.pipeline_config` | Cấu hình quy trình / giai đoạn / điểm / ngưỡng | ✔ | ✔ | — | — |
| `opportunities.automation` | Cấu hình tự động hóa | ✔ | ✔ | — | — |
| `opportunities.targets` | Đặt chỉ tiêu | ✔ | ✔ | — | — |
Phạm vi xem một cơ hội (`app.can_see_opp`): toàn bộ nếu có `crm.view_all`, hoặc là người phụ trách, thành viên Deal Room, hoặc cơ hội thuộc khách hàng mình được xem. Tất cả kiểm tra ở RLS / RPC (test truy vấn trực tiếp bảng bị từ chối).

## 4. Cơ sở dữ liệu
**Trước:** `opportunities` (stage enum 7 giá trị, `win_probability`, `forecast`, `expected_revenue` từ dòng sản phẩm), `opportunity_products`, `opportunity_contacts`, `quotes`, `quote_items`, `contracts`.
**Sau (thêm):**
- Bảng mới (17): `sales_pipelines`, `pipeline_stages`, `opportunity_stage_history`, `opportunity_changes`, `opportunity_members`, `opportunity_competitors`, `opportunity_checklist_items`, `opportunity_approvals`, `opportunity_costs`, `opportunity_settings`, `opportunity_label_links` (dùng chung nhãn `contact_labels`), `forecast_snapshots`, `forecast_snapshot_lines`, `forecast_adjustments`, `sales_targets`, `commission_rules`, `commission_records`.
- Cột mới trên `opportunities`: `code` (OP0001…), `pipeline_id`, `stage_id`, `stage_changed_at`, `opp_type`, `source_id`, `priority`, `next_step(+_date)`, `closed_on`, `goal`, `problem`, `scope`, `duration_note`, `commercial_terms`, `payment_terms`, `manager_note`, `budget_amount/_verified`, `need_verified`, `win_reason/_note`, `agreed_value`, `lost_reason_code/_note/_competitor`, `reopened_count`, `version` (khóa lạc quan), `won_quote_id`. Cột mới trên `opportunity_products` (chiết khấu, giá vốn, ghi chú, tùy chọn, định kỳ, thứ tự), `quote_items.discount_percent`, `quotes` (bản chụp điều kiện, ngày gửi, phản hồi khách), `price_book_products.min_unit_price`; mở rộng ràng buộc `crm_files`, `automation_rules`, `saved_views`.
- Hàm công khai chính (≈ 52): `opportunity_list / _kpis / _detail / _timeline / _history / _report`, `save_opportunity`, `move_opportunity_stage`, `reopen_opportunity`, `move_opportunities`, `assign_opportunities`, `archive_ / restore_opportunities`, `label_opportunities`, `save_/delete_opportunity_line|cost|member|competitor`, `set_/add_checklist_item`, `request_/decide_/cancel_opportunity_approval`, `log_opportunity_activity`, `save_opportunity_settings`, `save_pipeline`, `save_pipeline_stage`, `delete_pipeline_stage`, `save_opportunity_view`, `log_opportunity_export`, `forecast_view`, `take_forecast_snapshot`, `forecast_compare`, `save_forecast_adjustment`, `save_/delete_sales_target`, `save_commission_rule`, `generate_commissions`, `set_commission_status`, `commission_list`, `opportunity_project_preview`, `convert_opportunity_to_project`, `run_opportunity_automations`, `save_opp_automation_rule`.
- Trigger: `opportunities_before/after` (mã, đồng bộ `stage` ↔ `stage_id`, `closed_on`, khóa phiên bản, lịch sử, nhật ký), `quotes_snapshot`, `quote_items_guard` (báo giá đã phát hành bất biến), `quotes_gate`, `contracts_gate` (chặn khi cần phê duyệt).
- Dữ liệu cũ: backfill pipeline mặc định, `stage_id` theo giai đoạn gần nhất, mã `OP####`, `closed_on`, lịch sử giai đoạn khởi đầu, checklist giai đoạn hiện tại.

### ERD rút gọn
```mermaid
erDiagram
  sales_pipelines ||--o{ pipeline_stages : "có"
  pipeline_stages ||--o{ opportunities : "stage_id"
  accounts ||--o{ opportunities : "khách hàng"
  contacts ||--o{ opportunity_contacts : "Buying Committee"
  opportunities ||--o{ opportunity_contacts : ""
  opportunities ||--o{ opportunity_products : "dòng SP"
  opportunities ||--o{ quotes : "phiên bản"
  quotes ||--o{ quote_items : ""
  quotes ||--o| contracts : "chấp nhận → hợp đồng"
  contracts ||--o| projects : "chuyển đổi (1-1)"
  opportunities ||--o{ opportunity_stage_history : ""
  opportunities ||--o{ opportunity_changes : "giá trị/xác suất/ngày chốt"
  opportunities ||--o{ opportunity_members : "Deal Room"
  opportunities ||--o{ opportunity_competitors : ""
  opportunities ||--o{ opportunity_checklist_items : ""
  opportunities ||--o{ opportunity_approvals : ""
  opportunities ||--o{ opportunity_costs : ""
  opportunities ||--o{ commission_records : ""
  commission_rules ||--o{ commission_records : ""
  forecast_snapshots ||--o{ forecast_snapshot_lines : ""
  opportunities ||--o{ forecast_snapshot_lines : ""
```

## 5. Luồng
**Đổi giai đoạn** (`move_opportunity_stage` ← giao diện đổi giai đoạn / Kanban / hàng loạt): khóa dòng + so khớp `version` → kiểm tra quyền vào giai đoạn (`entry_perm`) → trường bắt buộc (liên hệ, ngày chốt, bước tiếp theo, nhu cầu, ngân sách đã xác minh, có sản phẩm, có báo giá, báo giá đã chấp nhận…) → checklist bắt buộc → phê duyệt (nếu giai đoạn yêu cầu) → ghi lịch sử + nhật ký, đặt lại `stage_changed_at`, cập nhật xác suất theo giai đoạn. Thất bại → báo lý do tiếng Việt, không đổi gì.
**Phê duyệt:** thay đổi dòng / chiết khấu / điều khoản → tính lại `fingerprint` điều kiện → nếu vượt ngưỡng cần yêu cầu phê duyệt → báo giá chuyển “Đã gửi” và hợp đồng bị chặn tới khi có phê duyệt hợp lệ khớp fingerprint hiện tại → sửa điều kiện sau khi duyệt thì bản duyệt cũ hết hiệu lực.
**Chuyển đổi:** báo giá được khách chấp nhận → Thắng (lý do + bàn giao) → hợp đồng (bản nháp; kích hoạt do người có quyền) → xem trước dự án (`opportunity_project_preview`) → xác nhận (`convert_opportunity_to_project`, idempotent) → công việc theo mẫu video.

## 6. Công thức KPI (một nơi: `opportunity_kpis` / `opportunity_rows`)
- **Doanh thu kỳ vọng của cơ hội** = giá trị × xác suất / 100 · **Open Pipeline** = Σ giá trị cơ hội đang mở · **Weighted Pipeline** = Σ doanh thu kỳ vọng cơ hội đang mở.
- **Win Rate** = thắng / (thắng + thua) cùng kỳ · **Conversion** = (cơ hội tạo trong kỳ đã thắng) / (cơ hội tạo trong kỳ) · **Chu kỳ bán TB** = TB (ngày chốt − ngày tạo) cơ hội thắng trong kỳ.
- **Dự báo cơ sở** = Closed Won trong kỳ + Weighted (trừ Omitted) có ngày chốt trong kỳ (+ điều chỉnh của quản lý hiển thị riêng) · **Thận trọng** = Closed Won + toàn bộ giá trị Commit · **Lạc quan** = + Best Case + Pipeline (đủ giá trị).
- **Pipeline Coverage** = Pipeline đủ điều kiện (mở, không Omitted, xác suất > 0, chốt trong kỳ) / (chỉ tiêu − Closed Won); chỉ tiêu đã đạt hoặc chưa đặt → không tính (không chia cho 0).
- **Sales Velocity** = số cơ hội đủ điều kiện × giá trị TB cơ hội thắng × win rate / chu kỳ TB (365 ngày gần nhất); thiếu mẫu hoặc chu kỳ = 0 → không tính.
- Danh sách đầy đủ 25 KPI kèm chú giải trong `src/lib/opp-ui.ts` (`KPIS`).

## 7. Kiểm thử (kết quả thật)
- `tests/db/opportunities360.test.ts`: **21 bài** — pipeline + backfill, tạo / sửa + khóa phiên bản, chặn đổi giai đoạn (trường bắt buộc, checklist), thắng / thua / mở lại, tính dòng (chiết khấu / phí / thuế), phê duyệt (chặn báo giá, hết hiệu lực khi đổi điều kiện, báo giá bất biến), che chi phí / lợi nhuận theo quyền, đối soát KPI với danh sách, lọc AND / OR + Kanban, Deal Health, dự báo / chỉ tiêu / snapshot / điều chỉnh, hoa hồng, phạm vi Deal Room, đối thủ, tệp, thao tác hàng loạt, cổng phê duyệt Kanban, chuyển dự án idempotent, tự động hóa idempotent, báo cáo / xuất. Hiệu năng 3.000 cơ hội (máy kiểm thử): danh sách một trang ≈ 0,9 s, tìm kiếm ≈ 1,2 s, KPI ≈ 1,8–2,2 s, Kanban ≈ 1,1 s.
- `tests/e2e/opportunities360.spec.ts`: **7 bài** — KPI + tìm không dấu + 6 kiểu xem, tạo cơ hội + dòng sản phẩm tính đúng + 15 tab + tạo báo giá, đổi giai đoạn bị chặn + ghi nhận hoạt động + thua → mở lại, dự báo (snapshot, điều chỉnh bắt buộc lý do), xuất CSV chống formula injection + cấu hình + kiểm tra ngưỡng, quyền (CTV / kế toán / trưởng nhóm), giao diện hẹp 390 px không tràn ngang. Đã cập nhật 3 bài cũ (erp: luồng cơ hội → báo giá, Kanban; pricing) theo giao diện mới; dữ liệu demo (`zz-demo`) phủ mọi bảng mới và gỡ sạch.
- Toàn bộ: vitest **226/226** (39 unit + 187 CSDL), `tsc` / `eslint` / `next build` sạch. Playwright: một lần chạy toàn bộ sạch **97/97**; lần chạy cuối **96/97** do bài `work-board` (không thuộc phân hệ này) quá thời gian một lần và **chạy riêng đạt 8/8** — các bài HR / hồ sơ đôi khi chập chờn khi chạy lại không reset CSDL.
- Chưa có kiểm thử riêng cho: tải tệp lớn song song, tranh chấp ghi đồng thời nhiều phiên (chỉ có test khóa phiên bản), kéo thả bằng chuột thật (E2E dùng menu “Chuyển đến” cùng RPC), và ảnh chụp tự động so sánh giao diện.

## 8. Triển khai
1. Gộp nhánh vào `main` → workflow “Cập nhật cơ sở dữ liệu cloud” tự áp dụng 8 migration (hoặc chạy tay workflow đó). Cần extension `unaccent` (đã có từ Contact 360). Migration `…001000` thêm giá trị enum `on_hold` — chạy trong transaction riêng nên không ảnh hưởng các migration sau.
2. Dữ liệu cũ được backfill tự động (pipeline mặc định, `stage_id`, mã OP, lịch sử). Sau khi gộp: vào `/co-hoi/cau-hinh` rà soát trọng số / ngưỡng sức khỏe, mức chiết khấu cần phê duyệt, biên lợi nhuận tối thiểu và bật các quy tắc tự động mong muốn (mặc định tắt trừ khi bật); đặt chỉ tiêu tháng / quý ở chế độ Dự báo.
3. Cấp quyền mới (`opportunities.*`) cho vai trò đặc thù nếu doanh nghiệp đã tùy chỉnh quyền (bảng ở mục 3 là mặc định).
4. Cơ hội đang ở các giai đoạn cũ được ánh xạ sang giai đoạn gần nhất trong quy trình mặc định theo xác suất; kiểm tra lại các cơ hội quan trọng.

## 9. Rollback
Chỉ khi cần gỡ hẳn (mất dữ liệu mới: pipeline cấu hình, phê duyệt, chi phí, đối thủ, dự báo, chỉ tiêu, hoa hồng, lịch sử giai đoạn). **Sao lưu trước**; nên sửa tiến bằng migration mới. Lưu ý: PostgreSQL **không thể xóa giá trị enum** `on_hold` (vô hại nếu để lại).
```sql
-- 1) hàm công khai và trigger
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'opportunity_list','opportunity_kpis','opportunity_detail','opportunity_timeline','opportunity_history','opportunity_report','save_opportunity','move_opportunity_stage','reopen_opportunity','move_opportunities',
    'assign_opportunities','archive_opportunities','restore_opportunities','label_opportunities','save_opportunity_line','delete_opportunity_line','save_opportunity_cost','delete_opportunity_cost',
    'save_opportunity_member','remove_opportunity_member','save_opportunity_competitor','delete_opportunity_competitor','set_checklist_item','add_checklist_item','request_opportunity_approval',
    'decide_opportunity_approval','cancel_opportunity_approval','log_opportunity_activity','save_opportunity_settings','save_pipeline','save_pipeline_stage','delete_pipeline_stage','save_opportunity_view',
    'log_opportunity_export','forecast_view','take_forecast_snapshot','forecast_compare','save_forecast_adjustment','save_sales_target','delete_sales_target','save_commission_rule','generate_commissions',
    'set_commission_status','commission_list','opportunity_project_preview','convert_opportunity_to_project','run_opportunity_automations','save_opp_automation_rule']) loop
    execute 'drop function ' || r.sig; end loop; end $$;
drop trigger if exists opportunities_before on public.opportunities; drop trigger if exists opportunities_after on public.opportunities;
drop trigger if exists quotes_snapshot on public.quotes; drop trigger if exists quotes_gate on public.quotes; drop trigger if exists quote_items_guard on public.quote_items; drop trigger if exists contracts_gate on public.contracts;
drop index if exists public.projects_one_per_contract;
-- 2) bảng mới (kéo theo chính sách RLS)
drop table if exists public.commission_records, public.commission_rules, public.sales_targets, public.forecast_adjustments, public.forecast_snapshot_lines, public.forecast_snapshots, public.opportunity_settings,
  public.opportunity_costs, public.opportunity_approvals, public.opportunity_checklist_items, public.opportunity_competitors, public.opportunity_members, public.opportunity_changes, public.opportunity_stage_history,
  public.opportunity_label_links cascade;
-- 3) cột mới (bỏ pipeline sau cùng vì opportunities.stage_id tham chiếu)
alter table public.opportunities drop column code, drop column stage_id, drop column pipeline_id, drop column stage_changed_at, drop column opp_type, drop column source_id, drop column priority, drop column next_step, drop column next_step_date,
  drop column closed_on, drop column goal, drop column problem, drop column scope, drop column duration_note, drop column commercial_terms, drop column payment_terms, drop column manager_note, drop column budget_amount,
  drop column budget_verified, drop column need_verified, drop column win_reason, drop column win_note, drop column agreed_value, drop column lost_reason_code, drop column lost_reason_note, drop column lost_competitor,
  drop column reopened_count, drop column version, drop column won_quote_id;
drop table if exists public.pipeline_stages, public.sales_pipelines cascade;
alter table public.opportunity_products drop column discount_percent, drop column unit_cost, drop column note, drop column is_optional, drop column recurring, drop column position;
alter table public.quote_items drop column discount_percent;
alter table public.quotes drop column terms_snapshot, drop column sent_at, drop column customer_response, drop column customer_response_at;
alter table public.price_book_products drop column min_unit_price;
delete from public.role_permissions where permission like 'opportunities.%' and permission not in ('opportunities.view');
```
Sau đó: đưa `app.next_no`, `create_quote`, `refresh_quote_prices`, `opp_line_total`, `opp_sync_revenue`, chính sách `opportunities_sel` / `crm_files_sel` và các ràng buộc `crm_files` / `automation_rules` / `saved_views` về bản ở các migration trước 1000, rồi xóa dòng 1000–1007 khỏi bảng theo dõi migration. Đối chiếu danh sách cột thực tế bằng `\d public.opportunities` trước khi chạy.

## 10. Chưa làm / hạn chế (nói rõ, không giả định)
- **Nhập cơ hội từ Excel / CSV chưa có** (đã có xuất CSV / Excel chống formula injection và ghi nhật ký). Trình nhập hiện có chỉ phục vụ khách hàng / liên hệ.
- **Chi nhánh**: chưa có bảng chi nhánh nên không có phạm vi / lọc theo chi nhánh; **đa tiền tệ** chưa có (toàn bộ VND).
- **CPQ nâng cao chưa có:** combo / bundle, chiết khấu theo bậc số lượng, bảng giá riêng từng khách hàng, tính giá theo định kỳ (chỉ gắn nhãn “định kỳ”), phê duyệt giá theo từng sản phẩm riêng lẻ ngoài giá tối thiểu. Dòng “tùy chọn” không cộng vào giá trị và không vào báo giá.
- **Phê duyệt**: tối đa 3 cấp, cấp 2 trở lên chỉ quản trị viên duyệt (chưa cấu hình người duyệt theo cấp / theo giá trị); chưa có ủy quyền duyệt hay hạn xử lý tự leo thang.
- **Playbook BANT / MEDDPICC** chỉ hiển thị phần có dữ liệu thật (ngân sách, người ra quyết định, nhu cầu, thời gian, Economic Buyer, Champion, đối thủ); Metrics / Decision Criteria / Decision Process / Paper Process chưa có trường riêng → hiển thị “Chưa có dữ liệu”. Nội dung Playbook từng giai đoạn do quản trị nhập — chưa có sẵn nội dung mẫu.
- **Tự động hóa chỉ chạy khi có người có quyền xem toàn bộ (`crm.view_all`) mở trang Cơ hội** hoặc bấm “Chạy ngay” (chưa có tác vụ nền định kỳ độc lập); mỗi sự kiện chỉ xử lý một lần. Không gửi email / tin nhắn / ký hợp đồng ra ngoài; không tích hợp e-sign, Zalo, email thật.
- **Công việc phụ thuộc lẫn nhau** chưa có (module Công việc chưa hỗ trợ). Công việc dự án tạo từ mẫu video có sẵn, không tạo thêm loại mẫu khác.
- **Tệp lớn / video**: kho tệp CRM giới hạn 10 MB mỗi tệp; video lớn nên dùng module Video (chưa tích hợp vào Deal Room). Quét mã độc ngoài kiểm tra chữ ký / phần mở rộng / kích thước chưa có.
- Kanban chưa kéo thẳng vào cột Thắng / Thua (cần form nhập lý do / bàn giao); thẻ Kanban và lịch / dòng thời gian hiển thị tối đa 500 cơ hội đầu theo bộ lọc.
- Cơ hội trong tab “Hợp đồng” → trạng thái Thắng qua kích hoạt hợp đồng (đường cũ) vẫn được giữ để tương thích; thắng bằng form mới là đường chính.
- Doanh thu **ghi nhận kế toán** chưa có nghiệp vụ riêng nên báo cáo dự báo chỉ đối chiếu “HĐ đã ký / Đã thu” (từ phiếu thu dự án đã xác nhận), không gọi là doanh thu.
- Giới hạn tốc độ (rate limit) riêng cho API chưa thêm (dựa giới hạn nền tảng); CSRF: server action của Next.js kiểm tra Origin, route tải lên tự kiểm tra Origin.

## 11. Hướng dẫn nhanh cho người dùng
- **Tạo cơ hội:** `Cơ hội → Thêm cơ hội` (chọn khách hàng, tên) → thêm sản phẩm ở tab “Sản phẩm & CPQ” → tạo báo giá → gửi (nếu cần phê duyệt, gửi yêu cầu ở tab “Phê duyệt”).
- **Đổi giai đoạn:** kéo thẻ trên Kanban hoặc dùng “Thay đổi giai đoạn” — nếu thiếu điều kiện, hệ thống nêu rõ cần bổ sung gì (liên hệ, ngày chốt, checklist…).
- **Thắng / Thua:** “Đánh dấu thắng” cần báo giá được khách chấp nhận; “Đánh dấu thua” cần lý do. Mở lại cần quyền và ghi lý do.
- **Dự báo:** chế độ “Dự báo” → chọn kỳ / nhóm; “Chụp snapshot” trước mỗi buổi họp pipeline để so sánh; điều chỉnh của quản lý cần lý do.
- **Điểm sức khỏe:** mở tab “Tổng quan” để xem từng yếu tố và hành động đề xuất; không có dữ liệu thì không chấm.
