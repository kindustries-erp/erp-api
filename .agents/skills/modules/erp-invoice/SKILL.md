---
name: erp-invoice-api
description: Module tri thức Quản lý Hóa đơn Điện tử & Hóa đơn Thuế (ERP Invoices) trong erp-api (erp-invoices-core). Chứa toàn bộ database schema, entities, DTOs, API endpoints, logic đồng bộ GDT tự động, multi-strategy XML parser, hạch toán kế toán kép, cấn trừ sổ quỹ/ngân hàng và lưu trữ Cloudflare R2.
---

# 📦 Module Tri Thức: Quản Lý Hóa Đơn Điện Tử (ERP Invoices) - Backend (`erp-api`)

> Tài liệu này mô tả V1 (`erp_invoices*`). Từ 2026-12-16 V2 (`src/v2/modules/invoices-finance`) dùng bảng riêng `finance_invoices`, `finance_invoice_items`, `finance_invoice_adjustments`, bắt đầu trống, không dùng chung dữ liệu hay code với V1; dữ liệu V1 sang V2 qua script migrate làm sau.

## 1. Tổng quan Nghiệp vụ

> **Cập nhật 2026-12-17 (plan `invoice-gdt-sync-v2`)**: đồng bộ Cổng Thuế GDT đã chuyển sang V2, xem skill `einvoice-sync-finance`. V2 ghi `finance_invoices` rồi mirror cùng id về `erp_invoices`. `ErpInvoicesCronService` không còn heartbeat (chỉ giữ `resumeAfterPasswordUpdate`/`isAuthPaused`); `InvoicePortalService` chỉ ủy quyền sang `GdtSessionService`/`EinvoiceGdtSyncService`, route và response giữ nguyên. `InvoicePortalDetailApplier` đã gỡ. Helper GDT nằm ở `src/v2/core/engines/einvoice-gdt/`, file trong `erp-invoices-core/helpers/` chỉ re-export. Các mục mô tả cron heartbeat, `syncFromPortal` và `downloadXmlsInBackground` bên dưới là hành vi cũ; quy tắc nghiệp vụ (cửa sổ ngày, relogin, quan hệ 4/5, field Cổng quản) giữ nguyên ở V2.


Phân hệ Quản lý Hóa đơn Điện tử (`erp-invoices-core`) là trung tâm xử lý, lưu trữ, đối soát và hạch toán toàn bộ hóa đơn điện tử đầu vào (hóa đơn mua hàng - `direction = 'IN'`) và hóa đơn đầu ra (hóa đơn bán hàng - `direction = 'OUT'`) của doanh nghiệp.

Các nghiệp vụ trọng tâm:
- **Đồng bộ Hóa đơn Thuế GDT (Tổng cục Thuế)**: Tự động hoặc thủ công kết nối Cổng Thông tin Hóa đơn Điện tử (`hoadondientu.gdt.gov.vn`) qua API token/cookie và giải captcha để tải danh sách hóa đơn và tệp XML gốc.
- **Tiến trình Đồng bộ Tự động Định kỳ (Hourly Heartbeat Cron Auto-Sync)**: `ErpInvoicesCronService` được kiểm soát bởi helper `isGdtInvoiceCronEnabled()` và `isInvoiceCronEnabled()` trong `cron.util.ts`. Chạy tự động tại **mỗi giờ vào phút :15 từ 09:15 đến 21:15, 13 mốc/ngày (Asia/Ho_Chi_Minh), dùng chung `SYNC_HOURS` với Sinvoice và KGara** thông qua runner chuẩn hóa `runSafeCronJob()`. Hệ thống tích hợp cơ chế chống khóa tài khoản (Zero-Lockout Guard): nếu Cổng Thuế GDT trả về lỗi HTTP 401/403 hoặc sai mật khẩu, tiến trình lập tức dừng retry, đặt cờ tạm dừng qua `GdtCronStateHelper` và gửi notification cho Kế toán. Khi người dùng lưu mật khẩu mới, hệ thống tự động mở khóa tiếp tục chu kỳ. Khi Cổng thuế trả HTTP 200 nhưng body là HTML (bảo trì/WAF, thông báo "JSON Parse error: Unrecognized token '<'"), `parseGdtJson()` (`invoice-gdt.helper.ts`) ném `GdtNonJsonResponseError`: luồng `syncFromPortal` retry tối đa 2 lần, nếu vẫn lỗi thì ghi nhận segment vào `failedSegments` và sync tiếp các segment khác (thông báo WARNING "chưa đầy đủ"); chỉ khi mọi request đều lỗi mới báo "Cổng thuế liên tục báo lỗi" (ERROR). `fetchRelativeInvoice` trả `null` khi gặp HTML.
- **Multi-Strategy XML Parser**: Bộ phân tích cú pháp XML đa nguồn tự phát triển (không dùng thư viện ngoài) hỗ trợ chuẩn TT78 (VNPT, Viettel SInvoice v2, VinFast Latin format, Generic fallback) trích xuất chi tiết từng dòng hàng hóa, thuế suất, mã tra cứu, và nhận diện đầy đủ họ tên người mua hàng cá nhân qua thẻ `<HVTNMHang>` (kèm script backfill tự động `backfill-personal-invoices.ts` cho toàn bộ hóa đơn cá nhân).
- **Hạch toán Kế toán Kép & Tài khoản Treo Trung gian (Transit Accounts T0002 / T0003)**:
  - Tích hợp với `AccountingCoreService` để tạo chứng từ sổ cái (`HĐM` cho hóa đơn mua, `HĐB` cho hóa đơn bán), kiểm tra chặt chẽ cân bằng Nợ = Có ($\sum \text{Debit} = \sum \text{Credit}$).
  - Sổ cũ `erp_journal_entries` không nhận thêm hay sửa bút toán (chốt 2026-12-14); chỉ xem và gỡ. Bút toán mới nằm ở sổ V2 (`posting-flow-finance`).
  - `InvoiceCategoryAutopostService` chỉ lưu phân loại (AI hoặc người chọn), không sinh bút toán.
- **Đối soát & Cấn trừ Sổ quỹ/Ngân hàng (Voucher Net-Off)**: Bảng `erp_invoice_voucher_netoff` liên kết hóa đơn với các giao dịch sao kê ngân hàng (`ErpBankTransaction`). Liên kết hay gỡ liên kết không sinh lại bút toán sổ cũ.
- **Lưu trữ & Quản lý Tệp Đa phương tiện trên Cloudflare R2**: Lưu trữ file XML gốc (`xml_file_key`), PDF chính (`pdf_file_key`), nhiều tệp PDF đính kèm (`pdf_files` JSONB) và liên kết tệp chung (`ErpInvoiceAttachment`). Hỗ trợ tạo pre-signed URL, tải trực tiếp hoặc nén tệp ZIP hàng loạt có streaming.
  - **Lọc/sắp xếp `pdfSource`**: `column_filters={"pdfSource":[...]}` (`__BLANK__` = `pdf_source IS NULL`) hoạt động ở V1 (`_applyColumnFilters`) và V2 (`INVOICE_TABLE_COLUMNS`); V2 trả `pdfSource`, `pdfError`, `providerCode`, `attachmentCount` (đếm `file_attachments`).
  - **`pdfStatus` (chỉ V2 `GET /api/v2/invoices`)**: `AVAILABLE` / `FAILED` / `MISSING`, SQL `PDF_STATUS_SQL` trong `invoice-table-columns.ts`, vừa trả trong dòng vừa lọc/sắp xếp được. Xét file thật trước (`pdf_file_key` hoặc PDF trong `file_attachments`), `pdf_source` chỉ dùng để biết tải lỗi.
  - **File đính kèm V2 (nguồn mới)**: `GET/POST/DELETE /api/v2/invoices/:id/attachments` (module `file-attachments`, bảng `file_attachments`, RBAC `invoices` read/update). Dữ liệu cũ đã backfill vào bảng này (`origin=LEGACY`); các route V1 `erp-attachments`, `/erp-invoices/:id/pdfs`, `attachments/link|unlink` vẫn là đường ghi song song cho tới khi cutover (chưa làm). Xem module skill `file-attachments`.
- **Xuất Báo cáo Excel Nền (Background Export & SSE Streaming)**: Hỗ trợ xuất dữ liệu hàng chục nghìn hóa đơn theo tác vụ nền, theo dõi tiến độ thời gian thực qua Server-Sent Events (SSE) `/export/excel/progress/stream` và `/debts/export/excel/progress/stream`.
- **Báo cáo & Phân tích Dashboard Hóa đơn**: API thống kê dòng tiền/thuế (`cashTrend`), cơ cấu hóa đơn theo đối tác/nhà cung cấp (`getDashboardPartners`), phân tích chân trời tài chính (`InvoiceDashboardHorizonService`) và xuất Excel đối soát.
- **Kiến trúc Dịch vụ Hóa đơn (Facade & Sub-Services Architecture - Pattern A & B)**:
  - **Sub-Controllers REST (Pattern A)**:
    - `ErpInvoicesCoreController`: Thin Controller quản lý CRUD, sync GDT, R2 files, hạch toán Post/Unpost.
    - `InvoiceDebtsController`: Sub-controller chuyên trách Báo cáo & Chi tiết công nợ đối tác (`/api/v1/erp-invoices/debts`).
    - `InvoiceDashboardController`: Sub-controller chuyên trách Dashboard, KPI & Phân tích chân trời tài chính (`/api/v1/erp-invoices/dashboard`).
    - `InvoiceOriginalPdfController`: Sub-controller chuyên trách Đồng bộ Nâng cao & Tải PDF Gốc Nhà Cung Cấp (`/api/v1/erp-invoices/original-pdf`).
  - **Sub-Services & Facades (Pattern B)**:
    - `InvoiceOriginalPdfFacade` (Facade ~147 dòng) điều phối:
      - `InvoiceProviderDetectorService`: Nhận diện NCC & bóc tách mã tra cứu từ XML chuẩn TT78 (VinFast, EasyInvoice, MISA, Viettel, VNPT, BKAV, Thái Sơn, CyberBill, FPT, M-Invoice...).
      - `InvoiceCaptchaSolverService`: Giải mã captcha tự động qua 9router Vision AI (`ag/gemini-3.8-flash`).
      - `ProviderAdapterRegistry`: Đăng ký & điều phối các adapter tải PDF theo NCC có rate limiting.
      - `HiloInvoiceAdapter`: Tải PDF gốc HILO / GSM Xanh SM trực tiếp qua session token và SearchKey.
      - `MisaInvoiceAdapter`: Tải PDF gốc MISA meInvoice qua ASP.NET session và TransactionID.
      - `CyberbillInvoiceAdapter`: Tải PDF gốc CyberBill (CyberLotus) qua AI Vision Captcha Solver, hỗ trợ đa cluster (bill1app / bill2app) và tự động fallback.
      - `VinfastInvoiceAdapter`: Crawl PDF gốc Vingroup/VinFast qua cookie session + captcha solver + WAF detection.
      - `EasyInvoiceAdapter`: Tải PDF gốc Softdreams EasyInvoice trực tiếp qua Fkey candidate URL.
      - `ViettelInvoiceAdapter`: Tải PDF gốc Viettel S-Invoice qua mã bí mật.
      - `InvoicePdfDownloadWorkerService`: Worker tải đa luồng nền có concurrency pool (mặc định 3 luồng), lưu trữ S3 RustFS / Cloudflare R2, cập nhật `pdf_file_key`, `pdf_source` trên hóa đơn (KHÔNG tạo `erp_attachments`) và cập nhật tiến trình vào bảng `erp_einvoice_syncs`.
    - `InvoiceQueryService` (Facade ~150 dòng) điều phối:
      - `InvoiceListQueryService`: Phân trang, lọc đa chiều, tính grand & cumulative totals.
      - `InvoiceItemsQueryService`: Chi tiết dòng hàng hóa đơn (`findAllItems`, `getItemColumnOptions`).
      - `InvoiceItemCodeResolverService`: Phân loại & gán Mã Hàng chuẩn hóa AI-First (9router) ➔ Rule-based Regex ➔ Preserve Guard.
      - `InvoiceStatsService`: Thống kê KPI, top mặt hàng, filter options.
      - `InvoiceExportExcelService` & `InvoiceItemsExportService`: Xuất Excel trực tiếp đa sheet.
      - `InvoiceCategoryAutopostService`: Tự động đồng bộ hạch toán sổ cái khi đổi danh mục.
      - Helpers: `invoice-query-helpers.ts`, `invoice-items-query-helpers.ts`, `invoice-export-excel-columns.helper.ts`, `invoice-export-excel-writers.helper.ts`.
    - `InvoiceDebtsService` (Facade ~140 dòng) điều phối:
      - `InvoiceDebtsQueryService`: Báo cáo công nợ tổng hợp thời gian thực theo đối tác (`getDebts`, `getColumnOptions`).
      - `InvoiceDebtsDetailService`: Chi tiết hóa đơn theo đối tác (`getPartnerInvoices` parameterized SQL).
      - `InvoiceDebtsExportService`: Xuất file Excel công nợ đồng bộ 2 sheet kèm helper styles `invoice-debts-export-styles.helper.ts`.
      - `InvoiceDebtsExportBackgroundService`: Xuất Excel công nợ tác vụ nền qua SSE.
    - `InvoiceDashboardService` (Facade ~120 dòng) điều phối:
      - `InvoiceDashboardStatsService`: Thống kê tổng hợp số lượng & doanh thu/thuế.
      - `InvoiceDashboardPartnersService`: Cơ cấu đối tác & nhà cung cấp trọng yếu.
      - `InvoiceDashboardHorizonService`: Phân tích dòng tiền & dự báo chân trời tài chính.
      - `InvoiceDashboardAnalyticsService`: Phân tích sâu xu hướng hóa đơn.
      - `InvoiceDashboardExportService`: Xuất báo cáo Dashboard đa sheet.
      - `invoice-dashboard-helpers.ts`: Các hàm thuần túy tính toán tỷ trọng & format.

---

## 2. Database Schema & Quan hệ Dữ liệu

### 2.1. Bảng `erp_invoices` (Hóa Đơn Điện Tử Tổng Hợp)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả / Ràng buộc |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `branch_id` | `uuid` | YES | `NULL` | FK tham chiếu `erp_branches.id` |
| `invoice_no` | `varchar(128)` | NO | — | Số hóa đơn (vd: `0001234`) |
| `invoice_no_normalized` | `varchar(100)` | YES | `NULL` | Số hóa đơn đã bỏ leading zeros (generated/helper) |
| `serial_no` | `varchar(64)` | YES | `NULL` | Ký hiệu hóa đơn (vd: `1C26TGA`) |
| `invoice_date` | `date` | NO | — | Ngày lập hóa đơn |
| `direction` | `varchar(16)` | NO | `'IN'` | Chiều hóa đơn: `IN` (Đầu vào) hoặc `OUT` (Đầu ra) (Index) |
| `status` | `varchar(32)` | NO | `'DRAFT'` | Trạng thái: `DRAFT`, `ACTIVE`, `CANCELLED` |
| `source` | `varchar(64)` | YES | `NULL` | Nguồn: `PORTAL` (đồng bộ Cổng Thuế GDT, code ghi đúng giá trị này), `XML_IMPORT`, `MANUAL`, `SINVOICE` |
| `external_id` | `varchar(255)` | YES | `NULL` | ID định danh từ hệ thống ngoài/GDT |
| `tax_invoice_status` | `int` | YES | `NULL` | Mã trạng thái HĐĐT từ GDT (1: Gốc, 4: Bị thay thế, 5: Bị điều chỉnh,...) |
| `tax_process_status` | `int` | YES | `NULL` | Mã trạng thái xử lý thuế từ GDT |
| `tax_invoice_type` | `varchar(50)` | YES | `NULL` | Loại hóa đơn thuế |
| `related_invoice_no` | `varchar(128)` | YES | `NULL` | Số hóa đơn gốc liên quan (khi là HĐ thay thế/điều chỉnh) |
| `related_serial_no` | `varchar(64)` | YES | `NULL` | Ký hiệu hóa đơn gốc liên quan |
| `is_valid` | `boolean` | NO | `false` | Cờ xác thực hợp lệ / hợp pháp |
| `validated_at` | `timestamptz` | YES | `NULL` | Thời điểm xác thực |
| `validated_by` | `uuid` | YES | `NULL` | ID người xác thực |
| `seller_name` | `varchar(255)` | YES | `NULL` | Tên đơn vị bán hàng |
| `seller_tax_code` | `varchar(64)` | YES | `NULL` | Mã số thuế bên bán |
| `seller_address` | `text` | YES | `NULL` | Địa chỉ bên bán |
| `seller_bank` | `varchar(255)` | YES | `NULL` | Thông tin tài khoản ngân hàng bên bán |
| `buyer_name` | `varchar(255)` | YES | `NULL` | Tên đơn vị mua hàng |
| `buyer_personal_name` | `varchar(255)`| YES | `NULL` | Tên người mua cá nhân |
| `buyer_cccd` | `varchar(64)` | YES | `NULL` | Số CCCD/CMND người mua cá nhân |
| `buyer_tax_code` | `varchar(64)` | YES | `NULL` | Mã số thuế bên mua |
| `buyer_address` | `text` | YES | `NULL` | Địa chỉ bên mua |
| `description` | `text` | YES | `NULL` | Trích yếu / Diễn giải hóa đơn |
| `invoice_type` | `varchar(255)` | YES | `NULL` | Phân loại nghiệp vụ (vd: `VINFAST_PARTS`, `INSURANCE`,...) |
| `invoice_category` | `varchar(255)` | YES | `NULL` | Danh mục hóa đơn (legacy text field) |
| `category_id` | `uuid` | YES | `NULL` | FK tham chiếu `categories_management.id` (`module_key = 'INVOICE'`) |
| `pre_vat_amount` | `numeric(18,2)`| NO | `0` | Tổng tiền trước thuế (VNĐ) |
| `vat_rate` | `numeric(9,4)` | YES | `NULL` | Thuế suất VAT chung (nếu đồng nhất) |
| `vat_amount` | `numeric(18,2)`| NO | `0` | Tổng tiền thuế GTGT (VNĐ) |
| `discount_amount` | `numeric(18,2)`| NO | `0` | Tổng tiền chiết khấu thương mại |
| `total_amount` | `numeric(18,2)`| NO | `0` | Tổng tiền thanh toán đã gồm thuế |
| `purchase_order_id`| `uuid` | YES | `NULL` | FK tham chiếu `erp_purchase_orders.id` (nếu liên kết PO) |
| `sales_order_id` | `uuid` | YES | `NULL` | FK tham chiếu `erp_sales_orders.id` (nếu liên kết SO) |
| `payment_document_nos`| `varchar(500)`| YES | `NULL` | Danh sách số chứng từ thanh toán |
| `notes` | `text` | YES | `NULL` | Ghi chú nội bộ |
| `created_by` | `uuid` | YES | `NULL` | ID người tạo / import |
| `license_plate` | `varchar(50)` | YES | `NULL` | Biển số xe được trích xuất tự động |
| `settlement_order` | `varchar(100)` | YES | `NULL` | Số quyết toán / số lệnh sửa chữa trích xuất tự động |
| `sync_id` | `uuid` | YES | `NULL` | FK tham chiếu `erp_einvoice_syncs.id` |
| `msttcgp` | `varchar(20)` | YES | `NULL` | Mã số thuế nhà cung cấp giải pháp HĐĐT (MISA, Viettel...) |
| `provider_code` | `varchar(50)` | YES | `NULL` | Mã định danh NCC: `VINFAST`, `EASYINVOICE`, `MISA`, `VIETTEL`, `VNPT`, `BKAV`, `THAISON`, `CYBERBILL`, `FPT`, `MINVOICE` |
| `lookup_url` | `text` | YES | `NULL` | Đường dẫn cổng tra cứu chính thức của bên bán |
| `lookup_code` | `varchar(255)` | YES | `NULL` | Mã tra cứu / Fkey / Mã bí mật / Salt của hóa đơn |
| `pdf_path` | `text` | YES | `NULL` | Đường dẫn lưu trữ tệp trên disk máy chủ cục bộ |
| `pdf_source` | `varchar(30)` | YES | `NULL` | Nguồn gốc tệp PDF: `provider_original` (PDF gốc chính thức), `manual_upload`, `failed` |
| `pdf_error` | `text` | YES | `NULL` | Thông tin chi tiết lỗi nếu tải PDF gốc từ NCC thất bại |
| `pdf_file_key` | `varchar(512)` | YES | `NULL` | Đường dẫn R2/S3 file PDF chính |
| `pdf_files` | `jsonb` | YES | `NULL` | Danh sách các file PDF đính kèm: `[{ fileKey, originalName, fileSize, uploadedAt, documentType, ... }]` |
| `xml_file_key` | `varchar(512)` | YES | `NULL` | Đường dẫn R2 file XML gốc |
| `xml_import_id` | `uuid` | YES | `NULL` | Mã batch XML import nếu có |
| `posting_status` | `varchar(20)` | NO | `'UNPOSTED'` | Trạng thái hạch toán: `UNPOSTED`, `POSTED` |
| `posting_date` | `date` | YES | `NULL` | Ngày hạch toán sổ cái |
| `journal_entry_id` | `uuid` | YES | `NULL` | FK tham chiếu `accounting_journal_entries.id` |
| `effective_data` | `jsonb` | YES | `NULL` | Lưu trữ dữ liệu hiệu lực sau điều chỉnh: `{ isAdjusted, adjustingInvoiceId, adjustingInvoiceNo, adjustingSerialNo, adjustedAt, effectiveValues: { licensePlate, settlementOrder, totalAmount, ... }, diffLog: [] }` |
| `is_deleted` | `boolean` | NO | `false` | Cờ xóa mềm |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật cuối |

### 2.2. Bảng `erp_einvoice_syncs` (Quản Lý Tiến Trình Đồng Bộ & Tải PDF Gốc Hóa Đơn)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `company_tax_code` | `varchar(20)` | NO | — | Mã số thuế của doanh nghiệp được đồng bộ |
| `sync_type` | `varchar(20)` | NO | — | Chiều đồng bộ: `purchase` (mua vào) hoặc `sold` (bán ra) |
| `query_type` | `varchar(20)` | NO | — | Loại tra cứu: `query` (HĐ thông thường), `sco-query` (máy tính tiền), `all` |
| `from_date` | `timestamptz` | NO | — | Thời điểm bắt đầu khoảng ngày tra cứu |
| `to_date` | `timestamptz` | NO | — | Thời điểm kết thúc khoảng ngày tra cứu |
| `total_found` | `int` | NO | `0` | Tổng số lượng hóa đơn tìm thấy từ GDT |
| `total_pdf_success` | `int` | NO | `0` | Số lượng hóa đơn đã tải thành công PDF gốc từ NCC |
| `total_pdf_failed` | `int` | NO | `0` | Số lượng hóa đơn thất bại khi tải PDF gốc |
| `status` | `varchar(30)` | NO | `'in_progress'` | Trạng thái tiến trình: `in_progress`, `completed`, `failed` |
| `error_message` | `text` | YES | `NULL` | Thông điệp lỗi tổng quan nếu tác vụ thất bại |
| `created_by` | `uuid` | YES | `NULL` | ID người dùng kích hoạt tiến trình |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm khởi tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật |

### 2.2. Bảng `erp_invoice_items` (Chi Tiết Mặt Hàng Hóa Đơn)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `invoice_id` | `uuid` | NO | — | FK tham chiếu `erp_invoices.id` (ON DELETE CASCADE) |
| `invoice_subcategory`| `varchar(32)`| NO | `'NORMAL'` | Phân loại dòng mặt hàng |
| `description` | `text` | YES | `NULL` | Tên hàng hóa, quy cách, diễn giải chi tiết |
| `item_code` | `varchar(32)` | YES | `NULL` | Mã mặt hàng trích xuất tự động qua subscriber |
| `unit` | `varchar(64)` | YES | `NULL` | Đơn vị tính (vd: `Cái`, `Bộ`, `Lít`) |
| `quantity` | `numeric(18,4)`| YES | `NULL` | Số lượng |
| `unit_price` | `numeric(18,4)`| YES | `NULL` | Đơn giá trước thuế |
| `pre_vat_amount` | `numeric(18,2)`| NO | `0` | Thành tiền trước thuế |
| `vat_rate` | `numeric(9,4)` | YES | `NULL` | Thuế suất VAT của dòng mặt hàng |
| `vat_amount` | `numeric(18,2)`| NO | `0` | Tiền thuế GTGT của dòng |
| `discount_amount` | `numeric(18,2)`| NO | `0` | Tiền chiết khấu của dòng |
| `total_amount` | `numeric(18,2)`| NO | `0` | Tổng tiền thanh toán dòng hàng |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật cuối |

### 2.3. Bảng `erp_invoice_voucher_netoff` (Cấn Trừ Hóa Đơn & Giao Dịch Sao Kê / Sổ Quỹ)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `invoice_id` | `uuid` | NO | — | FK tham chiếu `erp_invoices.id` (ON DELETE CASCADE) |
| `bank_transaction_id`| `uuid`| NO | — | FK tham chiếu `erp_bank_transactions.id` (ON DELETE CASCADE) |
| `net_off_amount` | `numeric(18,2)`| NO | `0` | Số tiền đã cấn trừ/đối soát |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật cuối |

### 2.4. Bảng `erp_invoice_adjustment_netoff` (Cấn Trừ Hóa Đơn Điều Chỉnh & Hóa Đơn Gốc)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `original_invoice_id` | `uuid` | NO | — | FK tham chiếu `erp_invoices.id` (Hóa đơn bị điều chỉnh) |
| `adjusting_invoice_id` | `uuid` | NO | — | FK tham chiếu `erp_invoices.id` (Hóa đơn điều chỉnh) |
| `offset_amount` | `numeric(18,2)` | NO | `0` | Số tiền cấn trừ (giá trị tuyệt đối của phần điều chỉnh giảm) |
| `notes` | `text` | YES | `NULL` | Ghi chú đối soát cấn trừ |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật cuối |

### 2.5. Bảng `erp_invoice_attachments` (Tệp Đính Kèm Chung)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `invoice_id` | `uuid` | NO | — | FK tham chiếu `erp_invoices.id` (ON DELETE CASCADE) |
| `attachment_id` | `uuid` | NO | — | FK tham chiếu `erp_attachments.id` (ON DELETE CASCADE) |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |

---

## 3. Cấu trúc Source Code Backend

```text
src/erp-invoices-core/
├── controllers/
│   └── invoice-debts.controller.ts            # Sub-controller Báo cáo & Chi tiết công nợ đối tác (/debts)
├── dto/
│   ├── create-erp-invoice.dto.ts              # DTO tạo hóa đơn + nested items
│   ├── update-erp-invoice.dto.ts              # DTO cập nhật hóa đơn (PartialType)
│   ├── post-invoice.dto.ts                    # DTO hạch toán kế toán kép (posting lines Nợ/Có)
│   ├── portal-invoice.dto.ts                  # DTO kết nối dữ liệu từ cổng thuế GDT
│   └── portal-login.dto.ts                    # DTO đăng nhập GDT kèm captcha
├── entities/
│   ├── erp_invoice.entity.ts                  # TypeORM Entity bảng erp_invoices
│   ├── erp_invoice_item.entity.ts             # TypeORM Entity bảng erp_invoice_items
│   ├── erp_invoice_voucher_netoff.entity.ts   # TypeORM Entity bảng erp_invoice_voucher_netoff
│   └── erp_invoice_attachment.entity.ts       # TypeORM Entity bảng erp_invoice_attachments
├── helpers/
│   ├── gdt-captcha-solver.helper.ts           # Helper giải mã Captcha cổng thuế GDT
│   ├── gdt-cron-state.helper.ts               # Helper quản lý trạng thái tạm dừng/mở khóa Cron GDT
│   ├── gdt-session.helper.ts                  # Helper quản lý Cookie Jar và khởi tạo phiên WAF GDT (F5 BIG-IP)
│   ├── invoice-branch.helper.ts               # Helper tự động suy diễn Chi nhánh từ MST/cấu hình
│   ├── invoice-gdt.helper.ts                  # Helper gọi HTTP API sang Cổng thuế GDT
│   ├── invoice-mapper.helper.ts               # Helper format/map Entity sang API DTO
│   ├── invoice-metadata.helper.ts             # Helper regex trích xuất Biển số xe & Lệnh sửa chữa
│   └── out-invoice-display.helper.ts          # Helper phân loại nghiệp vụ dòng hóa đơn đầu ra
├── services/
│   ├── invoice-debts.service.ts               # FACADE: Báo cáo công nợ & chi tiết theo đối tác
│   ├── invoice-debts-export-background.service.ts # Quản lý xuất Excel công nợ nền + SSE stream
│   ├── invoice-query.service.ts               # FACADE: Phân trang, lọc, thống kê & xuất Excel hóa đơn
│   ├── invoice-export-background.service.ts   # Fingerprint + tên file; ủy quyền job nền/SSE cho ExportJobRunner (common/export-jobs)
│   ├── invoice-files.service.ts               # FACADE: Upload/download PDF/XML Cloudflare R2; ủy quyền ZIP cho sub-service
│   ├── invoice-import.service.ts              # Nhập hàng loạt XML/PDF/ZIP hỗn hợp
│   ├── invoice-lifecycle.service.ts           # CRUD, Post/Unpost Kế toán, Net-Off, Branch/Notes
│   ├── invoice-portal.service.ts              # Sync GDT, auto-relogin, captcha, bulk download XML
│   ├── invoice-smart-netoff.service.ts        # Thuật toán gợi ý cấn trừ sao kê thông minh (6 cấp độ)
│   └── sub-services/                          # SUB-SERVICES: Logic chuyên sâu tuân thủ SRP (< 1000 dòng)
│       └── invoice-bulk-download.service.ts  # Nén ZIP hàng loạt (theo filter/đã chọn), tải PDF đơn lẻ; chọn đúng loại file
│       ├── invoice-debts-query.service.ts     # Query danh sách công nợ tổng hợp & options
│       ├── invoice-debts-detail.service.ts    # Query chi tiết hóa đơn theo đối tác (parameterized SQL)
│       ├── invoice-debts-export.service.ts    # Xuất Excel công nợ 2 sheet đồng bộ
│       ├── invoice-debts-export-styles.helper.ts # Styling helper Excel công nợ
│       ├── invoice-list-query.service.ts      # Query phân trang, lọc đa cột, grand & cumulative totals
│       ├── invoice-items-query.service.ts     # Query chi tiết dòng hàng hóa đơn
│       ├── invoice-items-query-helpers.ts     # Helpers lọc & phân loại dòng hàng
│       ├── invoice-stats.service.ts           # Thống kê KPI, top mặt hàng, options phân quyền
│       ├── invoice-export-excel.service.ts    # Xuất Excel trực tiếp bảng hóa đơn
│       ├── invoice-items-export.service.ts    # Xuất Excel trực tiếp bảng chi tiết dòng hàng
│       ├── invoice-export-excel-columns.helper.ts # Định nghĩa cột Excel
│       ├── invoice-export-excel-writers.helper.ts # Writer format số liệu Excel
│       ├── invoice-query-helpers.ts           # Helpers SQL query & filters
│       ├── invoice-item-code-resolver.service.ts # Phân giải mã hàng chuẩn hóa AI-First 9router
│       ├── invoice-category-autopost.service.ts # Lưu phân loại hóa đơn (AI hoặc người chọn)
│       ├── invoice-dashboard-stats.service.ts # Thống kê số lượng, doanh thu, thuế Dashboard
│       ├── invoice-dashboard-partners.service.ts # Cơ cấu đối tác & nhà cung cấp Dashboard
│       ├── invoice-dashboard-horizon.service.ts # Phân tích dòng tiền & chân trời tài chính
│       ├── invoice-dashboard-analytics.service.ts # Phân tích sâu xu hướng hóa đơn
│       ├── invoice-dashboard-export.service.ts # Xuất báo cáo Dashboard đa sheet
│       └── invoice-dashboard-helpers.ts      # Helpers tính tỷ trọng & format số Dashboard
├── subscribers/
│   └── erp-invoice-item.subscriber.ts         # TypeORM Subscriber tự nhận diện mã phụ tùng VinFast
├── utils/
│   └── normalize-invoice-no.ts                # Chuẩn hóa chuỗi số hóa đơn
├── xml-parser/
│   └── vietnam-invoice-xml.parser.ts          # Bộ phân tích XML hóa đơn Việt Nam độc lập
├── erp-invoices-core.controller.ts            # Thin REST Controller CRUD, sync GDT, files, hạch toán
├── erp-invoices-core.service.ts               # Master Facade Service điều phối lifecycle, portal, files
├── erp-invoices-cron.service.ts               # Background Hourly Heartbeat Cron (09:15-21:15) đồng bộ GDT định kỳ
├── erp-invoices-core.module.ts                # NestJS Module đăng ký DI sạch theo clean constructor
├── invoice-dashboard.controller.ts            # Sub-controller báo cáo thống kê Dashboard hóa đơn
└── invoice-dashboard.service.ts               # FACADE: Tổng hợp số liệu Dashboard và báo cáo đối tác
```

---

## 4. Danh sách API Endpoints & RBAC Contract

### 4.0. API v2 lõi (`/api/v2/invoices`, Core `src/v2/core/data/invoices/`, Module `src/v2/modules/invoices-finance/`)

Chạy song song với v1 trên cùng bảng `erp_invoices`, không đổi schema. URL v2 dùng `api/v2` nhờ `GLOBAL_PREFIX_EXCLUDE` (`src/common/config/global-prefix.config.ts`); các route khác vẫn `/api/v1`.
Kiến trúc phân tách theo chuẩn:
- **Core Foundation (`src/v2/core/data/invoices/`)**: Chứa Contracts (`invoice.contract.ts`), Abstract Base Entities (`BaseInvoiceEntity`, `BaseInvoiceItemEntity`), Base DTOs và `BaseInvoiceEngineService` (tính tổng, chuẩn hóa số HĐ, metadata, uom, state validator) được export qua `InvoicesCoreModule`.
- **Business Module (`src/v2/modules/invoices-finance/`)**: Chứa Concrete Entities (`FinanceInvoice`, `FinanceInvoiceItem` gắn `@Entity`), REST Controller `@Controller('api/v2/invoices')`, Command/Query Services và Facade `FinanceInvoicesService` (export qua `FinanceInvoicesModule`).

| Method | Endpoint | Resource | Action | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v2/invoices` | `invoices` | `read` | Envelope `{ items, pagination, summaries }`, `summaries` theo `summary_keys` (`{ total, pageSubtotal, cumulative }` hoặc `null`); mỗi item có thêm `netOffAmount`, `remainingAmount`, `branches: { id, code, name }[]` (từ `branches_management`), `lookupUrl`, `lookupCode`; lọc qua `TableQueryDto` + `direction`, `partner_tax_code`, `tag_id`; `sort=-key,key`; mặc định `invoiceDate DESC`; luôn `is_deleted = false` |
| `GET` | `/api/v2/invoices/column-options` | `invoices` | `read` | Khai báo trước `:id`; dùng `ColumnOptionsInvoiceQueryDto` (`class-validator`), nhận filter `direction`, `branchIds`/`branchId` |
| `GET` | `/api/v2/invoices/lines` | `invoices` | `read` | Dòng hàng của nhiều hóa đơn theo `direction`, `partner_tax_code` (bỏ trống là mọi đối tác). Mỗi dòng kèm `partner`, `taxCode`, `taxInvoiceStatus`, `branches`; lọc thêm được `lineGroup` (`GOODS`, `DISCOUNT`) và `branchIds`; envelope như danh sách, thêm `extraData: { excludedLines: { count, invoiceCount, totalAmount }, unmatchedInvoices }`. `InvoiceLinesController` đăng ký trước `FinanceInvoiceController` để không rơi vào `:id` |
| `GET` | `/api/v2/invoices/lines/column-options` | `invoices` | `read` | Gợi ý giá trị cột của bảng kê, áp bộ lọc các cột khác |
| `GET` | `/api/v2/invoices/lines/items`, `/lines/items/column-options` | `invoices` | `read` | Cùng phạm vi và tham số với `/lines`, gom theo mã hàng + tên + ĐVT (bỏ khác biệt hoa thường, khoảng trắng đầu cuối); `averageUnitPrice` trống khi tổng số lượng bằng 0; `invoiceDate` là ngày hóa đơn gần nhất, lọc cột này áp lên từng dòng trước khi gom; có cả `periodDate` thì lấy phần giao. `periodDate` (cột Kỳ của web, KINDU-6971) là khóa lọc cùng ngày lập, có ở `/invoices`, `/lines`, `/lines/items` |
| `POST` | `/api/v2/invoices/lines/export` | `invoices` | `read` | Job nền xuất Excel hai sheet; kèm `GET history`, SSE `GET progress`, `GET :jobId/download`. Tối đa 30.000 dòng (50.000 dòng cần khoảng 1,5 GB, vượt heap 1 GB của API), dùng lại file cùng bộ lọc trong 10 phút, giữ 1 giờ |
| `GET` | `/api/v2/invoices/partner-debt-analytics` | `invoices` | `read` | `direction` + `partner_tax_code` (bắt buộc): `{ asOf, totals, aging, notes, months }` |
| `POST` | `/api/v2/invoices/files/zip`, `/files/zip/preview` | `invoices` | `read` | `types` (`pdf`, `xml`) + `ids` hoặc `direction`, `date_from`, `date_to`. Quá 500 HĐ trả 400; một người chạy một lượt, trùng trả 409 |
| `GET` | `/api/v2/invoices/:id` | `invoices` | `read` | `{ message, data }`, `data.items` có dòng hàng; kèm `branches`, `lookupUrl`, `lookupCode` |
| `POST` | `/api/v2/invoices` | `invoices` | `create` | `createdBy` lấy từ JWT (`req.user.sub`), không nhận từ body |
| `PATCH` | `/api/v2/invoices/:id` | `invoices` | `update` | Gửi `items` thì thay toàn bộ dòng hàng, giữ mã cũ theo diễn giải; trả về `branches`, `lookupUrl`, `lookupCode` |
| `PATCH` | `/api/v2/invoices/bulk-set-branch` | `invoices` | `update` | Bỏ qua hóa đơn POSTED, trả `{ updated, ids, skipped }` |
| `PATCH` | `/api/v2/invoices/bulk-set-notes` | `invoices` | `update` | `notes` rỗng lưu thành null |
| `DELETE` | `/api/v2/invoices/:id` | `invoices` | `delete` | Chỉ xóa nháp (`status = DRAFT`), xóa mềm, sau đó xóa XML trên R2 (lỗi R2 chỉ ghi log) |

Quy tắc:
- `RequirePermissions` trên mọi endpoint; `:id` dùng `ParseUUIDPipe`; route tĩnh khai báo trước `:id`.
- Danh sách (`GET /`): `netOffAmount` = tiền đã thu/chi qua cấn trừ; `adjustmentAmount`, `adjustmentCount`, `effectiveAmount`, `remainingAmount`, `overpaidAmount` theo mục "Giá trị sau điều chỉnh" bên dưới. Tất cả là cột lọc/sort/summary; cột và summary: `helpers/invoice-table-columns.ts`.
- Chi nhánh trả về trong `BaseInvoiceResponseDto` / `FinanceInvoiceResponseDto`: `branches: { id, code, name }[]` nạp qua `findBranchSummaries` (`@/v2/core/platform/branches`, bảng `branches_management`) khi map kết quả `findAll`, `findOne`, `create`, `update`.
- Lọc chi nhánh (`column_filters.branchIds` / `column_filters.branchId`) qua `takeInvoiceBranchFilter` áp dụng nhất quán cho cả `findAll` và `findColumnOptions`, khớp `branch_ids` (overlap), `__BLANK__` khớp hóa đơn không có chi nhánh; giá trị không phải UUID bị bỏ qua để tránh lỗi cast.
- Cột alias cho bảng V2: `posting` (= `postingStatus`), `note` (= `notes`).
- Sort và lọc danh sách dùng `offset/limit` (không `skip/take`) vì có sắp xếp theo biểu thức cấn trừ.
- Chi nhánh (`branchIds`/`branchId`) phải tồn tại và `is_active = true` trong `erp_branches` (cột `is_active`, không có `is_deleted`). `branch_id` = phần tử đầu của `branch_ids`.
- Hóa đơn POSTED không đổi được chi nhánh trong v2 (`INVOICE_BRANCH_LOCKED_POSTED`) cho tới khi có accounting-core v2 (UC2 chưa port).
- `invoice_no_normalized` do v2 tự tính khi ghi (`normalizeInvoiceNo`). v1 không ghi cột này nên một số dòng cũ đang NULL.
- Thứ tự dòng hàng: `finance_invoice_items.line_no` (`lineNo`, từ 1, cho phép rỗng; migration `20261219100000-add-finance-invoice-item-line-no`). Tạo tay, XML và Cổng đều gán theo vị trí dòng; `findItems` sắp `lineNo` (rỗng xuống cuối), `createdAt`, `id`. V1 không có cột này. Dữ liệu cũ điền theo vị trí lưu vật lý nên có thể sai: đối chiếu 84 HĐ có XML trên `erp_demo` ngày 2026-12-19 thì 80 khớp, 4 lệch. Đồng bộ lại chi tiết HĐ sẽ ghi đúng thứ tự.
- Quan hệ điều chỉnh/thay thế (V2, tính khi đọc, không có cột DB): `InvoiceRelationQueryService` nạp một lượt cho cả trang, trả `relations[]` hai chiều (`REPLACES`, `ADJUSTS`, `REPLACED_BY`, `ADJUSTED_BY`). Quan hệ do kế toán ghép có `matchId` và được ưu tiên hơn số gốc ghi trên hóa đơn.
- **Giá trị sau điều chỉnh (KINDU-5414).** Công nợ chỉ theo dõi ở hóa đơn gốc: `effectiveAmount` = tổng HĐ gốc + tổng có dấu các HĐ điều chỉnh đã ghép; `remainingAmount` = `effectiveAmount` − đã thu/chi, không âm; phần thu/chi vượt ở `overpaidAmount`. HĐ điều chỉnh đã ghép và HĐ trạng thái 4, 6 có giá trị 0. HĐ điều chỉnh chưa ghép giữ số có dấu của nó. HĐ thay thế mang toàn bộ giá trị, không cộng trừ vào HĐ cũ.
  - Công thức nằm ở một chỗ: `core/data/invoices/helpers/invoice-effective-amount.sql.ts`. Danh sách, cấn trừ, đối chiếu và phân tích công nợ đều gọi helper này; spec chặn đọc thẳng `finance_invoice_adjustments` ngoài helper và flow ghép. Không lưu số đã tính vào bảng hóa đơn.
  - `finance_invoice_adjustments` (migration `20261220110000`) có `is_deleted`, `match_basis`, `actor_id`, `deleted_at`, `deleted_by`, `delete_reason`; `adjusting_invoice_id` duy nhất khi chưa xóa. `offset_amount` chỉ là số lúc ghép để đối chiếu, không dùng để tính.
  - Ghép: `GET /api/v2/invoices/adjustment-matches/suggestions` (`direction`, `partner_tax_code`), `GET …/candidates` (`adjusting_id`, `search`, `limit`), `POST …/adjustment-matches` (`pairs` tối đa 200, `dryRun`, header `Idempotency-Key`), `POST …/:id/cancel` (`reason` bắt buộc). Quyền `invoices` read / update; audit `INVOICE_ADJUSTMENT_MATCH`, `INVOICE_ADJUSTMENT_UNMATCH`. Căn cứ gợi ý: `REFERENCE` (nêu số gốc), `UNIQUE` (khớp duy nhất), `SAME_AMOUNT` (cùng số tiền, phải xem lại), `MANUAL`. Không tự ghép.
  - `GET /api/v2/invoices/:id/adjusted-lines`: dòng hàng sau điều chỉnh, khớp theo tên hàng. "Giảm đơn giá" vẫn ghi số lượng dương trên XML nên không được cộng vào số lượng; chỉ dòng điều chỉnh số lượng mới đổi số lượng.
  - HĐ gốc bị thay thế, hủy hoặc xóa thì lần ghép hết hiệu lực, HĐ điều chỉnh trở về chưa ghép; ghép lại sẽ tự dọn dòng cũ (`RELEASE_INACTIVE_MATCHES_SQL`). Đang ghép thì không xóa và không sửa tay tổng tiền, trạng thái thuế (`invoice-match-guard.helper.ts`); đồng bộ GDT không bị chặn. Bỏ ghép phần tăng làm HĐ gốc âm thì bị chặn.
  - Cấn trừ vào HĐ điều chỉnh đã ghép bị chặn, câu lỗi nêu HĐ gốc. Ngoại lệ nhận tiền: điều chỉnh tăng mà HĐ gốc không có trong hệ thống.
  - Điền số HĐ gốc còn trống từ nội dung: `scripts/backfill-related-invoice-from-text.ts <env>`, mặc định chỉ xem, `--apply` mới ghi. V1 không thấy phần ghép của V2.
- Tổng V2 chỉ cộng hóa đơn `isCounted` (trạng thái thuế khác 4 và 6), phần loại ở `extraData.excludedInvoices`. `grossAmount` = trước thuế + chiết khấu. Dòng tổng V1 vẫn cộng cả hóa đơn bị thay thế nên hai màn lệch nhau.
- Tên đối tác bán ra (KINDU-6703): khách cá nhân chỉ có `buyer_personal_name`, `buyer_name` là NULL hoặc chuỗi rỗng. SQL lấy tên phải dùng `COALESCE(NULLIF(TRIM(buyer_name), ''), buyer_personal_name)`; cột `partner` của `INVOICE_TABLE_COLUMNS` (lọc, sắp xếp, lựa chọn) theo quy tắc này.
- Bảng kê dòng hàng (`InvoiceLinesQueryService`): `invoiceLineSourceSql` (`helpers/invoice-line-source.sql.ts`) trả đúng số hiển thị nên lọc, sắp xếp, cộng tổng khớp màn hình. Cùng quy tắc với `resolveInvoiceLineAmounts` và `inferDiscountLineIds`: sửa một bên phải sửa bên kia. Regex diễn giải chỉ chạy ở hóa đơn có tổng dòng lệch; chạy trên mọi dòng làm đối tác lớn nhất chậm từ khoảng 0,1 giây lên 1,4 giây.
- Phân tích công nợ theo đối tác (`InvoicePartnerDebtService`, `helpers/invoice-partner-debt.helper.ts`, tính bằng số nguyên xu): loại HĐ trạng thái 4 và 6; tiền về tính theo `trans_date` của dòng tiền, không theo tháng hóa đơn như V1. Hai đẳng thức phải luôn đúng: tuổi nợ + `unmatchedReduction` = `remaining`; `invoiced − collected + overCollected − offsetImbalance` = `remaining`. Ngày tính tuổi nợ lấy theo giờ Việt Nam (`vnDateSql`), vì DB chạy UTC nên `CURRENT_DATE` chậm một ngày trước 7h sáng.
- ZIP file gốc (`InvoiceFilesZipService`): gửi theo luồng, tải trước tối đa 5 file, chờ `drain` khi người nhận chậm, dừng đọc kho khi người dùng ngắt. File thiếu hoặc lỗi ghi vào `_FILE_LOI.txt`. Kiểm giới hạn xong mới gửi byte đầu tiên, để lỗi còn là JSON. `archiver` runtime là bản 7 (CommonJS), gói kiểu là bản 8 (ESM) nên phải `require` kèm interface cục bộ. Route ZIP V1 (`bulk-download-*`) giữ lại cho màn V1.
- Dòng chiết khấu cũ chưa có `lineKind` (`helpers/discount-line.helper.ts`): chỉ nhận khi diễn giải bắt đầu bằng từ chiết khấu/giảm trừ VÀ đổi dấu các dòng đó thì tổng khớp đầu hóa đơn. Chỉ dựa vào chữ là sai ("Giảm xóc" là phụ tùng). Không ghi xuống DB. Hóa đơn vẫn lệch sau bước này tính vào `unmatchedInvoices`; trên `erp_demo` ngày 2026-12-19 có 12, trong đó HĐ bán ra 150, 152, 274 có vẻ bị lặp dòng.
- Route đọc V2 của drawer: `GET /api/v2/invoices/:id/journal-entry` (thêm quyền đọc bút toán), `GET /api/v2/invoices/:id/traceability` (chỉ đọc bảng V2 qua `document-graph-finance`, KINDU-5339), danh sách lọc `partner_tax_code`. Các route ghi có `@AuditLog` entity `INVOICE`.
- Metadata: `settlement_order`, `license_plate` được trích từ diễn giải/ghi chú/dòng hàng (ghi đè khi có khớp).
- v2 không import bất cứ thứ gì từ `erp-invoices-core`. Helper được quản lý tại `src/v2/core/data/invoices/` và `src/v2/modules/invoices-finance/helpers/`.

`message` là mã (`src/v2/modules/invoices-finance/finance-invoice-messages.ts`): `INVOICE_FETCHED`, `INVOICE_CREATED`, `INVOICE_UPDATED`, `INVOICE_DELETED`, `INVOICE_NOT_FOUND`, `INVOICE_DELETE_NOT_DRAFT`, `INVOICE_BRANCH_NOT_FOUND`, `INVOICE_BRANCH_LOCKED_POSTED`, `INVOICE_BULK_UPDATED`. Web map mã sang translation key.

Chưa port (còn ở v1): attributes, stats, danh sách items của mọi đối tác và export items, netoff, post/unpost/cancel/validate/category, portal GDT, import XML, files/PDF, dashboard, debts, UC2.

### 4.1. Nhóm API Quản trị Hóa đơn (`/api/v1/erp-invoices`)

| Method | Endpoint | Resource | Action | Mô tả chi tiết |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/erp-invoices` | `invoices` | `read` | Lấy danh sách hóa đơn phân trang, tìm kiếm đa trường, lọc ngày, lọc chiều (`IN`/`OUT`) |
| `GET` | `/erp-invoices/items` | `invoices` | `read` | Lấy danh sách chi tiết các dòng diễn giải mặt hàng hóa đơn phân trang, tìm kiếm đa trường, lọc theo phân loại dòng (`invoice_subcategory`), lọc ngày, đối tác và thống kê KPI dòng tiền/thuế |
| `GET` | `/erp-invoices/column-options` | `invoices` | `read` | Lấy danh sách giá trị distinct của cột phục vụ bộ lọc nâng cao trên giao diện (hỗ trợ alias `partner` / `partnerName` định dạng composite kèm MST, `invoiceNo`, các cột số tiền, `licensePlate`...) |
| `GET` | `/erp-invoices/stats` | `invoices` | `read` | Thống kê số lượng, tổng tiền trước thuế, thuế VAT, chiết khấu và tổng cộng |
| `POST` | `/erp-invoices/bulk-net-offs` | `invoices` | `read` | Lấy thông tin cấn trừ phiếu chi/thu cho danh sách ID hóa đơn (HTTP 200 OK) |
| `POST` | `/erp-invoices/smart-net-off-suggestions` | `invoices` | `read` | Gợi ý đối soát sao kê thông minh từ DB (HTTP 200 OK, Strict match Tiền + Số HĐ + Đối tác, 6 cấp độ) |
| `GET` | `/erp-invoices/:idOrCode` | `invoices` | `read` | Lấy chi tiết một hóa đơn kèm items, cấn trừ ngân hàng và tệp đính kèm (hỗ trợ tra cứu theo UUID, `serialNo_invoiceNo`, `invoiceNo_serialNo`, hoặc `invoiceNo`) |
| `POST` | `/erp-invoices` | `invoices` | `create` | Tạo mới thủ công một hóa đơn |
| `PATCH` | `/erp-invoices/:id` | `invoices` | `update` | Cập nhật thông tin hóa đơn và các dòng chi tiết |
| `DELETE`| `/erp-invoices/:id` | `invoices` | `delete` | Xóa mềm hóa đơn (chỉ cho phép khi trạng thái `DRAFT`) |
| `POST` | `/erp-invoices/:id/cancel` | `invoices` | `update` | Hủy hóa đơn (chuyển trạng thái sang `CANCELLED`) |
| `PATCH` | `/erp-invoices/bulk-set-branch` | `invoices` | `update` | Gán chi nhánh hàng loạt cho danh sách hóa đơn (tự đồng bộ bút toán sổ cái) |
| `PATCH` | `/erp-invoices/bulk-set-notes` | `invoices` | `update` | Cập nhật ghi chú hàng loạt cho danh sách hóa đơn |
| `PATCH` | `/erp-invoices/:id/validate` | `invoices` | `update` | Đánh dấu xác thực hóa đơn hợp lệ/không hợp lệ |
| `GET` | `/erp-invoices/:id/traceability-graph` | `invoices` | `read` | Lấy đồ thị mạng lưới chứng từ liên kết đa tầng (PO/SO, Phiếu kho, Sao kê, Bút toán GL, Vụ việc Garage) kèm Zero-Trust RBAC mask |


### 4.2. Nhóm API Hạch toán Kế toán (`/api/v1/erp-invoices/:id`)

| Method | Endpoint | Resource | Action | Mô tả chi tiết |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/erp-invoices/:id/post`, `/:id/auto-post-standard` | `invoices` | `update` | Trả 409 (sổ cũ đã đóng) |
| `POST` | `/erp-invoices/:id/unpost` | `invoices` | `update` | Hủy hạch toán hóa đơn (xóa bút toán `JournalEntry` và cấn trừ Net-Off) |
| `POST` | `/erp-invoices/:id/net-off-vouchers` | `invoices` | `update` | Gán liên kết cấn trừ giao dịch sao kê ngân hàng / sổ quỹ vào hóa đơn |
| `DELETE`| `/erp-invoices/:id/net-off-vouchers/:voucherId`| `invoices` | `update` | Hủy liên kết cấn trừ giao dịch ngân hàng khỏi hóa đơn |

### 4.3. Nhóm API Đồng bộ Cổng Thuế GDT (`/api/v1/erp-invoices/portal`)

| Method | Endpoint | Resource | Action | Mô tả chi tiết |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/erp-invoices/portal/captcha` | `invoices` | `update` | Lấy hình ảnh và key Captcha từ Cổng thuế GDT |
| `POST` | `/erp-invoices/portal/login` | `invoices` | `update` | Đăng nhập Cổng thuế GDT với username, password, captcha |
| `GET` | `/erp-invoices/portal/token` | `invoices` | `update` | Lấy cấu hình Token/Cookie Cổng thuế đã lưu |
| `POST` | `/erp-invoices/portal/token` | `invoices` | `update` | Lưu cấu hình Token/Cookie/Tài khoản Cổng thuế vào Company Profile |
| `POST` | `/erp-invoices/portal/sync` | `invoices` | `update` | Kích hoạt đồng bộ hóa đơn từ GDT theo khoảng ngày (tự đọc Token/Cookie từ DB), tự tải XML ngầm |
| `POST` | `/erp-invoices/portal/bulk-download-xml` | `invoices` | `update` | Tải bổ sung tệp XML gốc từ GDT cho các hóa đơn chưa có XML trong DB (tự đọc Token/Cookie từ DB) |
| `POST` | `/erp-invoices/:id/sync-detail` | — | — | Đồng bộ chi tiết dòng mặt hàng từ GDT cho 1 hóa đơn cụ thể (tự đọc Token/Cookie từ DB). Chỉ ghi field GDT-owned, xem mục 5.y |
| `GET (SSE)` | `/erp-invoices/portal/progress` | — | — | Stream SSE tiến độ đồng bộ hóa đơn GDT thời gian thực |

Ghi chú payload SSE `portal/progress`: thêm trường tùy chọn `currentItem` (`HĐ 1847 · C26MSP · TÊN ĐỐI TÁC`) cho các bước lưu HĐ và tải XML (cả hàng loạt lẫn nền), dựng bởi `helpers/invoice-progress-ref.helper.ts`. Event trước và sau một HĐ dùng cùng `message` để phía web gộp thành một dòng log.

### 4.4. Nhóm API Tệp Đính Kèm, File R2 & Import/Export

| Method | Endpoint | Resource | Action | Mô tả chi tiết |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/erp-invoices/preview-pdf-match` | — | — | Xem trước kết quả ghép nối các file PDF mồ côi với hóa đơn trong DB |
| `POST` | `/erp-invoices/bulk-import-xml/buyer` | — | — | Tải lên hàng loạt file XML/PDF/ZIP hóa đơn đầu vào (`IN`) |
| `POST` | `/erp-invoices/bulk-import-xml/seller` | — | — | Tải lên hàng loạt file XML/PDF/ZIP hóa đơn đầu ra (`OUT`) |
| `GET` | `/erp-invoices/:id/download-url` | — | — | Lấy Pre-signed URL tải file PDF hoặc XML chính từ R2 |
| `POST` | `/erp-invoices/:id/upload-url` | — | — | Lấy Pre-signed URL để upload file PDF hoặc XML lên R2 |
| `POST` | `/erp-invoices/:id/pdfs` | — | — | Upload tệp PDF đính kèm (hỗ trợ nhiều file, phân loại chứng từ) |
| `POST` | `/erp-invoices/:id/attachments/link`| `invoices` | `update` | Liên kết file đính kèm từ kho chung (`erp_attachments`) |
| `DELETE`| `/erp-invoices/:id/attachments/:attachmentId`| `invoices` | `update` | Hủy liên kết file đính kèm chung |
| `GET` | `/erp-invoices/:id/pdfs/zip` | — | — | Tải gói ZIP chứa toàn bộ file PDF thật của 1 hóa đơn (không lấy zip NCC) |
| `POST` | `/erp-invoices/bulk-download-files` | — | — | Nén ZIP và tải về toàn bộ file PDF/XML theo bộ lọc query |
| `POST` | `/erp-invoices/bulk-download-selected`| — | — | Nén ZIP và tải về các file PDF/XML của danh sách hóa đơn được chọn |

> **Quy tắc chọn file khi xuất ZIP (bulk & từng hóa đơn)**: `types` chỉ gồm loại được chọn.
> - `pdf`: chỉ lấy PDF thật qua `resolveInvoicePdfFiles` (attachment có mime `application/pdf` hoặc đuôi `.pdf`, `pdf_files`, `pdf_file_key`); không bao giờ lấy zip/xml đính kèm.
> - `xml`: nếu `xml_file_key` là `.zip` của nhà cung cấp thì bóc các file `.xml` bên trong (`extractXmlFromZip`); nếu là `.xml` thì tải nguyên.
> - `zip`: tải nguyên gói zip gốc của nhà cung cấp (`resolveInvoiceZipFiles`: zip đính kèm hoặc `xml_file_key` đuôi `.zip`); thiếu → `_FILE_LOI.txt`.
> - Hóa đơn thiếu loại đã chọn được liệt kê trong `_FILE_LOI.txt` của gói ZIP. Thông báo lỗi liệt kê `(pdf, xml, zip)`.
> - Controller: các endpoint file nằm ở `controllers/invoice-files.controller.ts` (path giữ nguyên); controller chính `erp-invoices-core.controller.ts`.
| `GET` | `/erp-invoices/:id/pdfs/:key/content` | — | — | Stream trực tiếp nội dung PDF để xem trước inline |
| `GET` | `/erp-invoices/:id/pdfs/:key/download-url`| — | — | Lấy URL tải xuống file PDF đính kèm cụ thể |
| `DELETE`| `/erp-invoices/:id/pdfs/:key` | — | — | Xóa 1 file PDF đính kèm trong danh sách `pdf_files` |
| `GET` | `/erp-invoices/export/excel` | `invoices` | `read` | Xuất file Excel hóa đơn đồng bộ trực tiếp |
| `POST` | `/erp-invoices/export/excel/background` | `invoices` | `read` | Khởi chạy tác vụ xuất file Excel nền cho tập dữ liệu lớn |
| `GET` | `/erp-invoices/export/excel/background/history`| `invoices` | `read` | Lấy lịch sử các tác vụ xuất Excel nền của người dùng |
| `GET` | `/erp-invoices/export/excel/background/:jobId/download` | `invoices` | `read` | Tải về file kết quả xuất Excel nền theo Job ID |
| `GET (SSE)` | `/erp-invoices/export/excel/progress/stream`| — | — | Stream SSE tiến độ xuất Excel nền thời gian thực |

### 4.5. Nhóm API Dashboard Hóa đơn (`/api/v1/erp-invoices/dashboard`)

| Method | Endpoint | Resource | Action | Mô tả chi tiết |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/erp-invoices/dashboard/stats` | `invoices` | `read` | Biểu đồ xu hướng dòng tiền (`cashTrend`) theo tháng (Tiền vào/ra, Thuế vào/ra) |
| `GET` | `/erp-invoices/dashboard/partners` | `invoices` | `read` | Bảng kê tổng hợp doanh số mua/bán theo từng đối tác/MST |
| `GET` | `/erp-invoices/dashboard/partners/:taxCode/stats` | `invoices` | `read` | Chi tiết số liệu hóa đơn của một đối tác cụ thể theo MST |
| `GET` | `/erp-invoices/dashboard/export` | `invoices` | `read` | Xuất báo cáo Excel tổng hợp Dashboard hóa đơn |

---

## 5. Logic Nghiệp vụ Trọng tâm

### 5.1. Multi-Strategy XML Parser (`vietnam-invoice-xml.parser.ts`)
- Bộ parser thuần Node.js (`DOMParser`) tối ưu hóa tốc độ và không phụ thuộc thư viện nặng.
- **Chiến lược phân tích đa định dạng**:
  1. `TT78`: Chuẩn Thông tư 78 của Tổng cục Thuế (thẻ `<HDon>`, `<DLHDon>`, `<NDHDon>`, `<TTChung>`, `<NBan>`, `<NMua>`, `<DSHHDVu>`).
  2. `SINVOICE_V2`: Chuẩn Viettel SInvoice 2.0 (thẻ `<Invoice>`, `<BuyerInfo>`, `<SellerInfo>`, `<ItemInfo>`).
  3. `VINFAST`: Hóa đơn VinFast với ký tự mã hóa Latin/Tiếng Việt đặc thù.
  4. `GENERIC`: Fallback tự động quét mọi cấu trúc thẻ XML tìm kiếm trường tương đương.
- Tự động trích xuất thông tin người bán, người mua (MST, tên, địa chỉ, CCCD đối với cá nhân), diễn giải, số tiền trước thuế, thuế suất, tiền thuế, tiền chiết khấu và mảng chi tiết từng dòng mặt hàng.
- **Trích xuất Hóa đơn Gốc Liên quan (`related_invoice_no`, `related_serial_no`)**: Tự động bóc tách thẻ `<TTHDLQuan>` (`SHDCLQuan`, `KHHDCLQuan`), `<TTHDGoc>` (`SHDGoc`, `KHHDGoc`) hoặc phân tích regex từ trường ghi chú/diễn giải khi hóa đơn là loại Điều chỉnh (`tax_invoice_status = 3`) hoặc Thay thế (`tax_invoice_status = 2`). Tích hợp liên kết hai chiều vào Traceability Graph (`ADJUSTS`, `ADJUSTED_BY`, `REPLACES`, `REPLACED_BY`).
- Trích xuất mã tra cứu (`lookupCode`) và đường dẫn tra cứu (`providerLink`) từ khối `<TTKhac>` / `<TTin>`.

### 5.2. Đồng bộ Cổng Thuế GDT & Tự động Đăng nhập lại (Auto Re-login & Captcha Solving)
- **Lưu trữ Cấu hình Bảo mật (`company_profile`)**:
  - Tên đăng nhập / MST (`gdt_portal_username`), Token JWT (`gdt_portal_token`), Cookie phiên (`gdt_portal_cookies`).
  - Mật khẩu Cổng Thuế (`gdt_portal_password`) được mã hóa an toàn qua thuật toán AES-256-CBC với tiền tố `enc:<iv_hex>:<cipher_hex>` sử dụng secret key từ `GDT_ENCRYPT_SECRET` hoặc `JWT_SECRET`.
- **Khởi tạo Phiên & Cookie Jar Chống Chặn WAF F5 BIG-IP (`gdt-session.helper.ts`)**:
  - Cổng thuế GDT sử dụng F5 BIG-IP ASM WAF yêu cầu khởi tạo cookie từ `GET /` (Trang chủ) và cập nhật cookie qua `GET /api/captcha` trước khi gửi request đăng nhập. Nếu thiếu cookie WAF (`TS0114b13e`, `df9a...`), request sẽ lập tức bị chặn với lỗi HTTP `403: Hệ thống phát hiện hành vi không hợp lệ`.
  - Lớp `GdtCookieJar` quản lý việc bóc tách `set-cookie`, lưu trữ và sinh header `Cookie` hợp lệ qua từng bước.
  - Header giả lập trình duyệt chuẩn mực: `Origin: https://hoadondientu.gdt.gov.vn`, `Referer: https://hoadondientu.gdt.gov.vn/`, `end-point: /`, `action: `, `priority: u=1, i`, `request-id: <uuid>` và `User-Agent` Chrome chuẩn.
- **Giải mã Captcha SVG Tự động (`gdt-captcha-solver.helper.ts`)**:
  - Tải mã Captcha SVG từ `https://hoadondientu.gdt.gov.vn/api/captcha` thông qua `GdtCookieJar`.
  - Bộ giải `solveGdtSvgCaptcha` bóc tách các thẻ `<path>`, loại bỏ đường nhiễu (`stroke` không có `fill`), trích xuất chuỗi lệnh đường vẽ (`d` attribute command patterns) và đối chiếu với từ điển mô hình `GDT_CAPTCHA_MODEL` để giải chuỗi 6 ký tự chính xác.
- **Kiểm tra Tính hợp lệ của Token (`checkTokenValid`)**:
  - Gọi trực tiếp endpoint `https://hoadondientu.gdt.gov.vn/api/security-taxpayer/profile`.
  - Trả về `true` khi `res.ok && res.status !== 401 && res.status !== 403`, tránh gọi các endpoint tra cứu hóa đơn rỗng tham số gây lỗi HTTP 500.
- **Quy trình Tự động Đăng nhập lại (`autoReloginWithRetry`)**:
  - Tự động lấy cấu hình username/password giải mã từ DB.
  - Khởi tạo `GdtCookieJar`, nạp cookie khởi tạo và lấy Captcha qua `GdtCookieJar`.
  - Tự giải mã Captcha qua `solveGdtSvgCaptcha`.
  - Gửi POST `/security-taxpayer/authenticate` kèm `request-id` và cookie WAF tối đa 3 lần (`maxRetries = 3`, khoảng cách `retryDelayMs = 60s`).
  - Khi thành công, tự động lưu Token mới và Cookie vào `company_profile` và tiếp tục luồng xử lý.
- **Cơ chế Tự phục hồi trong Tiến trình Cron (`ErpInvoicesCronService`)**:
  - Khi tiến trình cron chạy định kỳ: nếu token chưa có hoặc `checkTokenValid` trả về `false`, Cron Job chủ động gọi `autoReloginWithRetry()` để tự lấy token mới.
  - Chỉ khi cả 3 lần tự đăng nhập lại đều thất bại, hệ thống mới gửi thông báo lỗi `Token GDT hóa đơn hết hạn` tới người dùng qua `NotificationsPublisherService` (v2, bảng `notifications_inbox`).
- **Kiểm tra Hồ sơ Người nộp thuế (`validatePortalTaxpayer`)**:
  - Đối chiếu danh sách mã số thuế trả về từ hồ sơ GDT (`username`, `id`, `groupId`, `tinInfoTT86.mst`,...) với MST doanh nghiệp trong `company_profile` để chặn nguy cơ kéo nhầm dữ liệu đơn vị khác (`GDT_TAXPAYER_MISMATCH`).
- **Cửa sổ ngày & Phân trang (`helpers/gdt-date-window.helper.ts`)**:
  - Kéo danh sách theo cửa sổ ngày, mỗi cửa sổ tối đa `GDT_QUERY_WINDOW_DAYS` ngày (mặc định 9, kẹp 1–31), `size=50`, tối đa 50 trang/cửa sổ/endpoint, cursor `state`.
  - Hàng đợi cửa sổ trong `syncFromPortal`: cổng trả 400 hoặc cửa sổ chạm trần 50 trang thì chia đôi và quét lại (đếm `truncatedWindows`). Cửa sổ 1 ngày không chia được nữa thì ghi `failedSegments`.
  - Khoảng trễ ngẫu nhiên 4-7 giây giữa các request để tránh bị chặn IP/tài khoản.
- **Quét lùi của Cron (`GDT_CRON_LOOKBACK_DAYS`, mặc định 35)**:
  - Mỗi lượt quét từ `hôm nay − 35 ngày` đến hôm nay theo giờ Việt Nam (không dùng `getMonth()` của server). Hóa đơn lập muộn qua ranh giới tháng được bắt ở lượt sau.
  - Mua vào lỗi không chặn bán ra. Có `failedSegments`, `truncatedWindows`, `identityConflicts` hoặc lỗi thì gửi notification `WARNING` "Đồng bộ hóa đơn chưa đầy đủ" (không cần `userId`).
- **Định danh hóa đơn (`helpers/invoice-identity.helper.ts`, `buildInvoiceIdentityWhere`)**:
  - Cùng hóa đơn khi trùng: chiều, số hóa đơn, ký hiệu, năm lập, MST đối tác (người bán với IN, người mua với OUT), tổng tiền.
  - Cùng khóa nhưng khác năm hoặc khác đối tác: lưu riêng. Cùng năm, cùng đối tác, cùng tiền, khác ngày: cùng hóa đơn, không chèn thêm.
  - Cùng khóa nhưng khác tổng tiền: lưu riêng và ghi `identityConflicts` (số, ký hiệu, tiền cũ/mới) để kiểm tra.
  - Ký hiệu và MST null khớp bằng `IS NULL`, không để TypeORM bỏ qua điều kiện.
  - Hóa đơn gốc khi điều chỉnh/thay thế (`syncRelatedInvoiceStatus`): nếu có nhiều bản ghi cùng số/ký hiệu/đối tác khác năm, chọn bản ghi có ngày lập gần nhất không muộn hơn hóa đơn thay thế (`pickOriginalInvoiceCandidate`); không chọn được thì bỏ qua và log.
- **Tra cứu bằng số hóa đơn đơn lẻ (`invoice-lifecycle.service.ts`, `findSingleByNumber`)**: nếu số hoặc ký hiệu trùng nhiều bản ghi, trả `BadRequestException` yêu cầu nhập theo `ký hiệu_số`, không trả bản ghi tùy ý.
- **Cập nhật Trạng thái Hóa đơn Gốc Liên quan**:
  - Khi gặp hóa đơn thay thế hoặc điều chỉnh (mã trạng thái 4 hoặc 5), tự động tìm và cập nhật trạng thái của hóa đơn gốc trong DB (`tax_invoice_status`).

### 5.3. Hạch toán Kế toán Kép (Double-Entry Posting)
- Sổ cũ `erp_journal_entries` không nhận thêm hay sửa bút toán (chốt 2026-12-14); chỉ xem và gỡ. Bút toán mới nằm ở sổ V2 (`posting-flow-finance`).
- Khi gọi `unpostInvoice`: Tự động xóa bút toán `JournalEntry` tương ứng và xóa sạch các bản ghi cấn trừ `erp_invoice_voucher_netoff`.

### 5.4. Trích xuất Metadata Tự động, AI Backfill & Subscribers
- **Biển số xe (`license_plate`)**: Helper `invoice-metadata.helper.ts` tự động nhận diện các định dạng biển số xe Việt Nam (vd: `51G-123.45`, `50F-090.80`, `50H-319.73`, `30H 987.65`, `50E82434`) từ `description`, `notes` và dòng hàng hóa `items.description`.
- **AI Backfill CLI Tool (`scripts/backfill-invoice-license-plates.ts`)**: Công cụ CLI tự động trích xuất và cập nhật biển số xe cho hóa đơn bán ra lịch sử bằng AI (`AiHubCoreModule` qua định dạng TOON và Gemini 3.7 Flash Tier `low`), hỗ trợ `--dry-run`, lọc theo `--branch=<branchCode>`, và `--force`.
- **Lệnh sửa chữa / Quyết toán (`settlement_order`)**: Nhận diện các mẫu mã sửa chữa như `RO-...`, `QTO-...`, `GR-...`, `-WO-...`, `Lệnh SC...`.
- **Subscriber Phụ tùng VinFast (`ErpInvoiceItemSubscriber`)**: Tự động bắt sự kiện `beforeInsert` và `beforeUpdate` trên `ErpInvoiceItem` để trích xuất mã linh kiện chuẩn (3 chữ cái in hoa + 8 chữ số + 0-2 ký tự) hoặc các trường hợp đặc thù như pin cao áp (`BAT21001011`, `EEP73110011AP`) và động cơ điện bảo hành.

### 5.5. Tích hợp Thuộc tính Động & Thuộc tính Chung (Dynamic Custom & Global Attributes)
- **Tự động nhúng trong DTO response**: Toàn bộ endpoint lấy danh sách (`GET /api/v1/erp-invoices`) và chi tiết (`GET /api/v1/erp-invoices/:id`) đều tự động nạp và trả về:
  - `category`: Thông tin chi tiết danh mục (`categories_management`).
  - `categoryId`: ID danh mục liên kết.
  - `attributes`: Key-value map các thuộc tính theo danh mục.
  - `globalAttributes`: Key-value map các thuộc tính chung toàn phân hệ (`module_key = 'INVOICE'`).
  - `customAttributes`: Object thuộc tính tổng hợp.
  - `attributeValues`: Mảng chi tiết từng thuộc tính (`{ id, attrDefId, attrCode, attrName, fieldType, valueText, isGlobal }`).
- **Batch loading hiệu năng cao**: `InvoiceQueryService.findAll()` sử dụng cơ chế gom ID hóa đơn và truy vấn hàng loạt qua `In(invoiceIds)` (1 query duy nhất, không phát sinh N+1 queries).

### 5.6. Tự động Định khoản Kế toán theo Mã Số Thuế & Phụ tùng VinFast (`invoice-tax-code-accounting.helper.ts`)
- **Nguyên tắc phân loại tài khoản Nợ khi hạch toán Hóa đơn mua vào (`direction = 'IN'`)**:

### 5.7. Bộ Lọc Cột Nâng Cao, Composite Options & Chế độ Chọn Tất Cả (`__ALL_MATCHING__`)
- **Composite Column Options (`getColumnOptions` & `getItemColumnOptions`)**:
  - Đối với cột `invoiceNo`: sinh `value = invoice_no:::serial_no` và `label = invoice_no (serial_no)` (hoặc `(serial_no)` khi chưa có số HĐ).
  - Đối với cột `partner`: sinh `value = tax_code:::partner_name` và `label = partner_name (tax_code)`.
  - Giúp phân biệt duy nhất các bản ghi trùng số hóa đơn nhưng khác ký hiệu, tránh hiện tượng tick nhầm checkbox giữa các hóa đơn khác nhau.
- **Xử lý Filter `_applyColumnFilters`**:
  - Tự động bóc tách chuỗi `:::` để match chính xác cặp `(invoice_no, serial_no)` hoặc `(tax_code, partner_name)`.
  - **Hỗ trợ `__ALL_MATCHING__`**: Khi nhận `vals = ["__ALL_MATCHING__", keyword]`, backend áp dụng bộ lọc đa từ khóa (`applyMultiKeywordFilter` / `applyMultiKeywordMultiFieldFilter`) trên các trường tương ứng của cột thay vì điều kiện `IN (...)`.
  - **Hỗ trợ tìm kiếm nâng cao**: Nhận diện tìm chính xác `"..."` và tìm nhiều từ khóa theo `;` (OR logic).
  1. **Tài khoản `632` (Giá vốn hàng bán / Giá vốn dịch vụ)**:
     - Các mã số thuế phụ tùng VinFast hoặc mã chỉ định: `3703030236`, `0304980826`, `0313189917`, `0315735600`.
     - Hóa đơn có chứa mã linh kiện phụ tùng VinFast trong mô tả hoặc chi tiết mặt hàng.
     - Fallback mặc định cho tất cả các nhà cung cấp/mã số thuế khác chưa được phân loại cụ thể.
  2. **Tài khoản `642` (Chi phí quản lý doanh nghiệp)**:
     - Các mã số thuế chi phí quản lý chỉ định: `0100686209-002`, `0312650437`, `0318880490`, `0104093672`, `0318115309`, `0317121966`.
- **Cơ chế Tự động sinh Định khoản**: Khi hóa đơn có liên kết chứng từ hoặc khi mở drawer nội bộ, hệ thống tự động sinh cấu trúc bút toán Nợ (`632`/`642`), Nợ VAT (`1331`), Có (`331`/`1121`/`1111`) mà không ép buộc thao tác bật thủ công.

### 5.7. Tự động Phân loại Chi nhánh & Quét trước DB Cache (`invoice-branch.helper.ts`, `out-invoice-display.helper.ts`)
- **Cơ chế Quét trước DB (Pre-scan Branch Cache)**:
  - `InvoicePortalService.preloadBranchCache()` tự động quét toàn bộ chi nhánh active từ `erp_branches` nạp vào RAM cache khi khởi động và trước mỗi lượt sync, hỗ trợ tra cứu $O(1)$ an toàn và loại bỏ log warning lặp lại.
- **Quy tắc phân loại Hóa đơn Bán ra (`direction = 'OUT'`)**:
  - Khớp MST người mua trong `DAO_TRI_OUT_TAX_CODES` (`0110269067-001`, `0110269067`, `0202357718`, `0108926276`) hoặc tiền tố lệnh quyết toán (`S52801`, `S52802`, `S64701`) $\to$ Chi nhánh **Đào Trí** (`ĐT`).
  - Các trường hợp còn lại $\to$ Fallback về chi nhánh **Phổ Quang** (`PQ`).
- **Quy tắc phân loại Hóa đơn Mua vào (`direction = 'IN'`)**:
  - Khớp MST người bán/người mua trong `DAO_TRI_IN_TAX_CODES` (`0202357718` - VinFast) $\to$ Chi nhánh **Đào Trí** (`ĐT`).
  - Nếu không khớp rule cứng $\to$ Fallback tìm theo lịch sử chi nhánh của các hóa đơn IN trước đó cùng `sellerTaxCode` (`resolveHistoricalBranchForIn`).
- **Kiểm soát Cron Job theo môi trường (`isCronEnabled()`)**:
  - `ErpInvoicesCronService` tự động kiểm tra `isCronEnabled()`: mặc định tắt tự động đồng bộ trên localhost/development, chỉ kích hoạt khi ở `production` hoặc khi đặt `ENABLE_CRON=true` trong file `.env`.

### 5.7. Bộ lọc & Tìm kiếm Đa trường Hóa đơn (Multi-field Column Search & Dynamic Options)
- **`InvoiceQueryService.getColumnOptions`**:
  - Đối với cột `invoiceNo`: Truy vấn distinct các cặp `(invoice_no, serial_no)`, hỗ trợ tìm kiếm kết hợp đa từ khóa trên cả 2 trường `['inv.invoice_no', 'inv.serial_no']` qua `applyMultiKeywordMultiFieldFilter`. Giá trị `value` trả về theo format định danh kép composite `"${invoice_no}:::${serial_no}"` và `label` trả về dạng `Số HĐ (Ký hiệu)` (vd: `0001234 (1C26TGA)`). Đếm total chuẩn xác cho Infinite Scroll bằng cách clone query và bỏ groupBy.
  - Đối với cột `partner`: Truy vấn distinct các cặp Tên đối tác và MST theo chiều (`IN` $\to$ `seller_name`, `seller_tax_code`; `OUT` $\to$ `buyer_name`, `buyer_tax_code`), hỗ trợ tìm kiếm đa từ khóa trên cả tên và mã số thuế đồng thời. Giá trị `value` trả về theo format định danh kép composite `"${tax_code}:::${name}"` và `label` trả về dạng `Tên đối tác (MST)`.
- **`InvoiceQueryService._applyColumnSearch` & `_applyColumnFilters`**:
  - `invoiceNo`: Tìm kiếm và lọc mảng đồng thời trên cả `inv.invoice_no` và `inv.serial_no`. Tự động bóc tách composite value dạng `invoiceNo:::serialNo` để so khớp chính xác từng hóa đơn, tránh xung đột giữa các hóa đơn có cùng số nhưng khác ký hiệu.
  - `partner`: Tìm kiếm và lọc mảng đồng thời trên cả Tên đơn vị và Mã số thuế (MST/CCCD). Tự động bóc tách composite value dạng `taxCode:::partnerName` để lọc chính xác theo từng đối tác.

### 5.8. Quản lý, Bộ lọc & Tự động Tính toán Dòng Hàng Hóa Đơn (`findAllItems`, `getItemColumnOptions`)
- **Truy vấn Dòng hàng (`findAllItems`)**:
  - Hỗ trợ phân trang, lọc nâng cao theo `column_filters` (hỗ trợ chế độ `__ALL_MATCHING__`, `__BLANK__`), tìm kiếm đa cột qua `column_search`.
  - Hỗ trợ lọc các cột số tiền & số lượng: `quantity`, `unitPrice`, `preVatAmount`, `vatAmount`, `discountAmount`, `totalAmount` cùng các cột diễn giải, đối tác, MST, mã hàng, `taxInvoiceStatus`, `branchId` / `branchName`.
  - Hỗ trợ lọc thẻ nhãn qua `tag_id` (`sys_entity_tags`), lọc `seller_name`, `buyer_name`.
  - `leftJoin('erp_branches', 'b', 'b.id = inv.branch_id')` để lấy thông tin chi nhánh cho từng dòng hàng.
  - **Cơ chế Tính toán Bù trừ Tự động (Dynamic Fallback Calculation)**:
    - Khi dòng hàng từ cổng thuế GDT hoặc XML không có sẵn `vat_amount` (giá trị 0 trong DB): Tự động tính `vatAmount = Math.round(preVatAmount * vatRate)`.
    - Khi `total_amount` bằng 0: Tự động tính `totalAmount = preVatAmount + vatAmount - discountAmount`.
    - Áp dụng tính toán tức thời cho cả mảng `items`, tổng kết footer `summary` và file xuất Excel `exportItemsExcel`.
- **Danh sách Tùy chọn Cột Dòng Hàng (`getItemColumnOptions`)**:
  - Lấy distinct options cho tất cả các cột số tiền, số lượng, diễn giải, đối tác, trạng thái GĐT (`taxInvoiceStatus`), chi nhánh (`branchId`) kèm lọc chéo phụ thuộc (`filtersStr`) để các popover tự động thu hẹp lựa chọn.
  - Hỗ trợ loại bỏ dấu phân cách phần nghìn (`.`, `,`) khi tìm kiếm số tiền và số lượng.

### 5.9. Đồng Nhất Luồng Bulk Upload ZIP/XML & Smart Backfill Dữ Liệu Hóa Đơn (`invoice-import.service.ts`)
- **Giải nén Đệ quy Đa tầng (Recursive Nested ZIP Extraction)**:
  - Tự động nhận diện và giải nén các tệp ZIP lồng nhau (ZIP chứa các file ZIP con và XML/PDF) mà không giới hạn cấp độ lồng nhau.
- **Lưu trữ Chi tiết Dòng Hàng (`erp_invoice_items`) & Trích xuất `itemCode`**:
  - Tự động bóc tách từng dòng hàng hóa (`DSHHDVu/HHDVu`), trích xuất mã linh kiện/phụ tùng (`itemCode` hoặc qua subscriber) và lưu trực tiếp vào bảng `erp_invoice_items`.
- **Tự động Suy diễn Chi nhánh (`branchId`)**:
  - Hóa đơn mua vào (`direction = 'IN'`): Tự động gán chi nhánh qua `resolveBranchForInInvoice` (Đào Trí cho VinFast hoặc lịch sử MST).
  - Hóa đơn bán ra (`direction = 'OUT'`): Tự động gán chi nhánh qua `resolveBranchForOutInvoice` (Đào Trí cho khách hàng Đào Trí/mã lệnh hoặc Phổ Quang).
- **Kích hoạt Đồng bộ Phụ tùng VinFast Tự động**:
  - Tự động kích hoạt `vinfastPartsService.syncCatalog({})` và `syncLedger({})` sau khi import nếu phát hiện hóa đơn VinFast, đảm bảo sổ cái tồn kho và danh mục phụ tùng luôn cập nhật tức thời tương đương luồng sync GDT.
- **Cập nhật Trạng thái Hóa đơn Gốc Liên quan**:
  - Khi import hóa đơn Thay thế (`tax_invoice_status = 2` / mã loại 2) hoặc Điều chỉnh (`tax_invoice_status = 3` / mã loại 3), tự động tìm hóa đơn gốc và cập nhật trạng thái tương ứng (`4`: Bị thay thế, `5`: Bị điều chỉnh).
- **Cơ chế Bù đắp Thông minh & Bỏ qua An toàn (Smart Backfill & Safe Skip)**:
  - Khi phát hiện hóa đơn đã tồn tại trong DB (`invoice_no` + `serial_no` + `direction` + `seller_tax_code`):
    - **Backfill XML gốc**: Nếu DB chưa có `xml_file_key`, tải file XML lên R2 và cập nhật vào hóa đơn.
    - **Backfill File PDF**: Nếu có file PDF mới, tự động upload R2 và chèn vào `pdf_files`.
    - **Backfill Dòng Hàng (`items`)**: Nếu DB chưa có dòng hàng, tự động lưu mảng dòng hàng từ XML vào `erp_invoice_items`.
    - **Backfill Chi nhánh (`branch_id`)**: Nếu DB chưa có chi nhánh, tự động suy diễn và cập nhật.
    - **Safe Skip**: Nếu hóa đơn đã đầy đủ thông tin (đã có XML, PDF, items, chi nhánh), hệ thống an toàn bỏ qua (`skippedCount++`) mà không ghi đè dữ liệu kế toán/đối soát hiện có.

### 5.10. Xuất Báo Cáo Excel Đa Sheet Chuẩn Mực (`exportInvoicesExcel` / `exportExcel`)
- **Cấu trúc Bảng Tính & Bố Cục Chuẩn**:
  - **Hàng 1 (Row 1 - SUM)**: Công thức Excel sống `=SUM(Col5:ColN)` (kèm `result` fallback), nền `#F1F5F9`, font Calibri 10.5pt Bold `#0F172A`, height `22pt`, nhãn `"TỔNG CỘNG (SUM)"`.
  - **Hàng 2 (Row 2 - SUBTOTAL)**: Công thức sống `=SUBTOTAL(9,Col5:ColN)` tự động cập nhật khi người dùng lọc dữ liệu, nền xanh pastel `#EFF6FF`, font Calibri 10.5pt Bold `#1E40AF`, height `22pt`, nhãn `"TỔNG THEO BỘ LỌC (SUBTOTAL)"`.
  - **Hàng 3 (Row 3)**: Dòng trống phân cách trang nhã (height `10pt`).
  - **Hàng 4 (Row 4 - Header Table)**: Nền Dark Slate duy nhất `#334155`, chữ trắng in đậm 11pt, height `28pt`, căn giữa.
  - **Hàng 5 trở đi**: Dữ liệu chi tiết. STT/Mã/Ngày căn giữa, Tên/Mô tả căn trái, Số tiền/SL căn phải.
  - **Freeze Panes**: Cố định cuộn tại Hàng 4 (`views = [{ state: 'frozen', ySplit: 4 }]`).
  - **AutoFilter**: Đặt tại Hàng 4 từ cột đầu đến cột cuối.
  - **Chân bảng**: Loại bỏ dòng tổng cộng cuối bảng (vì đã có SUM & SUBTOTAL cố định ở đầu trang).
- **Quy chuẩn Thứ tự & Tên Sheet**:
  - **Xuất Tổng (Batch Export)** gồm 4 Sheet:
    1. `Bảng kê`: Bảng kê danh sách tất cả hóa đơn & tham chiếu cấn trừ (hỗ trợ tùy chọn cột động qua `selected_columns`).
    2. `Tổng quan HHDV`: Bảng tổng quan tổng hợp theo mã hàng, sản lượng, đơn giá bình quân, thành tiền *(đặt trước Bảng kê HHDV)*.
    3. `Bảng kê HHDV`: Bảng kê chi tiết từng dòng hàng hóa/dịch vụ của toàn bộ hóa đơn.
    4. `Công nợ theo đối tượng`: Bảng tổng hợp công nợ & số dư lũy kế theo đối tác.
  - **Xuất Đơn lẻ theo Hóa đơn từ Drawer (`id`)** gồm 6 Sheet:
    1. `Chi tiết HĐ`: Thông tin chi tiết của riêng hóa đơn đang chọn kèm cấn trừ và số dư còn lại.
    2. `Bảng kê HHDV HĐ`: Chi tiết các dòng hàng hóa của riêng hóa đơn đang chọn.
    3. `Bảng kê đối tác`: Bảng kê toàn bộ các hóa đơn đã phát sinh của đối tác đó.
    4. `Tổng quan HHDV đối tác`: Tổng hợp sản lượng và đơn giá bình quân theo mã hàng của đối tác đó.
    5. `Bảng kê HHDV đối tác`: Bảng kê chi tiết tất cả dòng hàng hóa trong các hóa đơn của đối tác.
    6. `Công nợ đối tác`: Bảng tổng hợp công nợ & dư nợ lũy kế của đối tác đó.
- **Tùy Chọn Cột Động (`selected_columns`) & Dynamic Sheet Layout**:
  - **Tham số `selected_columns`**: `ErpInvoiceQuery` chấp nhận `selected_columns` dạng mảng `string[]` hoặc chuỗi phân tách bằng dấu phẩy `string` (ví dụ: `stt,invoice_no,seller_name,total_amount`).
  - **Helper `resolveActiveColumns`** (`invoice-export-excel-columns.helper.ts`): Ánh xạ danh sách cột được chọn từ 22 cột mặc định của Sheet `Bảng kê`. Luôn đảm bảo cột `stt` tồn tại để giữ tính toàn vẹn cấu trúc. Mỗi cột được định nghĩa đầy đủ cấu hình alignment, fill, numFmt và width.
  - **Duyệt và Style Động** (`invoice-export-excel-writers.helper.ts`): Hàm `writeSummaryRows` duyệt trực tiếp qua `activeColumns` (index thực tế `1..activeColumns.length`) thay vì hardcode cell index cố định, tự động tính toán lại công thức `SUM`, `SUBTOTAL`, và căn chỉnh nhãn hàng tổng cộng an toàn theo `effectiveLabelCol`.
  - **Cache Fingerprint Chống Trùng**: `InvoiceExportBackgroundService.buildQueryFingerprint()` chuẩn hóa và sắp xếp mảng `selected_columns`, rồi dựng chuỗi JSON ổn định (`stableStringify`, **không băm SHA-256**) để phân biệt file kết quả giữa các yêu cầu xuất khác bộ cột. Job nền, SSE, lịch sử và reuse nằm ở `ExportJobRunner` dùng chung (`src/common/export-jobs/export-job-runner.ts`, in-memory: mất khi restart, không chia sẻ giữa replica); service invoice chỉ dựng fingerprint/tên file và truyền producer `exportExcel`.
- **Cột Chi nhánh & Cấn trừ & Thuế suất**:
  - **Vị trí Cột Chi nhánh**: Nằm ngay bên phải cột *Trạng thái* trên cả sheet `Bảng kê` và sheet `Bảng kê HHDV`.
  - **Cụm Cột Tham Chiếu Cấn Trừ**: Gom 5 cột tham chiếu cấn trừ (*Tham chiếu*, *Ngày giao dịch*, *Nội dung giao dịch*, *Số tiền tham chiếu*, *Số tiền cấn trừ*) với màu nền pastel xanh nhạt (`#F0F9FF` / `#DCEEFB`).
  - **Cột Còn lại**: Nổi bật với màu vàng hổ phách nhạt (`#FEFCE8` / `#FFFDE68A`) thể hiện số dư còn lại của hóa đơn sau cấn trừ.
  - **Cột Mã hàng hóa (`itemCode`)**: Đặt ngay bên trái cột *Tên hàng hóa, dịch vụ* trên cả sheet `Bảng kê HHDV` và sheet `Tổng quan HHDV`.
  - **Cột Thuế suất (`vatRate`)**: Định dạng `%` chuẩn mực qua helper `formatVatRate` (`8%`, `10%`, `0%`, `5.25%`, `KCT`, `KKKNT`, ...).
  - **Định dạng Số liệu & Đơn vị tính**:
    - Chuẩn hóa toàn bộ cột số lượng và số tiền theo định dạng `#,##0.00`.
    - Toàn bộ Đơn vị tính (UOM) được chuyển đổi sang chữ in hoa (`UPPERCASE`).

### 5.11. Cơ chế Sắp xếp & Phân trang QueryBuilder (Sorting & Pagination Gotchas)
- **Sắp xếp theo Số hóa đơn (`invoiceNo`)**:
  - Cột `invoice_no` lưu dưới dạng `varchar(128)`. Khi người dùng yêu cầu sắp xếp theo `invoiceNo`, hệ thống trích xuất phần số qua biểu thức POSIX regex PostgreSQL: `NULLIF(regexp_replace(inv.invoice_no, '\D', '', 'g'), '')::numeric`.
  - **TypeORM Gotcha khi kết hợp Collection Joins và Pagination (`skip`/`take`)**:
    - Khi truy vấn `findAll` thực hiện `leftJoinAndSelect` với quan hệ mảng (`items`, `attachments`) cùng `skip` / `take`, TypeORM sẽ tách thành 2 bước thực thi (subquery lấy danh sách IDs phân trang).
    - **Tuyệt đối không truyền biểu thức raw SQL chứa dấu chấm hoặc ngoặc trực tiếp vào `qb.orderBy(...)`** (ví dụ `qb.orderBy("NULLIF(regexp_replace(inv.invoice_no...))")`). TypeORM regex parser sẽ tách chuỗi tại dấu chấm `.` đầu tiên và nhận định phần trước dấu chấm là tên table alias (`"NULLIF(regexp_replace(inv"`), gây lỗi sập hệ thống `TypeORMError: "..." alias was not found. Maybe you forgot to join it?`.
    - **Quy chuẩn xử lý**:
      1. Đăng ký alias tường minh qua `qb.addSelect("NULLIF(regexp_replace(inv.invoice_no, '\\D', '', 'g'), '')::numeric", 'inv_invoice_no_num')`.
      2. Gọi `qb.orderBy('inv_invoice_no_num', orderDirection, 'NULLS LAST')`.
      3. Gọi `addOrderBy('inv.invoiceNo', orderDirection)` làm tiêu chí thứ cấp ổn định thứ tự các số hóa đơn có cùng phần số hoặc chuỗi ký tự thuần.

### 5.y Quy tắc sở hữu field khi đồng bộ chi tiết GDT (`syncInvoiceDetailFromJson`)
- Luồng ghi: `syncInvoiceDetailFromJson` → `InvoicePortalDetailApplier.applyPortalDetail` (`services/sub-services/invoice-portal-detail-applier.service.ts`), một transaction. Helper thuần: `helpers/portal-detail-merge.helper.ts`. Không còn gọi `lifecycleService.update` từ luồng này.
- **Field GDT-owned (ghi đè khi khác)**: header `sellerName`, `sellerAddress`, `buyerName`, `buyerAddress`, `buyerPersonalName`, `buyerCccd`, `buyerTaxCode`, `description`, `preVatAmount`, `vatAmount`, `discountAmount`, `totalAmount`, `taxInvoiceStatus`, `taxProcessStatus`; dòng hàng `description`, `unit`, `quantity`, `unitPrice`, `preVatAmount`, `vatRate`, `vatAmount`, `discountAmount`, `totalAmount`.
- **Field ERP tự quản (không bao giờ ghi)**: `categoryId`, `invoiceCategory`, `branchId`/`branchIds`, `notes`, `paymentDocumentNos`, `purchaseOrderId`, `salesOrderId`, `status`, `postingStatus`/`journalEntryId`, `isValid`, `attributes`, file PDF/XML; dòng hàng `itemCode`, `invoiceSubcategory`.
- **Suy ra (chỉ điền khi đang rỗng)**: `settlementOrder`, `licensePlate` (từ `buildMetadataFillPatch`).
- Ghép dòng hàng theo mô tả đã chuẩn hóa (`matchPortalItems`): dòng khớp giữ nguyên `id` (nên `vinfast_parts_ledger` không bị cascade xóa); dòng GDT không khớp thành insert; dòng cũ không còn trên GDT thành delete.
- Giới hạn đã chấp nhận: field GDT-owned do người dùng sửa tay vẫn bị ghi đè ở lần đồng bộ chi tiết kế tiếp; chưa có cờ theo dõi từng field.

### 5.x Xử lý lỗi 5xx của Cổng thuế khi `syncFromPortal`
- `fetchWithRetry` retry 5xx tối đa 3 lần với backoff `2s·n² + jitter` (429: `5s·n`). 401/403 không retry: ném `GdtTokenExpiredError`, `syncFromPortal` relogin một lần rồi thử lại đúng request; nếu relogin thất bại thì dừng quét nhưng vẫn lưu phần đã tải.
- Nếu một segment (endpoint × cửa sổ ngày × trang) vẫn trả non-OK: ghi vào `failedSegments` (`<endpoint> (ttxly=N) ngày dd/mm/yyyy trang N: HTTP <status>`), bỏ qua segment đó, tiếp tục segment còn lại.
- Cuối tiến trình, nếu có `failedSegments`: trả về trong kết quả + gửi notification `WARNING` "Đồng bộ hóa đơn chưa đầy đủ". Nếu mọi request đều lỗi (không request nào OK): throw `BadRequestException` kèm segment lỗi đầu tiên → notification `ERROR`.

---

## 6. Tích hợp Liên Module

```mermaid
graph TD
    GDT["Cổng Thuế GDT<br/>(hoadondientu.gdt.gov.vn)"] -->|Token / Sync XML| INVOICE["erp-invoices-core<br/>(ErpInvoice)"]
    R2["Cloudflare R2 Storage"] <-->|PDF / XML / Zip Streaming| INVOICE
    INVOICE -->|Post HĐM/HĐB Journal Entries| ACC["accounting-core<br/>(JournalEntry)"]
    INVOICE <-->|Net-Off Cấn trừ| BANK["bank-transactions-core<br/>(ErpBankTransaction)"]
    INVOICE -->|Trigger Recalc FIFO| VF["vinfast-parts<br/>(VinfastPartsStock)"]
    INVOICE -->|Notify Expiry / Sync Status| NOTIF["notifications-inbox<br/>(NotificationsPublisherService)"]
    INVOICE -->|Resolve Branch| BRANCH["branches-management<br/>(BranchManagement)"]
    PO["purchase-orders-core<br/>(PurchaseOrder)"] -->|Link Invoice| INVOICE
```

1. **`accounting-core`**: Hạch toán sổ cái kế toán kép, đồng bộ chi nhánh cho chứng từ kế toán khi gán lại chi nhánh hóa đơn (`updateJournalEntryBranch`).
2. **`bank-transactions-core`**: Quản lý cấn trừ giữa hóa đơn và giao dịch sao kê/sổ quỹ (`erp_invoice_voucher_netoff`).
3. **`r2`**: Lưu trữ và phục vụ tải xuống tệp PDF, XML, đính kèm nhiều tệp dạng JSONB và nén ZIP trực tiếp.
4. **`vinfast-parts`**: Tự động kích hoạt tính toán lại sổ cái phụ tùng FIFO khi có hóa đơn phụ tùng mới được đồng bộ.
5. **`notifications-inbox`**: Gửi thông báo hệ thống (qua `NotificationsPublisherService`) khi token GDT hết hạn hoặc khi tác vụ đồng bộ/xuất file nền hoàn tất.
6. **`purchase-orders-core`**: Liên kết số hóa đơn nhà cung cấp (`supplier_invoice_no`) và ID hóa đơn vào đơn mua hàng.
7. **`module-config`**: Quản lý danh mục phân loại (`category_id`) và các trường thuộc tính tùy chỉnh động (`erp_entity_attribute_values` với `entity_type = 'INVOICE'`). Được cấu hình qua Action Dropdown trang Hóa đơn / menu Thiết lập chung và hiển thị/chọn tại cột phải trong Drawer Hóa đơn.

---

## 7. Quy tắc Kiểm thử & Báo cáo Chất lượng

### 7.1. Lệnh Kiểm thử Chuyên biệt
Khi có bất kỳ thay đổi nào liên quan đến module `erp-invoices-core`, luôn chạy bộ test suite chuyên biệt:

```bash
# Chạy toàn bộ test suites của module Hóa đơn
bunx jest src/erp-invoices-core

# Chạy test độc lập từng phần
bunx jest src/erp-invoices-core/services/invoice-lifecycle.service.spec.ts
bunx jest src/erp-invoices-core/services/invoice-portal.service.spec.ts
bunx jest src/erp-invoices-core/services/invoice-import.service.spec.ts
bunx jest src/erp-invoices-core/services/invoice-files.service.spec.ts
bunx jest src/erp-invoices-core/services/invoice-query.service.spec.ts
bunx jest src/erp-invoices-core/helpers/gdt-captcha-solver.helper.spec.ts
bunx jest src/erp-invoices-core/helpers/gdt-session.helper.spec.ts
bunx jest src/erp-invoices-core/helpers/invoice-branch.helper.spec.ts
```

### 7.2. Kiểm tra Kiểu dữ liệu & CI
```bash
# Kiểm tra TypeScript typecheck toàn dự án
bun run check:ci
```

---

## 8. Kiến trúc Frontend & Cấu trúc Atomic (`erp-web`)

> [!NOTE]
> Đặc tả chi tiết đầy đủ về giao diện, route, components và tương tác UX của phân hệ Hóa đơn được tài liệu hóa chuyên sâu tại skill:
> 👉 [`erp-invoice-web`](erp/erp-web/.agents/skills/modules/erp-invoice/SKILL.md)

### 8.1. Trang Hợp Nhất 6 Tabs (`/erp-invoices`)
Phân hệ Hóa đơn trên frontend đã được hợp nhất vào một route trung tâm duy nhất:
- **Container Page**: `src/pages/ErpInvoicesPage.tsx`
- **Legacy Routing**: Các route cũ (`/erp-invoices-in`, `/erp-invoices-out`, `/erp-invoices-draft`, `/invoice-dashboard`) đều tự động forward hoặc render `ErpInvoicesPage` với prop `initialTab` tương ứng.
- **Hệ thống 6 Tabs trong `ErpInvoicesTab`**:
  1. `tab=dashboard`: **Tổng quan** (mount trực tiếp component `<InvoiceDashboard />` - View 0, phân tích KPI, xu hướng dòng tiền, thuế VAT, công nợ).
  2. `tab=in` (mặc định): **Hóa đơn mua vào** (Header Table chiều `IN`, bộ lọc `tax_tab` `[ Tất cả | Mới | Thay thế | Điều chỉnh ]` + `view_mode` Combobox).
  3. `tab=in-lines`: **Chi tiết mua vào** (Lines Table chiều `IN`, bộ lọc `subcat` `[ Tất cả dòng | Hàng hóa | Chiết khấu ]`).
  4. `tab=out`: **Hóa đơn bán ra** (Header Table chiều `OUT`, bộ lọc `tax_tab` + `view_mode` Combobox).
  5. `tab=out-lines`: **Chi tiết bán ra** (Lines Table chiều `OUT`, bộ lọc `subcat`).
  6. `tab=draft`: **Hóa đơn nháp** (`ErpInvoicesDraftPage` - Quản lý hóa đơn SInvoice Viettel nháp).

### 8.2. Cấu trúc Source Code Atomic 3 Tầng (`erp-ui-structure`)
Toàn bộ source code frontend của module nằm tại `src/modules/erp-invoices-core/` và tuân thủ nghiêm ngặt chuẩn Atomic 3 tầng:

```text
src/modules/erp-invoices-core/components/
├── atoms/                                      # TẦNG 1: NGUYÊN TỬ CƠ BẢN
│   └── invoice-status-badge/                   # Reusable Badges (Trạng thái GDT, Hạch toán, KQ Kiểm tra)
├── molecules/                                  # TẦNG 2: PHÂN TỬ GIAO DIỆN
│   ├── coming-soon-tab-content/                # Placeholder tab đang hoàn thiện
│   ├── erp-invoice-pdf-preview/                # Khung xem trước file PDF inline
│   ├── invoice-attachments-cell/               # Cột icon XML + popover danh sách PDF
│   ├── invoice-items-popover/                  # Popover bảng 15 cột chi tiết mặt hàng
│   ├── invoice-no-cell/                        # Cột Số HĐ (120px) 2 tầng: Số HĐ (11px bold) + Ký hiệu (11px mono)
│   ├── invoice-partner-cell/                   # Cột Đối tác (250px) 2 tầng: Tên đối tác (11px bold) + MST (11px mono)
│   ├── invoice-view-mode-combobox/             # Dropdown chọn chế độ xem (Tổng quan, Kiểm toán, Custom)
│   ├── settlement-progress-card/               # KPI theo dõi tiến độ thanh toán & nợ còn lại
│   ├── settlement-voucher-list/                # Danh sách chứng từ thanh toán/thu tiền đã cấn trừ
│   ├── voucher-netoff-input/                   # Input nhập số tiền cấn trừ có format
│   └── ...                                     # XML upload, preview frames, date slots
└── organisms/                                  # TẦNG 3: KHỐI CHỨC NĂNG HOÀN CHỈNH (39 Organisms)
    ├── erp-invoices-tab/                       # Container chính (/erp-invoices)
    │   ├── ErpInvoicesTab.tsx                  # Main View nhúng SpreadsheetPageTemplate & InvoiceDashboard (View 0)
    │   ├── ErpInvoicesTab.hook.tsx             # Orchestrator Hook quản lý tabs, sync SSE, dynamic columns
    │   ├── ErpInvoicesTab.helper.ts            # Helper tính toán & định dạng
    │   ├── ErpInvoicesTabHeaderSection.tsx     # Header Toolbar, PillTabs thuế, Search, Action buttons
    │   ├── ErpInvoicesTabColumns.tsx           # Khai báo cấu hình cột
    │   ├── ErpInvoicesTabDrawers.tsx           # Gom cụm các Drawer xem & xử lý hóa đơn
    │   └── ErpInvoicesTabBulkModals.tsx        # Gom cụm các Modal/Drawer thao tác hàng loạt
    ├── erp-invoice-items-section/              # Lines Table (/erp-invoices?tab=in-lines / out-lines)
    ├── erp-invoice-detail-drawer/              # Drawer Chi Tiết Hóa Đơn Chuẩn Hóa 7 Tabs (StandardFormDrawer)
    ├── erp-invoice-partner-tab/                # Tab Giao dịch 2 cột trong Drawer Chi tiết
    ├── erp-invoice-settlement-tab/             # Tab Tài chính & Đối soát trong Drawer Chi tiết
    ├── voucher-netoff-selection-modal/         # Drawer Đối soát Dòng tiền (Sao kê & Sổ quỹ)
    └── ...                                     # 33 Organisms khác (Import XML, Bulk Net-off, Traceability Graph...)
```

### 8.3. Thứ tự & Bố cục Cột Chuẩn Hóa
Bảng hóa đơn được tối ưu hóa hiển thị với thứ tự trực quan:
`Ngày HĐ` $\to$ `Số / Ký hiệu HĐ` (120px) $\to$ `Bên bán / MST` (250px) $\to$ `Loại HĐ` $\to$ `Diễn giải` (250px, 2 dòng) $\to$ `Trước GTGT` $\to$ `Thuế GTGT` $\to$ `Thành tiền` $\to$ **`Chiết khấu`** $\to$ **`Thuế suất GTGT`** $\to$ **`Trạng thái (GDT)`** $\to$ **`KQ Kiểm tra`** $\to$ `Cấn trừ` $\to$ `Còn lại` $\to$ `Hạch toán` $\to$ `Chi nhánh` $\to$ `Chứng từ`.

### 8.4. Drawer Chi Tiết Hóa Đơn (`ErpInvoiceDetailDrawer`) & Thứ Tự 7 Top Tabs
Drawer chi tiết hóa đơn sử dụng `StandardFormDrawer` với 7 Tabs điều hướng trên cùng (`resolvedDrawerTabs`):
1. **`invoice_details`** (`t("tabDetails", "Chi tiết")` - icon `FileText`): Form hóa đơn & Template xem trước XML/PDF chi tiết.
2. **`partner`** (`t("tabTransactions", "Giao dịch")` - icon `Building2`, `hideRightPanel: true`): Hồ sơ đối tác & Bảng danh sách hóa đơn liên quan dạng 2 cột (`ErpInvoicePartnerTab`).
3. **`financials`** (`t("tabFinancials", "Tài chính")` - icon `Wallet`): Cấn trừ sao kê ngân hàng & Sổ quỹ tiền mặt (`ErpInvoiceSettlementTab`).
4. **`linked_docs`** (`t("tabLinkedDocs", "Chứng từ liên kết")` - icon `Link2`, `hideRightPanel: true`): Sơ đồ mạng lưới chứng từ liên kết đa chặng Canvas Graph (`DrawerDocumentTraceability`).
5. **`attachments`** (`t("tabAttachments", "Tài liệu đính kèm")` - icon `Paperclip`): Quản lý danh sách file PDF đính kèm & Tải lên tệp mới (`ErpInvoicePdfUpload`).
6. **`accounting`** (`t("tabAccounting", "Hạch toán kế toán")` - icon `BookOpen`): Bút toán sổ cái & Định khoản kế toán kép (`PostingSection`).
7. **`history`** (`t("tabHistory", "Lịch sử & Kiểm duyệt")` - icon `History`): Nhật ký kiểm toán & Timeline trạng thái (`DrawerAuditTimeline`).

### 8.5. Cơ chế Gợi Ý Đối Soát Sao Kê Thông Minh (Smart Net-Off Engine)
`InvoiceSmartNetOffService` (`POST /erp-invoices/smart-net-off-suggestions`) sử dụng thuật toán tính điểm đa tín hiệu (Multi-Signal Scoring):
1. **Lọc từ dừng tiếng Việt (Stop Words Filter)**: Loại bỏ các từ quá phổ biến (`công ty`, `tnhh`, `cổ phần`, `việt nam`, `chi nhánh`,...) trước khi sinh từ khóa tìm kiếm SQL để tránh chiếm trọn hạn mức `LIMIT` quota của database.
2. **Khớp đa chiều (Multi-Signal Matchers)**:
   - Số hóa đơn chuẩn hóa (bỏ leading zeros, vd: `0001234` -> `1234`).
   - Ký hiệu hóa đơn (`serialNo`), Mã số thuế bên bán/mua (`taxCode`).
   - Biển số xe (`licensePlate`), Số quyết toán vụ việc (`settlementOrder`).
   - So khớp số tiền: Đối soát đồng thời trên cả tổng tiền hóa đơn (`totalAmount`) và số tiền nợ còn lại sau cấn trừ (`remainingDebt`).
3. **Phân cấp Badge độ tin cậy**:
### 8.6. Chuẩn Hóa Footer Tổng Quan Số Liệu & Popover Lũy Kế (`SubtotalSummaryCell`)
Tab danh sách hóa đơn (`ErpInvoicesTab`) và hook `useInvoiceSummary` tích hợp component `SubtotalSummaryCell` cho toàn bộ các ô chân trang (Footer Summary Row):
- **Cột Diễn giải / Tiêu đề**: `variantType="label"`, hiển thị `Tổng cộng:`, nhấp/hover hiển thị popover 3 cấp: Số dòng phát sinh trang hiện tại, Số dòng lũy kế ($T_1 \to T_X$), và Tổng số dòng toàn bộ dữ liệu kèm thanh tiến độ phân trang.
- **Các Cột Số Tiền** (`preVatAmount`, `vatAmount`, `discountAmount`, `totalAmount`, `netOffAmount`, `remainingAmount`):
  - `variantType="amount"`, truyền `subtotalAmount` (tổng trang), `cumulativeAmount` (tổng lũy kế từ API `totals.cumulative*`), `grandTotalAmount` (tổng toàn bộ từ API `totals.grandTotal*`).
  - Popover hiển thị 3 tầng dữ liệu chuẩn: `Trang X:`, `↳ Lũy kế (T1 → TX):`, `Tổng toàn bộ (Y trang):`.
  - Thanh tiến độ tỷ trọng và nhãn tỷ trọng trực quan theo tỷ lệ tích lũy: **`Tỷ trọng lũy kế: X%`** (`(cumulativeAmount / grandTotalAmount) * 100%`).
### 8.7. Tự Động Phân Loại AI 9router & Hạch Toán Kép Theo Thông Tư 99/2025/TT-BTC
Phân hệ Hóa đơn tích hợp engine AI 9router và tự động hạch toán kép theo chế độ kế toán mới nhất:
1. **14 Nhóm Danh Mục Chi Phí Chuẩn TT 99**:
   - `VF_PARTS` $\to$ **TK `1561`** (Hàng hóa VinFast): Áp dụng khi MST người bán $\in$ `{'0108926276', '0202357718'}` (Khớp trực tiếp whitelist 100%, 0 token AI).
   - `COMMERCIAL_VEHICLES` $\to$ **TK `1562`** (Mua xe ô tô thương mại / Xe lướt).
   - `OEM_OTHER_PARTS` $\to$ **TK `1563`** (Phụ tùng OEM & Hãng khác: Michelin, Pirelli, Varta, GS, Duy Phát,...).
   - `WORKSHOP_CONSUMABLES` $\to$ **TK `152`** (Nguyên vật liệu tiêu hao: sơn lót, keo bóng 2K, dung môi, dầu nhớt).
   - `GARAGE_SUBCONTRACT` $\to$ **TK `632`** (Gia công ngoài & Thầu phụ: sửa vỏ pin EV, phục hồi mâm TNT/Krish, đồng sơn ngoài).
   - `GARAGE_TOOLS_EQUIPMENT` $\to$ **TK `153`** (Máy móc, thiết bị & CCDC xưởng: máy nén khí, súng siết, cẩu 2 tấn).
   - `OFFICE_IT_FACILITIES` $\to$ **TK `153`** (Thiết bị CNTT, camera, nội thất văn phòng).
   - `OPEX_LOGISTICS` $\to$ **TK `6427`** (Giao nhận & Vận chuyển: Grab Express, Cứu hộ 911, Viettel Post).
   - `OPEX_SECURITY_CLEANING` $\to$ **TK `6427`** (Bảo vệ Hoàng Thiên Hổ, vệ sinh Trí Đức, rác thải Lê Mai, thuê xưởng).
   - `OPEX_BANK_FEES` $\to$ **TK `635`** (Phí ngân hàng Techcombank, phí POS, lãi vay).
   - `OPEX_ADMIN` $\to$ **TK `6422`** (Hành chính, VPP, nước khoáng 19L).
   - `OPEX_LEGAL_CONSULTING` $\to$ **TK `6427`** (Tư vấn luật Wellspring, kế toán BCTC W&A).
   - `OPEX_IT_SOFTWARE` $\to$ **TK `6427`** (Bản quyền KGARA, email doanh nghiệp, internet cáp quang, 4G).
   - `OPEX_MARKETING` $\to$ **TK `6428`** (Tiếp thị, video khai trương Hydra, quà tặng tri ân).
2. Phân loại không sinh bút toán. Tài khoản của từng phân loại cấu hình ở quy tắc hạch toán V2 (`posting-rules-finance`); chứng từ không có quy tắc riêng dùng quy tắc `*`.
4. **Bộ nhớ theo người bán** (`InvoiceCategoryMemoryService`): MST đã có ≥ 3 hóa đơn đã phân loại và ≥ 90% cùng một danh mục thì dùng lại danh mục đó, không gọi AI (`fromMemory`). Tắt bằng `INVOICE_CATEGORY_MEMORY=off` hoặc cờ `--no-memory` của script. Lưu ý: dữ liệu học gồm cả phân loại cũ do AI, nên cần soát khi một người bán bị gán sai nhiều lần.
5. **Số chứng từ nguyên tử** (`AccountingCoreService.generateEntryNo`): bộ đếm theo `(prefix, period=YYYYMMDD, branch_id)` trong bảng `erp_document_sequences`, upsert một câu `ON CONFLICT (prefix, period, COALESCE(branch_id, '000…'::uuid))` nên **bắt buộc** có unique index theo biểu thức `uq_erp_document_sequences_prefix_period_branch`. Migration `CreateDocumentSequences20261010150000` tạo bảng + index và seed bộ đếm từ số chuẩn `PREFIX-YYYYMMDD-0001` đã cấp; idempotent: DB có sẵn bảng (greenway-staging/production) thì chỉ bảo đảm index, không seed lại; nếu có index trùng tên khác định nghĩa thì dừng và báo. Số chứng từ chỉ duy nhất theo từng chi nhánh (nhiều chi nhánh có thể cùng `HĐM-20260925-0001`). Nếu bảng thiếu, service rơi về `MAX+1` (không nguyên tử).
   - Script `src/erp-invoices-core/scripts/backfill-invoice-item-codes.ts` (mã hàng dòng hóa đơn) cũng dùng loader env + `classifyInvoiceLineItemsWithAi`; AI lỗi cả batch thì không ghi mã (chạy lại để xử lý tiếp).
### 8.8. Chuẩn Hóa Mã Hàng Dòng Hóa Đơn Đầu Vào Theo Hệ Thống Tiền Tố (Prefix Taxonomy)
Toàn bộ chi tiết từng dòng mặt hàng hóa đơn đầu vào (`erp_invoice_items` với `direction = 'IN'`) được phân giải và gán mã chuẩn hóa có tiền tố phân cấp rõ ràng:
1. **Phụ Tùng VinFast (`VF-<PART_NO>`)**: Trích xuất Part Number chính hãng kèm tiền tố `VF-` (VD: `VF-BEX20001151`, `VF-BAT21001011`, `VF-PWT73011010AC`, `VF-106206`).
2. **Phụ Tùng OEM & Hãng khác (`PT-<PART_NO>`)**: Trích xuất Part Number nhà sản xuất kèm tiền tố `PT-` (VD: `PT-0K95K15909`, `PT-214432B020`, `PT-225/60R17`, `PT-A2055018201`, `PT-97701-Q6400`, `PT-CHUNG`).
3. **Vật Tư Tiêu Hao Xưởng (`VT-*`)**:
   - `VT-SON`: Sơn lót, sơn màu, bóng 2K, chất đóng rắn, dung môi pha sơn.
   - `VT-GAS`: Gas lạnh điều hòa R134a, R1234yf.
   - `VT-DAU-NHOT`: Dầu động cơ, dầu hộp số, nhớt, mỡ bôi trơn.
   - `VT-KEO`: Keo dán kính, keo silicon A500, keo AB.
   - `VT-HOACHAT`: Nước làm mát động cơ, chất tẩy sơn, nước rửa kính.
   - `VT-TIEU-HAO`: Toàn bộ vật tư tiêu hao phụ xưởng (giấy nhám P180-P1200, giẻ lau, băng keo 3M, bạt nilong phủ xe, phễu lọc sơn, lon pha, găng tay nitrile, quần áo thợ, điện nước xưởng).
4. **Dịch Vụ & Thầu Phụ (`DV-*`)**:
   - `DV-CUUHO`: Toàn bộ dịch vụ cứu hộ, cẩu kéo chở xe tai nạn về garage (Vân Sơn, 911, địa phương).
   - `DV-GIACONG`: Gia công tiện mâm lazang (`DV-GIACONG-MAM`), phục hồi thước lái (`DV-GIACONG-THUOCLAI`), tiện đĩa thắng.
   - `DV-SUACHUA`: Thuê ngoài sửa củ đề, phục hồi vỏ pin, công thợ sửa chữa.
   - `DV-VANCHUYEN`: Cước giao nhận phụ tùng Grab Express, chuyển phát nhanh Viettel Post.
   - `DV-BAOVE`, `DV-VESINH`, `DV-TUVAN`, `DV-IT`, `DV-INAN`: Các dịch vụ vận hành tiện ích.
5. **Chiết Khấu & Giảm Trừ (`CK-*`)**:
   - `CK-GSM`, `CK-GRAB`, `CK-THUONGMAI` (`isDiscountDeduction: true`, tự động cấn trừ công nợ và giảm giá trị mua).
6. **Công Cụ Dụng Cụ (`CCDC-*`)**:
   - `CCDC-XUONG`: Súng siết bulong, cuộn rulo ống khí, cẩu móc máy, máy nén khí.
   - `CCDC-VP`: Thiết bị mạng TP-Link, camera quan sát, máy in.
7. **Hành Chính & VPP (`HC-*`)**:
   - `HC-NUOC`: Nước uống tiếp khách/thợ (Biwase, Viva, Lavie, Aquafina, Ion Life).
   - `HC-VPP`: Giấy in A4, bìa còng, giấy in bill.

### 8.9. Cơ Chế Quản Lý, Bóc Tách Metadata & Tải PDF Gốc Từ Nhà Cung Cấp (Original Provider PDF Pipeline)
Phân hệ hỗ trợ toàn diện việc trích xuất thông tin từ XML và tải tệp PDF gốc trực tiếp từ cổng nhà cung ứng:
1. **Bóc Tách Metadata Tra Cứu Từ XML GDT (`extractInvoiceMetadataFromXml`)**:
   - Khi XML được tải từ GDT hoặc người dùng import, hệ thống phân tích XML chuẩn TT78 để trích xuất `provider_code`, `lookup_code`, `lookup_url`, `msttcgp`, `seller_tax_code`.
   - **HILO / GSM (Taxi Xanh SM)**: Bóc tách mã tra cứu từ thẻ `<TTruong>Hilo-SearchKey</TTruong>` trong `<TTKhac>`, nhận diện cổng tra cứu `https://gsm-einvoice.hilo.com.vn/`.
   - **VinFast / Vingroup**: Trích xuất chuỗi mã Salt tra cứu từ metadata/chữ ký mở rộng.
   - **MISA meInvoice**: Trích xuất `transactionId`.
   - **EasyInvoice**: Trích xuất `fkey` và cổng tra cứu của bên bán.
   - **Viettel S-Invoice**: Trích xuất cổng tra cứu `https://sinvoice.viettel.vn/tracuuhoadon`.
2. **Cơ Chế Adapter Tải Trực Tiếp Từ Cổng Nhà Cung Cấp (`IProviderAdapter`)**:
   - Hệ thống không sử dụng cơ chế convert máy nội bộ mà kết nối trực tiếp tới API/cổng tra cứu chính thức của từng NCC (`HiloInvoiceAdapter`, `MisaInvoiceAdapter`, `VinfastInvoiceAdapter`, `ViettelInvoiceAdapter`, `EasyInvoiceAdapter`).
   - Chi tiết kỹ thuật & kịch bản vận hành CLI tham khảo skill: 👉 [download-provider-invoice-pdf](erp/erp-api/.agents/skills/download-provider-invoice-pdf/SKILL.md).
   - **Đã hỗ trợ tự động 100%**:
     - **HILO (GSM Xanh SM)**: Tra cứu và tải tự động qua API `GET /Inv/GetPdf?ID={hiloInvId}`.
     - **MISA meInvoice**: Khởi tạo session ASP.NET, gọi `POST /tra-cuu/GetInvoiceDataByTransactionID` lấy token `customData`, sau đó tải PDF gốc có chữ ký điện tử qua `GET /tra-cuu/DownloadHandler.ashx`.
     - **CyberBill (CyberLotus)**: Tự động điều hướng Cluster 1 / Cluster 2 (`bill1app.xcyber.vn` / `bill2app.xcyber.vn`), giải captcha AI Vision bằng `InvoiceCaptchaSolverService`, tra cứu và tải PDF gốc.
   - Tệp PDF gốc tải về được lưu trữ tại S3 RustFS `invoices/pdf/{id}.pdf` và ghi vào `pdf_file_key` (+ `pdf_source`). Worker không tạo bản ghi `erp_attachments`.
3. **Thực Tế Rào Cản Bảo Mật Từ Các Cổng NCC Khác & Giải Pháp 1-Chạm Trên UI**:
   - **Rào cản WAF/Bot Blocking & Cổng VinFast**: Cổng portal Vingroup (`e-invoice-tt78.vingroup.net`) không hỗ trợ tra cứu hóa đơn trực tiếp chỉ bằng chuỗi Salt trích xuất từ XML của Tổng cục Thuế. File `invoice.html` trong gói ZIP của VinFast là template đại trà của CyberLotus (nền trống đồng, không có logo VinFast cánh chim, không có mã chứng từ SAP), không thay thế được bản PDF gốc từ Vingroup. Người dùng sử dụng giải pháp mở cổng 1-chạm hoặc tải file thủ công.
   - **Giải Pháp 1-Chạm Trực Quan (`ProviderLookupInfoCard`)**:
     - Nằm tại sidebar Drawer chi tiết hóa đơn, hiển thị tên NCC, mã tra cứu.
     - Tích hợp nút **"Chép mã"** (1-click copy) và **"Mở Cổng Tra Cứu"**: Khi người dùng nhấn nút, trình duyệt mở thẳng portal chính thức của bên bán với thông tin điền sẵn, giúp kế toán tra cứu và tải PDF gốc trực tiếp trên trình duyệt cá nhân mà không bị WAF của NCC chặn.





## Tra cứu NCC & upload PDF thủ công (hóa đơn mua vào)

- `GET /erp-invoices/original-pdf/:id/lookup-info` (READ INVOICES) trả `providerCode, providerName, msttcgp, lookupCode, lookupUrl, pdfSource, pdfFileKey, pdfError, hasXml, hints[]`. Chỉ đọc, không ghi DB. Khi có `xmlFileKey`, facade đọc XML từ R2 để bổ sung mã còn thiếu và `hints`.
- `POST /erp-invoices/original-pdf/:id/manual-upload` (UPDATE INVOICES, multipart field `file`): chỉ nhận PDF (magic `%PDF`), tối đa 10MB; lưu `invoices/pdf/{id}.pdf`, đặt `pdf_file_key`, `pdf_source='manual_upload'`, `pdf_error=null`. Worker bỏ qua hóa đơn `manual_upload` để không ghi đè.
- Detector (`invoice-provider-detector.service.ts`):
  - BKAV (MSTTCGP `0101360697`): `lookupCode` = tag `MCCQT`, `lookupUrl` = `https://van.ehoadon.vn/TCHD`.
  - Thái Sơn (MSTTCGP `0101300842`): `lookupCode` = TTKhac "Mã TC", `lookupUrl` = TTKhac "ĐCTC".
  - `hints`: MCCQT, SearchKey, Mã TC, Mã số bí mật, Mã số, ĐCTC.
- Adapter `XML_LINK` (`adapters/xml-download-link.adapter.ts`): dự phòng khi NCC không có adapter; tải PDF từ TTKhac `DownloadPdf` (chỉ HTTPS, chặn host nội bộ, chấp nhận PDF thuần hoặc ZIP chứa `.pdf`). Helper đọc XML dùng chung: `invoice-xml-reader.helper.ts`.
- Đã xác nhận không tải tự động được: BKAV (cổng tra cứu có reCAPTCHA), Viettel (cổng yêu cầu phiên đăng nhập), Thái Sơn (captcha ảnh, chưa có adapter), NCC chưa có trong `KNOWN_MSTTCGP` (ví dụ `0101225306`, `0302712571`).

## Quy ước tên file PDF/XML khi xuất
- Helper `src/erp-invoices-core/utils/invoice-file-name.util.ts`: `buildInvoiceFileName(invoice, ext, index?)` → `{YYYYMMDD}_{KyHieu}_{SoHD}_{SoTienVND}[_{index}].{ext}` (vd `20250315_C25TAA_0001234_12500000.pdf`); thiếu dữ liệu: `KhongNgay` / `KhongKyHieu` / số tiền `0`; sanitize ký tự cấm + `..`. `uniqueName` chống trùng trong ZIP (`_2`, `_3`).
- Áp dụng: ZIP hàng loạt (`bulkDownloadFilesZip`), ZIP đã chọn (`bulkDownloadSelectedZip`) qua `buildDownloadTasks` (giữ thư mục `{MST} - {Tên đối tác}/`) và tải lẻ `getFileDownloadUrl` (không còn MST trong tên). Không đổi: PDF đính kèm (`getPdfDownloadUrl`, `downloadAllPdfsZip`) vẫn dùng tên gốc.

## Quy tắc gán mã hàng hóa/dịch vụ (`item_code`) theo chiều hóa đơn

Nguồn duy nhất: `extractStandardItemCode` trong `src/erp-invoices-core/helpers/vinfast-part-code.helper.ts`, nhận thêm ngữ cảnh `direction`, `unit`, người bán. Thứ tự chính:

1. Dòng đơn vị **công/giờ** mà mã là số thuần hoặc `VF-<số>` -> `DV-SUACHUA` (mã công VinFast, không phải phụ tùng).
2. Chiết khấu/giảm giá -> `CK-*`, trừ dòng điều chỉnh hoặc dòng có mã phụ tùng ở đầu diễn giải (hàng trả, đổi trả giữ mã phụ tùng).
3. Lệnh sửa chữa `SỬA XE ... QT ...` -> `DV-SUACHUA`; `Chi phí cứu hộ` -> `DV-CUUHO`.
4. Mã phụ tùng VinFast (`extractVinfastItemCode`): hóa đơn bán nhận mọi mẫu; hóa đơn mua chỉ khi người bán là ứng viên VinFast (tên có "VinFast" hoặc MST Greenway `0318334886`). Mã số thuần không áp dụng cho dòng công.
5. Bảo hành động cơ `VF-PVT20030000` chỉ là phương án cuối khi diễn giải không có mã thật.
6. Số thuần từ người bán khác -> `PT-<số>`.

Lưu ý: hàm không có ngữ cảnh (gọi từ XML parser, subscriber) vẫn giữ hành vi cũ (cho phép). Tiền tố mã không ảnh hưởng hạch toán tài khoản; ảnh hưởng báo cáo/lọc theo mã và sổ cái phụ tùng VinFast (chỉ mã `VF-`).

Script sửa mã đã gán sai: `src/erp-invoices-core/scripts/fix-vinfast-item-codes.ts` (dry-run mặc định, `--target=<tenant>-<stage>`, ghi cần `--apply --confirm=<tên DB> --expect=<số dòng dry-run>`).

## Đa chi nhánh (branch_ids)

- Cột `erp_invoices.branch_ids uuid[] NOT NULL DEFAULT '{}'` (GIN index). `branch_id` là chi nhánh chính = `branch_ids[1]`, luôn đồng bộ khi ghi. Mảng rỗng = chưa gán chi nhánh (ghi sổ được, bút toán `branch_id` NULL).
- Lọc: `column_filters.branchId` dùng overlap `branch_ids && ARRAY[...]::uuid[]`; `__BLANK__` = `cardinality(branch_ids) = 0`. Danh sách giá trị lọc liệt kê từ `UNNEST(branch_ids)`.
- Ghi sổ: `AccountingCoreService.createJournalEntriesForBranches` tạo N bút toán (một chi nhánh một bút toán, số chứng từ có hậu tố a/b/c). Tiền chia bình quân theo cặp chuyển bằng `splitBalancedLinesByBranch` (`src/common/utils/money-split.util.ts`), mỗi bút toán vẫn cân Nợ = Có.
- Đổi chi nhánh sau khi ghi sổ: `reallocateJournalEntriesBySource` (xóa mềm bút toán cũ, tạo lại theo chi nhánh mới). Dùng cho `PATCH bulk-set-branch` (body `{ids, branchIds}`, `branchIds: []` = bỏ gán) và `update`.
- Thống kê `byBranch` (`invoice-stats.service.ts`): hóa đơn nhiều chi nhánh được tách `total / N` theo SQL (`unnest`), hóa đơn rỗng vào nhóm NULL.
- Lọc công nợ, dashboard, xuất, dòng hàng và tìm kiếm theo `branch_ids` (`branchIdsSqlCondition` / `parseBranchFilter` ở `src/erp-invoices-core/helpers/invoice-branch-filter.helper.ts`; giá trị chi nhánh phải là UUID hoặc `null`). Phân rã theo chi nhánh chia đều giữa các chi nhánh của hóa đơn.
- Gán chi nhánh: luôn qua `InvoiceBranchService.assign` (ghi cả hai cột, kiểm tra `erp_branches.is_active`, tái phân bổ bút toán trong cùng transaction). Import/cổng thuế dùng `onlyIfUnassigned`.
- `erp_branches` không có `is_deleted`; dùng `is_active`.
- Chưa làm: 12 hóa đơn có `branch_id` khác phần tử đầu của `branch_ids` và ~278 hóa đơn đã ghi sổ có bút toán ở chi nhánh khác (xem audit); migration chuẩn hóa và CHECK constraint chờ quyết định.

## extraData (JSON tùy biến, 2026-11-08)

- **DB**: cột `extra_data jsonb NOT NULL DEFAULT '{}'` (CHECK: object) trên: `erp_invoices`, `erp_invoice_items`. Migration `20261108120000-add-extra-data-to-v2-tables.ts`. Dữ liệu cũ là `{}`.
- **DTO**: field `extraData?: Record<string, unknown>` (`@ExtraDataField()`, base-core). Không gửi thì không đổi.
- **Ghi**: tạo mặc định `{}`. Sửa header merge cấp 1 (`null` xóa key). Dòng chứng từ ghi theo payload, không merge.
- **Giới hạn**: 16 KB, sâu 5 cấp, key ≤ 64 ký tự, cấm `__proto__`/`constructor`/`prototype` (400 qua `RejectUnsafeExtraDataPipe` và service).
- **Response**: luôn có `extraData` (object).

## Hợp đồng phân trang chuẩn v2 (pagination)

- List trả `{ items, pagination, summaries? }`; `pagination` = `{ page, pageSize, total, totalPages, next, previous }` (`next`/`previous` là số trang hoặc `null`). Không còn key phẳng `total`/`page`/`totalPages` ở cấp gốc.
- Column-options trả `{ items: { label, value }[], pagination }`. Dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage` (`src/common/utils/table-query`).
- Builder: `buildPagination` / `toPagedList` / `toPaginatedResult` (`src/common/utils/paginated-result.ts`). DTO Swagger: `PaginationMetaDto`, `ColumnOptionsResponseDto`.
- Web phải đọc `res.pagination.*`. Xem web `src/v2/shared/utils/v2FetchOptionsAdapter.ts`.

## Sửa 2026-12-10: mã trạng thái khi nhập XML
- `invoice-import.service.ts` gán trạng thái qua `resolveImportedTaxInvoiceStatus` (`helpers/invoice-tax-status.helper.ts`): nhắc "thay thế" hoặc `REPLACE` → 2, "điều chỉnh" hoặc `ADJUST` → 3, còn lại 1. Trước đây hai mã này bị gán ngược. Dữ liệu đã nhập không bị sửa tự động.
- `syncRelatedInvoiceStatus`: HĐ hiện tại trạng thái 3 → HĐ gốc thành 5, còn lại (2) → HĐ gốc thành 4.

## Tài khoản gợi ý theo phân loại (v2, 2026-12-13)

- `GET /api/v2/invoices` và `GET /api/v2/invoices/:id` trả `suggestedAccounting` = `{ debit, credit, vat, isFallback } | null`.
- Khớp theo `code` của `category_id` (`categories_management`); không khớp thì dùng quy tắc `*` và `isFallback=true`. Cột `invoice_category` không dùng.
- Quản lý quy tắc: `GET|POST|PATCH :ruleId|DELETE :ruleId` tại `/api/v2/invoices/account-mappings` (đọc: `INVOICES` READ; ghi: `ACCOUNTING_CONFIGS`). Controller đăng ký trước controller có `:id`.
- Code: `services/invoice-suggestion.service.ts`, `services/invoice-rule-*.service.ts`. Chi tiết dữ liệu: skill `settings-accounts` mục 0.

## Tổng quan hóa đơn V2 (2026-12-26, KINDU-6439)

- `GET /api/v2/invoices/overview?date_from&date_to&compare_from&compare_to` (`InvoiceOverviewController`, đăng ký trước route `:id`; SQL ở `helpers/invoice-overview.sql.ts`): `totals`, `compare`, `months` (12 tháng), `customers`, `suppliers` (top 5 trước thuế + `others`). Lọc theo chi nhánh như danh sách.
- Smoke chỉ đọc: `test/smoke/finance-overview-v2.smoke.mjs`.
