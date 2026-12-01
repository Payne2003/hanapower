# Enterprise Sales Management 360 — Báo giá · Hợp đồng · Đơn hàng · Báo cáo bán hàng

Tài liệu sống của chương trình nâng cấp 4 phân hệ bán hàng. Căn cứ hiện trạng: [`ban-hang-360-audit.md`](ban-hang-360-audit.md). Nhánh phát triển: `claude/internal-task-management-app-mau8my`.
Nguyên tắc chung (đã áp dụng ở mọi phần dưới): một nguồn sự thật cho mỗi loại dữ liệu; mọi công thức KPI ở **Metric Registry** (`metric_definitions`); tiền tính ở CSDL bằng `numeric` và một công thức dòng duy nhất `app.line_calc`;
quyền kiểm ở CSDL (RLS + RPC `security definer`), giao diện chỉ ẩn / hiện; không tạo bút toán kế toán; không gửi email / ký số / thanh toán ra ngoài; không dữ liệu giả.

## Tình trạng thực hiện

| Phần | Trạng thái | Ghi chú |
|---|---|---|
| Audit | Xong | `docs/ban-hang-360-audit.md` |
| Nền tảng dùng chung (Metric Registry, cấu hình bán hàng, quyền, tệp, lưới dữ liệu, view đã lưu) | Xong | migration `…001010`–`…001016` |
| **Báo giá — Quotation 360 & CPQ** | Xong (có kiểm thử) | mục 1 |
| **Hợp đồng — Contract 360 & CLM** | Xong (có kiểm thử) | mục 2 |
| **Đơn hàng — Order Management 360** | Xong (có kiểm thử) | mục 3 |
| Tích hợp Finance / đối soát | Đã có đối soát hợp đồng ↔ lịch thanh toán ↔ mốc ↔ thu tiền (chỉ đọc) | mục 2.7 |
| **Báo cáo bán hàng — Sales Intelligence Center** | Xong phần phân tích + trình tạo báo cáo (có kiểm thử) | mục 4 |
| Automation engine dùng chung, đo hiệu năng trước / sau, E2E 25 bước liền mạch, ảnh chụp màn hình 4 phân hệ | **Chưa làm** (xem mục 5) | — |

---

## 1. Báo giá (Quotation 360 & CPQ)

Chi tiết lưu trong mã: migration `…001012_quote_360` → `…001015_quote_360_detail`, giao diện `/bao-gia`, `src/components/quotes/*`, kiểm thử `tests/db/quotes360.test.ts` (14), `tests/e2e/quotes360.spec.ts` (6).
Tóm tắt: chuỗi phiên bản bất biến (`root_id`/`parent_id`, KPI chỉ tính bản mới nhất), giá tính ở backend (`quote_price_preview` / `save_quote`), phê duyệt nhiều cấp theo phiên bản (`quote_approvals` + dấu vân tay nội dung, người gửi không tự duyệt),
phát hành khóa nội dung, phản hồi khách có bằng chứng (`quote_acceptances`), tạo hợp đồng từ báo giá được chấp nhận, PDF nhiều trang, xuất CSV / Excel có ghi nhật ký, cấu hình ngưỡng phê duyệt ở `/bao-gia/cau-hinh`.

## 2. Hợp đồng (Contract 360 & CLM)

### 2.1 Chức năng đã làm (đều chạy thật)
- **Danh sách `/hop-dong`**: 20 KPI từ Metric Registry (tooltip công thức / nguồn / kỳ / loại trừ, bấm → danh sách đã lọc), 12 góc nhìn nhanh, tìm không dấu, bộ lọc AND/OR phía máy chủ, cột tùy chỉnh (lưu theo người dùng), góc nhìn đã lưu, phân trang server, xuất CSV / Excel (quyền `crm.export`, ghi `contract.export`; cột giá vốn / lợi nhuận chỉ khi có `contracts.view_cost`).
- **Contract 360** (thanh phải thay đổi độ rộng / toàn màn hình, hoặc `/hop-dong/{id}`): 15 tab — Tổng quan, Thông tin pháp lý, Sản phẩm & dịch vụ, Điều khoản, Phiên bản & phụ lục, Phê duyệt & chữ ký, Nghĩa vụ, Đơn hàng & dự án, Nghiệm thu, Thanh toán & công nợ (cần `sales.view_finance`), Chi phí & lợi nhuận (cần `contracts.view_cost`), Rủi ro, Gia hạn, Tài liệu, Lịch sử & audit.
- **Lập hợp đồng từ báo giá** (`create_contract`): kế thừa tên pháp lý / MST / địa chỉ / người đại diện từ khách hàng, dòng sản phẩm, điều khoản (phạm vi, nghiệm thu, thanh toán, thời gian, số lần chỉnh sửa), lịch thanh toán và đặt cọc từ báo giá. Mỗi cơ hội chỉ một hợp đồng đang mở.
- **Soạn thảo** (`/hop-dong/{id}/soan-thao`): thông tin pháp lý, điều khoản, dòng, lịch thanh toán; khóa lạc quan (`stamp`), cảnh báo thay đổi chưa lưu; giá trị do backend tính.
- **Pháp chế → phê duyệt → chữ ký → kích hoạt**: xem 2.4. Hợp đồng đã ký / có hiệu lực **không sửa trực tiếp** (trigger CSDL) — dùng phụ lục.
- **Phụ lục** (giá, số lượng, thời hạn, phạm vi, gia hạn): nháp → duyệt → ký (kèm tệp) → hiệu lực; mỗi phụ lục chỉ cộng **một lần** (idempotent); không cho giá trị hiện hành thấp hơn giá trị đã nghiệm thu.
- **Nghĩa vụ ↔ công việc**: tạo nghĩa vụ (có người phụ trách thì tạo công việc liên kết); hoàn thành công việc → nghĩa vụ hoàn thành (trigger). Quá hạn → tín hiệu rủi ro.
- **Nghiệm thu** (`contract_acceptances` là sổ cái duy nhất, có `order_item_id` để phân hệ Đơn hàng dùng lại, không ghi trùng): không vượt số lượng / giá trị cam kết; từ chối / yêu cầu chỉnh sửa phải có lý do.
- **Thanh toán & đối soát**: cập nhật trạng thái đợt thu (`finance.manage`), `contract_reconcile` (chỉ đọc) phát hiện lệch dòng ↔ giá trị ↔ lịch thanh toán ↔ mốc dự án.
- **Vòng đời**: tạm dừng / tiếp tục / tranh chấp / chấm dứt / hoàn thành / thanh lý (điều kiện kiểm ở CSDL), `expire_contracts` (hết hạn không đồng nghĩa hoàn thành).
- **Gia hạn**: Trung tâm gia hạn `/hop-dong/gia-han` (theo mốc ngày cấu hình), tạo cơ hội gia hạn (idempotent), phụ lục gia hạn, hợp đồng gia hạn.
- **Mẫu & thư viện điều khoản** `/hop-dong/mau`: có phiên bản; chỉ nội dung **pháp chế đã phê duyệt** mới áp dụng được; hệ thống không tự soạn điều khoản pháp lý.
- **Cấu hình** `/hop-dong/cau-hinh`: chuỗi phê duyệt 5 bước (Kinh doanh → Sản xuất → Pháp chế → Tài chính → Giám đốc), điều kiện theo giá trị / điều khoản khác báo giá; công tắc “kích hoạt nghiêm ngặt”.
- **PDF** `/hop-dong/{id}/pdf`: dùng dữ liệu hợp đồng thật (dòng, lịch thanh toán, điều khoản, phụ lục có hiệu lực, ngày ký đã ghi nhận).

### 2.2 Cơ sở dữ liệu (thêm mới, tương thích ngược)
Migration `20261127001020_contract_360` (cấu trúc), `…001021_contract_360_read` (đọc / KPI / kiểm tra điều kiện / rủi ro), `…001022_contract_360_write` (ghi).
- Bảng mới: `contract_items`, `contract_payment_lines`, `contract_amendments`, `contract_signatures`, `contract_approvals`, `contract_obligations`, `contract_acceptances`, `contract_templates`, `contract_clauses` (RLS qua `app.can_see_contract`).
- `contracts` thêm cột: `version`, `legal_stage`, thông tin pháp lý khách (`customer_legal_name`, `customer_tax_code`, `customer_address`, `customer_rep_*`), điều khoản (`scope_of_work`, `acceptance_criteria`, `payment_terms`, `ip_terms`, `termination_terms`, `confidentiality_terms`, `warranty_months`, `delivery_days`, `revision_limit`), đặt cọc, mốc thời gian (`activated_at`, `completed_at`, `liquidated_at`, `terminated_at`), lý do tạm dừng / chấm dứt / tranh chấp, `renewal_of`, `renewal_opp_id`.
- Enum `contract_status`: thêm `completed`, `liquidated`, `suspended`, `disputed` (giữ nguyên giá trị cũ). Dữ liệu cũ được điền `legal_stage`, dòng hợp đồng, thông tin pháp lý một lần.
- `sales_settings`: thêm `contract_approval`, `risk_weights`, `strict_contract_activation`.
- Trigger bảo vệ: dòng / lịch thanh toán của hợp đồng đã ký không sửa trực tiếp (tài chính vẫn cập nhật được **trạng thái thu tiền**, không đổi số tiền / tỷ lệ / điều kiện); chữ ký và nghiệm thu không xóa; tệp bằng chứng chữ ký không xóa.

### 2.3 RPC (API) — tất cả `security definer`, `search_path = ''`, kiểm quyền trong hàm
Đọc: `contract_list`, `contract_kpis`, `contract_detail`, `contract_history`, `contract_reconcile`.
Ghi: `create_contract`, `save_contract`, `contract_send_to_legal`, `contract_legal_review`, `submit_contract`, `decide_contract_approval`, `withdraw_contract_approval`, `record_contract_signature`, `verify_contract_signature`, `activate_contract`, `set_contract_status` (tương thích đường cũ), `save_contract_amendment`, `decide_contract_amendment`, `save_contract_obligation`, `set_contract_obligation_status`, `record_contract_acceptance`, `update_contract_payment`, `contract_lifecycle`, `expire_contracts`, `contract_renewal`, `save_contract_template`, `approve_contract_template`, `save_contract_clause`, `approve_contract_clause`, `apply_contract_template`, `set_contract_strict`, `save_contract_settings`.
Route Next.js: `/hop-dong/xuat` (xuất), `/hop-dong/tep/[id]` (tải tệp, kiểm quyền + ghi nhật ký), `/hop-dong/tep/tai-len`, `/hop-dong/[id]/pdf`.

### 2.4 Máy trạng thái và luồng
```
legal_stage:  draft/drafting → legal_review → negotiating → approval → pending_signature → signed → effective
status:       draft ──(activate)──► active ──► completed ──► liquidated
                │  └─(chữ ký đủ, chưa đến ngày hiệu lực)► pending ──► active
                └► cancelled        active ◄──► suspended / disputed ──► terminated;   active ──(hết hạn)► expired ──► completed/liquidated
```
1. **Gửi pháp chế** (`contract_send_to_legal`) → **pháp chế xác nhận** (`contracts.legal`): đạt → `negotiating`; không đạt → quay lại `drafting` kèm ý kiến.
2. **Gửi duyệt** (`submit_contract`): kiểm điều kiện (dòng, thông tin pháp lý, ngày, lịch thanh toán khớp giá trị, pháp chế đã kiểm tra); các bước áp dụng tính từ cấu hình (giá trị vượt ngưỡng, điều khoản khác báo giá…). Duyệt tuần tự, **người gửi không tự duyệt** (trừ quyền giám đốc); nội dung đổi sau khi duyệt (dấu vân tay) thì phải duyệt lại.
3. **Chữ ký**: `record_contract_signature` chỉ nhận khi đã duyệt đủ và **có tệp đã ký** (phương thức ký số chỉ lưu mã tham chiếu nhà cung cấp, không giả lập); lưu mã băm tệp; `verify_contract_signature` (pháp chế) kiểm tra lại mã băm — tệp bị thay đổi → chữ ký bị từ chối.
4. **Kích hoạt** (`activate_contract`): cần cả hai bên có chữ ký đã xác minh, phê duyệt hoàn tất đúng nội dung hiện tại, pháp chế đã kiểm tra, đến ngày hiệu lực, đủ đặt cọc nếu bắt buộc. **Idempotent** (kích hoạt lại không làm gì thêm); chuyển cơ hội sang Thắng một lần; nếu có `app.create_order_from_contract` thì tạo đơn (sẽ có ở phần Đơn hàng). Đường cũ `set_contract_status` vẫn dùng được khi “kích hoạt nghiêm ngặt” tắt.

### 2.5 Ma trận quyền (hợp đồng)
| Quyền | system_admin | manager | accountant | team_lead | khác |
|---|---|---|---|---|---|
| `crm.view` / xem hợp đồng (theo phạm vi cơ hội) | ✔ | ✔ | ✔ (xem tất cả) | ✔ | Không (CTV: không) |
| `contracts.approve` · `orders.manage` (duyệt kinh doanh / sản xuất) | ✔ | ✔ | contracts.approve | — | — |
| `contracts.legal` (pháp chế, xác minh chữ ký, phê duyệt mẫu) | ✔ | ✔ | — | — | — |
| `contracts.sign_record` · `contracts.activate` · `contracts.amend` | ✔ | ✔ | — | — | — |
| `contracts.approve_finance` · `contracts.approve_exec` | ✔ | ✔ | finance | — | — |
| `contracts.view_cost` (giá vốn, lợi nhuận) | ✔ | ✔ | ✔ | — | — |
| `sales.view_finance` (công nợ, đối soát) · `finance.manage` (cập nhật thu tiền) | ✔ | ✔ | ✔ | — | — |
| `contracts.terminate` · `contracts.config` · `sales.config` | ✔ | ✔ | — | — | — |
(Chi tiết cấp quyền ở `…001011_sales360_foundation.sql`; vai trò tùy biến chỉnh ở màn hình phân quyền.)

### 2.6 Công thức KPI (Metric Registry, domain `contract` — một nơi: `app.contract_rows` / `contract_kpis`)
- Giá trị hiện hành = giá trị ban đầu + Σ phụ lục **đã có hiệu lực** (mỗi phụ lục một lần).
- Tổng giá trị hợp đồng = Σ hiện hành (trừ nháp / chấm dứt). Chờ duyệt / chờ ký / chờ hiệu lực / đang hiệu lực / sắp hết hạn (≤ mốc cấu hình) / hết hạn / chờ nghiệm thu / hoàn thành / thanh lý — đếm theo trạng thái + trục pháp lý.
- Giá trị đã nghiệm thu = Σ `contract_acceptances` trạng thái “chấp nhận” (một sổ cái, không cộng trùng với đơn hàng).
- Đã xuất hóa đơn / đã thu / công nợ phải thu: từ mốc dự án và thu tiền đã xác nhận của Finance; công nợ = mốc đã nghiệm thu chưa thanh toán. Chỉ người có `sales.view_finance` thấy.
- Lợi nhuận dự kiến = giá trị hiện hành − ngân sách chi phí dự án; lợi nhuận thực tế = doanh thu đã xác nhận − chi phí đã duyệt; thiếu dữ liệu thì hiển thị “Chưa có dữ liệu”.
- Điểm rủi ro (0–100) = Σ trọng số các tín hiệu **có nguồn**: thiếu chữ ký, thiếu phê duyệt, nghĩa vụ quá hạn, thanh toán quá hạn, sắp hết hạn, chưa nghiệm thu, vượt ngân sách, tranh chấp, giảm biên (trọng số trong `sales_settings.risk_weights`).

### 2.7 Đồng bộ với Finance (không tạo bút toán)
`contract_payment_lines` ↔ `project_milestones` (liên kết `milestone_id`) ↔ `incomes` đã xác nhận. `contract_reconcile` chỉ đọc, liệt kê lệch: dòng ≠ giá trị gốc; lịch thanh toán ≠ giá trị hiện hành (sau phụ lục cần cập nhật lịch); mốc ≠ giá trị; đợt đã xuất hóa đơn / thu mà chưa gắn mốc; nghiệm thu > giá trị hợp đồng. Doanh thu kế toán vẫn lấy từ phiếu thu đã xác nhận.

### 2.8 Kiểm thử đã chạy (kết quả thật, môi trường cục bộ)
- `tests/db/contracts360.test.ts` — 13 bài (kế thừa từ báo giá; phê duyệt / người gửi không tự duyệt; chữ ký cần bằng chứng + toàn vẹn; kích hoạt idempotent; đặt cọc; phụ lục không cộng trùng; nghiệm thu không vượt cam kết; nghĩa vụ ↔ công việc; vòng đời / thanh lý; gia hạn idempotent; đối soát; KPI = danh sách + ẩn cột theo quyền; tương thích đường cũ; mẫu cần pháp chế).
- `tests/e2e/contracts360.spec.ts` — 10 bài qua trình duyệt (danh sách / KPI / xuất; soạn thảo; pháp chế → duyệt → ký → xác minh → kích hoạt; phụ lục; nghĩa vụ + nghiệm thu; thanh toán + đối soát; mẫu / gia hạn / cấu hình; phân quyền + giao diện hẹp).
- Toàn bộ `vitest`: 253/253. `tsc`, `eslint`, `next build` sạch.

### 2.9 Rollback
Migration chỉ **thêm** (cột / bảng / enum / hàm); dữ liệu cũ giữ nguyên. Quay lại phiên bản trước: triển khai lại mã cũ — các hàm `create_contract`, `set_contract_status` giữ chữ ký cũ nên bản mã cũ vẫn chạy với CSDL mới. Gỡ hẳn (chỉ khi chưa có dữ liệu mới, cần sao lưu trước): `drop table public.contract_clauses, contract_templates, contract_acceptances, contract_obligations, contract_approvals, contract_signatures, contract_amendments, contract_payment_lines, contract_items cascade;` rồi bỏ các cột mới của `contracts` và `sales_settings`. Enum không gỡ được giá trị (Postgres) — để nguyên vô hại.

### 2.10 Chưa làm / hạn chế (nói rõ)
- Không có thực thể **hóa đơn** riêng (dùng `invoice_no` ở đợt thanh toán / mốc), không ghi nhận doanh thu theo kỳ, đa tiền tệ, chi nhánh.
- Ký số chỉ lưu **bằng chứng + mã tham chiếu nhà cung cấp**; chưa tích hợp nhà cung cấp chữ ký số, không gửi email.
- “Kích hoạt nghiêm ngặt” mặc định **tắt** để giữ tương thích dữ liệu / luồng cũ — quản trị bật ở Cấu hình hợp đồng.
- Mẫu hợp đồng là văn bản điều khoản do pháp chế nhập; chưa có trình soạn văn bản có định dạng / đối chiếu phiên bản từng điều khoản.
- Công việc không có phụ thuộc; không có gửi nhắc ra ngoài ứng dụng (chỉ thông báo trong ứng dụng).


---

## 3. Đơn hàng (Order Management 360)

Migration `…001030_order_360` (cấu trúc), `…001031_order_360_read` (đọc / KPI / chi tiết / tải công việc), `…001032_order_360_write` (ghi). Giao diện `/don-hang`, `src/components/orders/*`. Kiểm thử: `tests/db/orders360.test.ts` (11), `tests/e2e/orders360.spec.ts` (9).

- **Phân bổ từ hợp đồng**: `create_order_from_contract` chọn dòng + số lượng; tổng phân bổ các đơn **không vượt** số lượng cam kết (trigger khóa dòng hợp đồng, chặn cả khi hai người cùng tạo); **idempotent** theo khóa yêu cầu (bấm lại không tạo trùng); hủy đơn giải phóng số lượng. `create_order` / `set_order_status` cũ vẫn dùng được (phân bổ toàn bộ phần còn lại).
- **Trạng thái đơn do hệ thống suy ra từ trạng thái các dòng** (chờ sản xuất → đang sản xuất → QC → chờ khách duyệt → chỉnh sửa → bàn giao từng phần / hoàn tất → nghiệm thu); người dùng chỉ xác nhận / tạm dừng (có lý do) / hủy (có lý do, chặn khi đã bàn giao / nghiệm thu) / hoàn thành.
- **WBS ↔ công việc**: lập kế hoạch mặc định (idempotent, kèm bảng kiểm QC chuẩn), đầu việc có người phụ trách tạo công việc liên kết; hoàn thành công việc → đầu việc hoàn thành; tiến độ = tỷ trọng đầu việc xong. Không chuyển QC khi còn đầu việc sản xuất; không gửi khách duyệt khi mục QC bắt buộc chưa đạt; QC không đạt quay lại sản xuất.
- **Video / dự án dùng lại mô-đun hiện có**: tạo video từ dòng (`create_video`) hoặc gắn video có sẵn (mỗi video một dòng); dự án liên kết theo hợp đồng.
- **Chỉnh sửa**: đếm theo dòng so với số lần cam kết trong hợp đồng; vượt cam kết đánh dấu “phát sinh” (không tự tính thêm tiền — cần phụ lục); xử lý xong phải QC lại.
- **Bàn giao → nghiệm thu**: bàn giao theo số lượng; nghiệm thu không vượt số đã bàn giao, ghi vào **sổ nghiệm thu chung** `contract_acceptances` (kèm `order_item_id`) nên hợp đồng và đơn hàng thấy cùng một số, không cộng trùng.
- **Chi phí / lợi nhuận**: chi phí thực tế = chi phí đã duyệt gắn trực tiếp video của đơn; chi phí cấp dự án chưa gắn video **không chia vào đơn** (hiển thị riêng). Thiếu dữ liệu → “Chưa có dữ liệu”.
- **Nguồn lực**: giờ kế hoạch theo người; tải công việc trải đều ngày làm việc, năng lực chuẩn 8 giờ/ngày (chưa trừ nghỉ phép / ngày lễ).
- **Kiểu xem**: danh sách (lưới dùng chung), bảng trạng thái (chỉ đọc vì trạng thái do hệ thống suy ra), lịch theo hạn giao, dòng thời gian; trang riêng: Bảng sản xuất, Trung tâm bàn giao, Tải công việc.
- 19 KPI trong Metric Registry (`order.*`); xuất CSV / Excel có ghi nhật ký; ẩn giá vốn / chi phí / lợi nhuận khi không có `orders.view_cost`.
- Dữ liệu cũ: mỗi đơn hàng cũ có một dòng “dữ liệu cũ” (không tính vào phân bổ hợp đồng). Kích hoạt hợp đồng **không** tự tạo đơn (tạo đơn là thao tác có chủ đích).
- Rollback: chỉ thêm bảng / cột / hàm; gỡ bằng `drop table order_deliveries, order_revisions, order_qc_checks, order_resources, order_wbs, order_items cascade` rồi bỏ các cột mới của `orders` (cần sao lưu; nghiệm thu đã ghi vào `contract_acceptances` giữ nguyên).

## 4. Báo cáo bán hàng (Sales Intelligence Center)

Migration `…001040_sales_bi`, `…001041_sales_bi_builder`; giao diện `/bao-cao-ban-hang`; kiểm thử `tests/db/sales-bi.test.ts` (6), `tests/e2e/sales-bi.spec.ts` (7). Báo cáo **chỉ đọc**, không tạo / sửa bút toán.

- **Ba khái niệm tách bạch, không cộng với nhau**: *Doanh số ký* (hợp đồng kích hoạt trong kỳ; phụ lục có hiệu lực tính riêng) · *Giá trị nghiệm thu* (sổ nghiệm thu chung) · *Thực thu* (phiếu thu đã xác nhận ở Finance, cần `sales.view_finance`). Không phải doanh thu kế toán.
- **Điều hành**: 12 chỉ số có chú giải (Metric Registry domain `sales`), so sánh kỳ trước / cùng kỳ năm trước (cùng số ngày), chuỗi 12 tháng; kỳ tùy chọn ≤ 800 ngày, kỳ sai bị CSDL từ chối.
- **Phễu cohort + dự báo kịch bản** (tái dùng `opportunity_report`, `forecast_view`): cohort = cơ hội tạo trong kỳ, bước đếm theo lịch sử chuyển giai đoạn; kịch bản Thận trọng / Cơ sở / Lạc quan; snapshot và điều chỉnh có lý do làm ở trang Cơ hội.
- **Khách hàng** (top, mức tập trung, khách mới / quay lại), **nhân viên** (doanh số, thắng / thua, chu kỳ, pipeline, chỉ tiêu), **sản phẩm** (giá trị, biên lợi nhuận khi có quyền giá vốn), **sản xuất** (đúng hạn, chu kỳ, chỉnh sửa, tồn đọng).
- **Công nợ** (nhóm tuổi nợ khớp tổng) và **dòng tiền 13 tuần** tách *có căn cứ* (mốc đã nghiệm thu chưa thu) / *theo lịch* (đợt thanh toán chưa nghiệm thu) / *giả định* (cơ hội cam kết × xác suất) — không cộng lẫn.
- **Trình tạo báo cáo có kiểm soát**: chỉ chọn nguồn (hợp đồng / đơn hàng / báo cáo giá / cơ hội), tối đa 2 chiều, tối đa 6 chỉ số trong **danh sách trắng**; câu lệnh ghép từ biểu thức cố định, giá trị lọc truyền qua tham số (đã kiểm thử chống chèn SQL); chỉ số giá vốn / tài chính bị chặn khi thiếu quyền; chạy và xuất đều ghi nhật ký (`report.run`, `report.export`). Cần `sales.report_builder`.
- **Không có “AI insights”**: hệ thống chưa có dịch vụ AI nên không sinh nhận định / số liệu nào ngoài dữ liệu; trang nêu rõ điều này.

## 5. Chưa làm (nói rõ, không đánh dấu xong)
- **Automation engine dùng chung** (trigger / điều kiện / hành động, nhật ký thực thi, thử lại) cho báo giá / hợp đồng / đơn hàng: mới có các tự động riêng đã nêu (nhắc hết hạn hợp đồng ở Trung tâm gia hạn, thông báo khi duyệt / xác nhận); chưa có engine cấu hình được.
- **Đo hiệu năng trước / sau** và báo cáo tải: chưa thực hiện, chưa tuyên bố ngưỡng nào.
- **E2E 25 bước liền mạch** từ cơ hội đến thu tiền trong một kịch bản: mới có E2E theo từng phân hệ (báo giá 6, hợp đồng 10, đơn hàng 9, báo cáo 7) + luồng cũ.
- **Ảnh chụp màn hình** 4 phân hệ và hướng dẫn người dùng chi tiết: chưa chụp.
- Trình tạo báo cáo chưa lưu cấu hình riêng (chia sẻ bằng URL); chưa có hóa đơn riêng, đa tiền tệ, chi nhánh, combo / bậc số lượng.
