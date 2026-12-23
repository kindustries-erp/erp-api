# Hóa đơn nháp Viettel SInvoice từ phiếu dịch vụ garage: Kế Hoạch Triển Khai (erp-api)

Tạo hóa đơn nháp trên Viettel SInvoice (tài liệu webservice v2.46) từ phiếu dịch vụ garage V2, cho người mua là khách hàng và bảo hiểm.

Track: N/A (tính năng mới trong module V2 `cases-garage` + engine dùng chung)
Structure: /erp-api-structure
Consistency Check: đạt
Hướng dẫn: cần, làm ở plan erp-web
Plane: không theo dõi (user chưa chọn; tạo sau nếu cần)
RequestFeedback: false (đã OK 2026-12-21)

## 🔎 Tiền lệ trên Plane
- Không có (tìm "SInvoice", "Viettel", "hóa đơn nháp" ngày 2026-12-21) · Quyết định: tạo mới

## 📝 Spec
- **Mục tiêu**: bấm nút trên phiếu để tạo nháp hóa đơn trên SInvoice; đã tạo thì mở lại nháp cũ.
- **Quyết định của user (2026-12-21)**: cả khách hàng và bảo hiểm; điều kiện `quote.wantsInvoice`, dòng lấy từ `case_invoice_lines_garage` khi `separateInvoiceLines` bật, ngược lại dòng thực làm; chiết khấu trừ thẳng vào đơn giá; tạo khi bấm, đã có thì mở cái cũ; một bộ MST/mẫu/ký hiệu chung; client V2 mới, giữ `sinvoice_configs` và bổ sung cột.
- **Giả định đã duyệt**: nháp khách hàng dùng cùng bộ dòng chia tỷ lệ theo phần khách trả; "mở link cũ" = PDF dựng lại từ payload đã lưu + link vinvoice; không sửa cấu hình thật trên staging, smoke dùng TK test `0100109106-899` qua env; người mua bảo hiểm = `payer_name`, `insurer_tax_code`, `insurer_address`.
- **Ngoài phạm vi**: cron đồng bộ trạng thái (chờ user hỏi Viettel về webhook, 2026-12-21); phát hành qua API, điều chỉnh/thay thế, cron đồng bộ, mã hóa mật khẩu, UI web.

| AC | Nội dung | Task |
| :--- | :--- | :--- |
| AC-1 | Chỉ phiếu `wantsInvoice` mới tạo được (400) | 2.2.1, 2.2.2 |
| AC-2 | Chọn bộ dòng; chiết khấu trừ vào đơn giá | 2.1.2, 2.2.1 |
| AC-3 | Bảo hiểm = `insurer_receivable_amount`, khách = `customer_receivable_amount`; xe thường chỉ khách = `total_amount_with_tax` | 2.2.1, 2.2.2 |
| AC-4 | Bấm lại trả nháp cũ, đồng thời không tạo trùng, FAILED cho tạo lại với uuid mới | 1.2.1, 2.2.2, 3.1.1 |
| AC-5 | Payload đúng v2.46, chạy được TK test | 2.1.1, 2.1.2, 3.1.1 |
| AC-6 | Config thêm mẫu/ký hiệu/loại, response che mật khẩu | 1.1.1, 2.3.2 |
| AC-7 | Làm mới theo uuid lấy số hóa đơn | 2.2.2, 3.1.1 |

## 🏛️ Thiết kế kỹ thuật
- `sinvoice_configs` + `template_code varchar(20)`, `invoice_series varchar(25)`, `invoice_type varchar(10) default '1'`.
- Bảng `case_einvoice_drafts_garage`: `id`, `case_id` FK CASCADE, `buyer_role` (CUSTOMER/INSURER), `transaction_uuid varchar(36)` UNIQUE, `supplier_tax_code`, `template_code`, `invoice_series`, `status` (PENDING/SENT/ISSUED/FAILED), `total_amount_with_tax`, `request_payload`, `response_payload`, `error_message`, `invoice_no`, `reservation_code`, `issued_at`, `attempt`, `is_deleted`, `created_by`, `created_at`, `updated_at`; unique một phần `(case_id, buyer_role)` where not deleted and status <> FAILED.
- Route `api/v2/cases-garage`: `GET :id/einvoice-drafts`, `POST :id/einvoice-drafts {buyerRole}`, `POST :id/einvoice-drafts/preview`, `GET :id/einvoice-drafts/:draftId/pdf`, `POST :id/einvoice-drafts/:draftId/refresh`.
- Luồng tạo: tx + `pessimistic_write` phiếu → kiểm → có nháp sống thì trả → chọn dòng, chia tỷ lệ (`draftInvoiceLinesFromActual`, làm tròn đồng) → insert PENDING → commit → gọi Viettel ngoài tx (90s) → SENT/FAILED → audit.
- Hành vi Viettel đã kiểm trên TK test: xem memory `viettel-sinvoice-draft-behavior` (uuid không dùng lại được; tra uuid thấy cả nháp; lỗi 2 dạng).
- Rollback: `down` migration; code tách riêng, không chạm tiền/công nợ phiếu.

## 📋 Task Breakdown 3 Cấp & DoD

### Phase 1 – Database
- [x] **Task 1.1.1: Entity `CaseEinvoiceDraftGarage` + 3 cột `SinvoiceConfig`** — Verify: `bunx tsc --noEmit`
- [x] **Task 1.2.1: Migration up/down + đăng ký data-source** — Verify: `bun run migration:run` (báo DB trước)

### Phase 2 – API
- [x] **Task 2.1.1: Engine `src/v2/core/engines/sinvoice/` types + client** — Verify: `bunx jest src/v2/core/engines/sinvoice`
- [x] **Task 2.1.2: `sinvoice-payload.builder.ts` + spec** — Verify: jest spec
- [x] **Task 2.2.1: `case-einvoice-draft.helper.ts` (chọn dòng, tiền theo vai trò) + spec** — Verify: jest spec
- [x] **Task 2.2.2: `CaseEinvoiceDraftService` + integration spec** — Verify: jest integration spec
- [x] **Task 2.3.1: Controller + DTO + RBAC + module + spec** — Verify: jest controller spec
- [x] **Task 2.3.2: Config V1 nhận 3 trường, che mật khẩu** — Verify: `bunx jest --findRelatedTests src/sinvoice/sinvoice.service.ts`

### Phase 3 – QC
- [/] **Task 3.1.1: Smoke `test/smoke/case-einvoice-draft.smoke.mjs` (TK test) + commit/push/CI xanh**
- [x] **Task 3.2.1: Cập nhật skill `cases-garage` + ghi chú engine `sinvoice`**

## ⏸️ Session Checkpoint (Tạm dừng lúc: 2026-12-21 12:05)
- **Active Task**: `Task 3.1.1: Smoke + commit/push/CI` (`[/] In Progress`) – smoke xong, chờ user cho commit/push.
- **Phát sinh (user yêu cầu 2026-12-21)**: xác thực SInvoice bằng API key (`APP-KID`, `X-KID`, `X-API-KEY`), cột `sinvoice_configs.app_kid` (migration `20261221130000`, đã chạy `erp_greenway_staging`); xử lý `NOT_FOUND_DATA`; chặn sớm MST người mua thiếu địa chỉ.
- **Bằng chứng**: smoke `E2E_SINVOICE_LIVE=1` trên TK test 509 bằng API key (mẫu 1/337, ký hiệu K26TGZ), API riêng port 10009 cron tắt: PASS 16/16.
- **Việc chưa xong**: commit/push; web follow-up (khối Hóa đơn điện tử trên drawer phiếu; trang cấu hình SInvoice thêm mẫu/ký hiệu/loại/APP-KID/API key, không còn nhận mật khẩu và API key từ GET – dùng `hasPassword`, `hasAppKey`); cron đồng bộ chờ Viettel trả lời webhook.

### 2026-12-21: cấu hình SInvoice qua env

- [x] `sinvoice-credentials.reader.ts`: đọc env `SINVOICE_*` trước (bật bằng `SINVOICE_SUPPLIER_TAX_CODE`), không có mới đọc `sinvoice_configs`; bỏ bộ `SINVOICE_TEST_*`.
- [x] `.env.example` thêm placeholder; skill cases-garage mục 2d và ghi chú smoke cập nhật.
- [x] Bằng chứng: `tsc` PASS; jest reader + service integration + engine sinvoice 36/36 PASS; eslint, prettier sạch.
- [ ] Nạp giá trị thật vào `.env.<tenant>-<stage>` / secret GitHub `<TENANT>_<STAGE>_API_ENV` khi deploy.

### 2026-12-21: nút trên web, chỉ phiếu Kết thúc

- [x] API: chỉ phiếu `COMPLETED` mới tạo/xem trước nháp; list phiếu trả `wantsInvoice`; reader env nhận `SINVOICE_USERNAME` làm MST mặc định.
- [x] Web: `caseEinvoiceDraftsApi`, hook React Query, `GarageCaseEinvoicePanel` (mỗi bên một dòng: xem trước, tạo nháp có xác nhận, PDF, cập nhật trạng thái, mở SInvoice), modal từ menu dòng, slot `invoiceExtra` trong `GarageCaseEntryView`.
- [x] Bằng chứng: API `tsc` PASS, jest `cases-garage` 1306 pass; smoke không gọi Viettel 13/13. Web `type:check` PASS, vitest core + module cases-garage 190 file / 896 test PASS, eslint sạch; E2E `garage-case-einvoice` 10/10 PASS (staging, API 10009, web 5179).
- [ ] Smoke gọi Viettel thật với env `.env` (cần thêm `SINVOICE_TEMPLATE_CODE`, `SINVOICE_INVOICE_SERIES`).
- [ ] Commit/push hai repo khi anh đồng ý.

### 2026-12-22: nội dung hóa đơn theo mẫu 2314/2315 (thay cách chia tỷ lệ ở AC-2, AC-3)

- [x] Dòng ghi chú, dòng giảm trừ bảo hiểm, HĐ khách một dòng khấu trừ; bỏ dòng 0 đồng; đơn giá theo thành tiền trước thuế đã giảm; chiết khấu tiền chia theo tỷ lệ.
- [x] Xe bảo hiểm phải bật "Tính thuế phần BH/khách trả"; hóa đơn luôn có VAT; MST lấy từ Thông tin công ty. Chi tiết: skill `cases-garage` mục 2d.
- [x] Bằng chứng 2026-12-22: `tsc`, eslint sạch; jest `cases-garage` 1350 pass; smoke gọi Viettel test 22/22 trên `erp_greenway_staging`; đối chiếu phiếu Hoàn thành trên staging: 89/89 hóa đơn bảo hiểm khớp số trên phiếu, 11 hóa đơn khách bị chặn do phần khách trả của KGara lệch khấu trừ.
- [ ] Commit/push hai repo khi user đồng ý.
- [x] 2026-12-22 UI: list trả `proposals` và `summary`; thẻ từng bên hiện người mua, MST, địa chỉ, trước thuế, thuế, tổng, cảnh báo cao hơn phiếu, lý do lỗi trước khi bấm. E2E `garage-case-einvoice` PASS (kèm ca xe bảo hiểm).

### 2026-12-22: nút "Cập nhật nháp" (user chốt: bắt buộc xóa tay trên SInvoice trước)

- [x] API: `POST :id/einvoice-drafts/:draftId/replace`, `hasChanges`, `portalUrl` lọc sẵn theo ngày tạo và MST, chặn tra cứu khác MST.
- [x] Web: cảnh báo phiếu đã đổi, `GarageCaseEinvoiceReplaceModal`, "Cập nhật trạng thái" đổi thành "Kiểm tra trạng thái".
- [x] "Mở SInvoice" mở thẳng màn hình sửa nháp (`editUrl`), id lấy từ `getInvoices`, không migration.
- [ ] Kiểm trên TK test 509: xóa nháp trên web SInvoice rồi tra uuid phải ra `NOT_FOUND_DATA`; link lọc mở đúng khi không có `supplierId`.
- [ ] E2E, hướng dẫn sử dụng có hình, commit/push hai repo khi user đồng ý.

### 2026-12-22: cột "HĐ Viettel" trên danh sách phiếu (user chốt: đã xuất = nháp + đã phát hành; không cần Plane)

- [x] API: `einvoices` ở mỗi dòng, lọc `CUSTOMER` / `INSURER` / `NONE`, sắp xếp; không migration riêng (cần `20261222140000` của `einvoice_drafts_finance`).
- [x] Web: cột "HĐ Viettel" cạnh "Số hóa đơn", bấm nhãn mở SInvoice ở tab mới, lọc ở tiêu đề cột, ẩn ở tab OJ.
- [x] Smoke (không gọi Viettel) 20/20 và E2E `garage-case-einvoice` trên `erp_greenway_staging`; hướng dẫn có hình ở `erp-web/e2e/.artifacts/case-einvoice-list-guide/` (không commit).
- [ ] Commit/push hai repo khi user đồng ý.

### 2026-12-22: bật "Xuất hóa đơn" bắt buộc nhập thuế suất (user duyệt; chỉ phiếu ERP, thuế > 0%)

- [x] API: thiếu thuế suất thì xem trước và tạo nháp 400, list trả lý do; bỏ tự cộng 8% cho phiếu ERP, giữ cho phiếu KGara. Không migration.
- [x] Web: hộp nhập thuế suất khi bật Xuất hóa đơn hoặc Xe bảo hiểm, áp mọi dòng, chặn lưu khi còn dòng thiếu. Bật "hạng mục riêng" không tự điền dòng nữa.
- [x] Smoke 24/24 và E2E `garage-case-einvoice` trên `erp_greenway_staging`; hướng dẫn ở `erp-web/e2e/.artifacts/case-invoice-tax-guide/` (không commit).
- [ ] Chờ user chốt: tắt "Xuất hóa đơn" có xóa thuế suất các dòng hay không (hiện giữ nguyên, tổng phiếu vẫn gồm thuế).
- [ ] Commit/push hai repo khi user đồng ý.
