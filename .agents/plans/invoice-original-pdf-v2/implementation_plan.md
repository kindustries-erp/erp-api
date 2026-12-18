# Sửa 6 finding review + chuyển cơ chế tải PDF gốc NCC sang V2 (đầu vào và đầu ra)

Track: T2 (nối tiếp `invoices-v2-actions` và `einvoice-sync-v2`, cả hai chưa commit). Repo: `erp/erp-api` rồi `erp/erp-web`, branch `erp-master`.
Structure: `/erp-api-structure` (Phần B, git mv + re-export như các đợt trước) + `/erp-ui-structure` + `/standardize-drawer`.
Plane: module mới `invoices-v2-hardening` (Cycle tuần hiện tại), tạo sau `OK`. Tiền lệ: KINDU-1123/1125 (cột và bộ lọc PDF gốc).
Bản chốt lưu tại: `erp-api/.agents/plans/invoice-original-pdf-v2/implementation_plan.md`.

## Context

- Review bổ sung của `/erp-local-changes-audit` tìm ra 6 nhóm lỗi trong luồng nhập XML, phân quyền và drawer. Anh yêu cầu sửa cả 6.
- Cơ chế "Đồng bộ & tải PDF gốc NCC" hiện còn nguyên V1 (`erp-invoices-core/services/original-pdf/*`, `adapters/*`):
  - Chỉ đọc và ghi `erp_invoices`. Bảng V2 đọc `finance_invoices.pdf_source`, nên PDF tải từ nay không hiện trên invoices-v2. Hiện hai bên còn khớp chỉ nhờ lần migrate.
  - `queryType` chỉ được lưu, không dùng để chọn hóa đơn.
  - Tiến độ chỉ có 2 con số (poll `sync-status`); không biết hóa đơn nào lỗi vì sao.
  - Không khóa: hai lượt cùng lúc xử lý trùng hóa đơn. Một `findOne` lỗi trong `Promise.all` làm hỏng cả lượt.
  - Hóa đơn `failed` bị thử lại mãi, không phân biệt lỗi vĩnh viễn.
  - 6 route `original-pdf/*` không có `@RequirePermissions`.
- Hóa đơn đầu ra trên `erp_demo`: 2.691 HĐ (ký hiệu C25TGA/C26TGA, phát hành qua Viettel, MST `0318334886-003`). 2.312 HĐ chưa có PDF. 29 HĐ lỗi, tất cả cùng lý do "Thiếu mã số bí mật tra cứu Viettel trong XML". `sinvoice_configs` đã có tài khoản Viettel S-Invoice production đang bật.
- Anh đã chốt:
  - Tự tải PDF gốc sau mỗi lượt đồng bộ Cổng Thuế, qua hook.
  - Drawer chi tiết hóa đơn V2 có thao tác cho từng hóa đơn: tải lại, tải lên tay, xem thông tin tra cứu.
  - Hóa đơn đầu ra: nghiên cứu xem lấy được thông tin và PDF gốc từ XML không. Vì vậy plan mở đầu bằng task spike (1.0.1); cách làm cho đầu ra chốt theo kết quả spike.

## Thiết kế

```mermaid
flowchart LR
  subgraph Trigger
    H[Hook 'original-pdf' sau đồng bộ GDT / nhập XML]
    D[Drawer V2: theo kỳ, IN/OUT]
    R[Drawer chi tiết: từng HĐ]
    V1[Route V1 original-pdf/*]
  end
  Trigger --> S[EinvoiceOriginalPdfService V2: khóa, chọn HĐ từ finance_invoices, runId]
  S --> C{Chiến lược theo chiều}
  C -->|IN| A[Adapter NCC: MISA, Viettel, VinFast, Easy, Cyberbill, Hilo, link XML]
  C -->|OUT| O[Kết quả spike: S-Invoice API công ty / mã trong XML / adapter]
  S --> F[(finance_invoices pdf_*)] --> M[mirror cùng transaction] --> V1T[(erp_invoices)]
  S -.SSE stage 'pdf'.-> T[Terminal web]
```

**Chuyển PDF gốc sang V2 (API):**
- `git mv` sang `src/v2/core/einvoice-gdt-core/original-pdf/` các phần HTTP thuần: `adapters/*`, `provider-adapter.registry`, `invoice-provider-detector.service`, `invoice-captcha-solver.service`, `invoice-xml-reader.helper`. File cũ giữ re-export. Module V1 vẫn provide qua re-export, không đổi DI.
- Service mới `EinvoiceOriginalPdfService` trong module `einvoice-sync-finance`:
  - `downloadOne(id, opts)`: đọc `finance_invoices`, dò NCC từ XML, gọi chiến lược theo chiều, upload R2 (`invoices/pdf/<id>.pdf`).
  - Một transaction ghi `pdf_file_key/pdf_source/pdf_error/provider_code/lookup_*` rồi mirror về V1. Thêm 5 cột này vào nhóm ghi đè của mirror, vì V2 làm chủ từ nay.
  - Không ghi đè `manual_upload`.
  - `runBatch({ direction, dateFrom, dateTo, includeFailed, ids?, runId, limit? })`:
    - Khóa advisory `einvoice-original-pdf:<dir>` (dùng lại `EinvoiceSyncLock`; đang bận thì trả 409).
    - Chọn hóa đơn từ `finance_invoices`. Mặc định bỏ qua HĐ `failed` có lỗi vĩnh viễn (`fatal`/không có adapter) trừ khi `includeFailed`.
    - Chạy song song 3, try/catch từng HĐ.
    - Mỗi HĐ phát dòng SSE `stage: 'pdf'` (thành công, nguồn, lỗi kèm lý do), có tổng kết và `done`.
- Route V1 `original-pdf/*` ủy quyền sang service V2, giữ nguyên response.
  - `sync-advanced` vẫn tạo dòng `erp_einvoice_sync` để trang V1 poll được, và nhận thêm `runId`.
  - Thêm `includeFailed`. Bỏ `queryType` khỏi web vì server không dùng; finding 6c thực ra là tham số vô tác dụng.
- Hook `original-pdf` đăng ký trong `InvoiceSyncHookRegistry`:
  - Chạy sau hook hiện có, cho các trigger `range`, `detail`, `xml`.
  - Chỉ chạy cho HĐ của lượt chưa có PDF, tối đa `ORIGINAL_PDF_HOOK_LIMIT` (mặc định 50).
  - Dùng chung `runId` của lượt, nên terminal đồng bộ hiện luôn bước PDF. Bỏ qua khi khóa đang bận.
- Đầu ra: chiến lược riêng theo kết quả spike. Thứ tự dự kiến:
  1. Mã tra cứu hoặc link có trong XML.
  2. S-Invoice API công ty (`getInvoiceRepresentationFile`, chỉ khi MST người bán khớp `sinvoice_configs.supplier_tax_code`, NCC Viettel).
  3. Adapter tra cứu như đầu vào.

**Web (module `invoices-finance`, không import V1):**
- Drawer "Đồng bộ & tải PDF gốc NCC":
  - Chọn chiều IN/OUT, kỳ, ô "Thử lại cả HĐ đã lỗi".
  - Bỏ poll số đếm, dùng terminal SSE theo `runId` (dùng lại `useInvoiceSyncStream` + `V2SyncProgress terminal`).
  - Thêm nhãn stage `pdf`.
- Drawer chi tiết hóa đơn (`core/invoices` `InvoiceAttachmentsTab`): mục "PDF gốc".
  - Hiện trạng thái, nguồn, lỗi và thông tin tra cứu (NCC, mã, link mở cổng) qua `V2DrawerRowList`.
  - Nút "Tải PDF gốc" và "Tải lên PDF" (chỉ khi có quyền sửa). Gọi route theo id.
  - Phần UI nằm trong core, nhận dữ liệu và hành động qua props; module cấp API.

**Sửa 6 finding:**
1. **Khóa trùng XML** (`einvoice-xml-invoice-store.service.ts`):
   - Thay `findForXml` bằng khóa định danh như luồng Cổng: số HĐ chuẩn hóa, ký hiệu, năm, chiều, đối tác (người bán với IN, người mua với OUT; null so `IS NULL`).
   - Mở rộng `buildInvoiceIdentityWhere` (core) để nhận `invoiceNoNormalized`.
   - Luồng V1 `bulk-import-xml` dùng chung nên hưởng luôn.
2. **Chống trùng khi chạy song song**:
   - `pg_advisory_xact_lock(hashtext(<khóa định danh>))` trong transaction của `upsertFromXml` và `upsertListItem`, rồi mới tìm và chèn.
   - Không thêm unique index: dữ liệu cũ có thể đã trùng và migration lúc này rủi ro hơn.
3. **PDF lẻ lỗi** (`xml-import-orphans.ts`, `einvoice-xml-import.service.ts`):
   - try/catch từng PDF, lỗi thì đưa vào `pdfOrphans` kèm lý do.
   - Hook và `run.finish` chạy trong `finally`.
4. **Bảo mật**:
   - `@RequirePermissions({ INVOICES, UPDATE })` cho `bulk-import-xml/buyer|seller` và các route ghi `original-pdf/*`; `lookup-info` và `sync-status` dùng `READ`.
   - Giới hạn giải nén ZIP trong `xml-import-files.helper.ts`: đọc `entry.header.size` trước `getData()`, tổng tối đa 50MB, tối đa 500 entry, lồng tối đa 2 cấp. Vượt giới hạn trả 400.
5. **Drawer kẹt busy** (web):
   - Thêm `stream.complete(runId)`.
   - Gọi khi nhập XML trả HTTP thành công, và khi `bulkDownloadXml` trả `count === 0`, nếu lượt còn `running`.
6. **Mức thấp**:
   - (a) PDF ghép cặp bị bỏ vì HĐ đã có PDF: thêm `pdfSkipped` vào kết quả. Đây là trường mới, tùy chọn, V1 bỏ qua được. Web hiện thêm dòng.
   - (b) Transaction lỗi thì xóa file vừa upload R2 (`r2.delete` trong catch, lỗi xóa chỉ log).
   - (c) `queryType`: bỏ khỏi payload web như trên.
   - (d) Poll trạng thái PDF lỗi: không còn poll, chuyển qua SSE. Lỗi request hiện thành dòng lỗi trên terminal.

## Spec

- AC-1: Nhập XML số trùng nhưng khác ký hiệu hoặc khác năm thì tạo HĐ mới. Đúng HĐ đã có thì vẫn "Đã có".
- AC-2: Hai lượt nhập cùng file chạy song song không sinh trùng ở `finance_invoices` và `erp_invoices`.
- AC-3: Một PDF lẻ lỗi không làm hỏng lượt. Kết quả có lý do, hook và dòng kết thúc vẫn chạy.
- AC-4: User không có `invoices:update` nhận 403 ở `bulk-import-xml` và các route ghi `original-pdf`. ZIP vượt giới hạn nhận 400, API không tăng RAM bất thường.
- AC-5: Drawer không kẹt busy khi lỡ sự kiện `done`.
- AC-6: Kết quả nhập có `pdfSkipped`. R2 không còn file mồ côi khi transaction lỗi.
- AC-7: PDF gốc tải xong được ghi vào `finance_invoices` và `erp_invoices` cùng id. `verify-invoice-mirror` 0 lệch, bảng V2 hiện đúng cột PDF gốc.
- AC-8: Tải PDF gốc chạy được cho cả IN và OUT; terminal hiện từng HĐ với nguồn hoặc lý do lỗi. Không chạy song song hai lượt cùng chiều.
- AC-9: Sau lượt đồng bộ Cổng hoặc nhập XML, hook tự tải PDF cho HĐ mới (tối đa 50), hiện trên cùng terminal.
- AC-10: Drawer chi tiết V2 có mục PDF gốc: tải lại, tải lên tay (≤ 10MB, đúng PDF), thông tin tra cứu.
- AC-11: Spike đầu ra có kết luận bằng bằng chứng. Nếu khả thi thì đầu ra tải được PDF trên `erp_demo` cho ít nhất một HĐ từng lỗi.

| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 2.1.1 | jest store + smoke 5.1.1 |
| AC-2 | 2.1.2 | jest + smoke song song 5.1.1 |
| AC-3 | 2.1.3 | jest xml-import |
| AC-4 | 2.2.1, 2.2.2 | jest controller/helper + smoke 403/400 |
| AC-5 | 4.1.1 | vitest stream + drawer |
| AC-6 | 2.1.4, 4.1.2 | jest + vitest rows |
| AC-7 | 3.1.2, 3.1.3 | jest + verify-invoice-mirror |
| AC-8 | 3.1.2, 3.2.1, 4.2.1 | jest + E2E 5.1.2 |
| AC-9 | 3.2.2 | jest hook + E2E |
| AC-10 | 4.3.1, 4.3.2 | vitest + E2E |
| AC-11 | 1.0.1, 3.1.4 | báo cáo spike + smoke 5.1.1 |

## Rủi ro

- **Spike đầu ra gọi Viettel production bằng tài khoản thật.** Chỉ dùng API đọc file (`getInvoiceRepresentationFile`), một hai hóa đơn, không phát hành hay hủy gì. File XML đầu ra không có trên bucket demo/staging (key trỏ bucket production), nên spike lấy XML qua Cổng Thuế bằng phiên demo, không đọc bucket production. Nếu cần đọc bucket production em sẽ hỏi riêng.
- **Mirror ghi đè 5 cột PDF ở V1**: V1 không còn tự ghi PDF vì route V1 đã ủy quyền, nên không có xung đột hai chiều. Bản V1 `manual_upload` cũ đã có ở V2 nhờ migrate.
- **Khóa định danh chặt hơn**: hai bản XML của cùng HĐ mà lệch ký hiệu (hiếm) giờ thành hai HĐ. Có thêm bước kiểm trùng sau smoke.
- **Hook PDF chạy nền** có thể chậm cron (adapter có captcha). Đặt giới hạn 50 HĐ mỗi lượt, chạy sau cùng, và nhả khóa đồng bộ trước khi chạy.
- **Không có migration DB**: dùng cột `pdf_*`, `provider_code`, `lookup_*` sẵn có ở `finance_invoices`.
- **Rollback**: revert commit. Dữ liệu chỉ upsert, file R2 theo key cố định `invoices/pdf/<id>.pdf`.

## Task Breakdown

**Phase 1: DB và spike (không đổi schema)**
- [x] 1.0.1 Spike đầu ra (chỉ đọc, script ở scratchpad):
  - Lấy 2–3 XML đầu ra (C26TGA, trong đó có HĐ từng lỗi) qua Cổng Thuế bằng phiên demo, liệt kê trường tra cứu (`TTKhac`, mã bí mật, link, `MCCQT`).
  - Gọi S-Invoice `getInvoiceRepresentationFile` cho đúng các HĐ đó để xác định định dạng `invoiceNo`/`pattern`.
  - Ghi kết luận và chiến lược đầu ra vào plan.
  - Verify: báo cáo kèm bằng chứng (trường XML, mã phản hồi API, kích thước PDF).
- [x] 1.0.2 Xác nhận schema `finance_invoices` có đủ cột `pdf_*`, `provider_code`, `lookup_*`, quyền `ErpResource.INVOICES`/`ErpAction.UPDATE`. Verify: query `information_schema` (in `current_database()`).

**Phase 2: API, sửa finding**
- [x] 2.1.1 Khóa định danh XML (finding 1):
  - Mở rộng `buildInvoiceIdentityWhere` (`v2/core/einvoice-gdt-core/helpers/invoice-identity.helper.ts`) nhận `invoiceNoNormalized`.
  - `findForXml` dùng hàm đó, đối tác theo chiều.
  - Verify: `bunx jest einvoice-xml-invoice-store invoice-identity`.
- [x] 2.1.2 Advisory xact lock theo khóa định danh trong `upsertFromXml` và `upsertListItem` (finding 2). Verify: `bunx jest einvoice-invoice-store einvoice-xml-invoice-store`.
- [x] 2.1.3 try/catch từng PDF lẻ, hook và `finish` trong `finally` (finding 3). Verify: `bunx jest einvoice-xml-import xml-import-orphans`.
- [x] 2.1.4 `pdfSkipped` + xóa file R2 khi transaction lỗi (finding 6a, 6b). Verify: `bunx jest einvoice-xml-import`.
- [x] 2.2.1 Giới hạn giải nén ZIP (50MB tổng, 500 entry, 2 cấp) (finding 4). Verify: `bunx jest xml-import-files.helper`.
- [x] 2.2.2 `@RequirePermissions` cho `bulk-import-xml/*` và `original-pdf/*` (finding 4). Verify: `bunx jest erp-invoices-core.controller invoice-original-pdf.controller`.

**Phase 3: API, PDF gốc trên V2**
- [x] 3.1.1 `git mv` adapters, registry, detector, captcha solver, xml reader sang `v2/core/einvoice-gdt-core/original-pdf/`; để re-export ở V1. Verify: `bun run type:check` + `bunx jest adapters invoice-provider-detector invoice-captcha-solver`.
- [x] 3.1.2 `EinvoiceOriginalPdfService` (`downloadOne`, `runBatch`: khóa, chọn từ `finance_invoices`, `includeFailed`, song song 3, try/catch, SSE `stage: 'pdf'`) + thêm stage `pdf`. Verify: `bunx jest einvoice-original-pdf`.
- [x] 3.1.3 Mirror: thêm 5 cột PDF/tra cứu vào nhóm ghi đè, cập nhật `verify-invoice-mirror`. Verify: `bunx jest legacy-invoice-mirror verify-invoice-mirror`.
- [x] 3.1.4 Chiến lược đầu ra theo kết quả 1.0.1 (dự kiến: mã trong XML → S-Invoice API công ty → adapter). Verify: `bunx jest original-pdf-out-strategy`.
- [x] 3.2.1 Route V1 `original-pdf/*` ủy quyền sang V2 (giữ response; `sync-advanced` nhận `runId`, `includeFailed`, vẫn ghi `erp_einvoice_sync`). Verify: `bunx jest invoice-original-pdf.facade invoice-original-pdf.controller`.
- [x] 3.2.2 Hook `original-pdf` (trigger range, detail, xml; giới hạn `ORIGINAL_PDF_HOOK_LIMIT`; bỏ qua khi khóa bận; dùng `runId` của lượt). Verify: `bunx jest invoice-sync-hook original-pdf.hook`.

**Phase 4: Web**
- [x] 4.1.1 `useInvoiceSyncStream.complete()` + gọi khi nhập XML xong và khi `bulkDownloadXml` count 0 (finding 5). Verify: `bunx vitest run useInvoiceSyncStream InvoiceSyncDrawerV2`.
- [x] 4.1.2 Dòng `pdfSkipped` ở kết quả nhập XML + nhãn stage `pdf` (vi/en). Verify: `bunx vitest run invoiceSyncResult`.
- [x] 4.2.1 Drawer PDF gốc: chiều, kỳ, "Thử lại cả HĐ đã lỗi", terminal SSE theo `runId`; bỏ `queryType` và poll (finding 6c, 6d). Verify: `bunx vitest run original-pdf`.
- [x] 4.3.1 Core `InvoiceOriginalPdfSection` (V2DrawerRowList + nút, props) trong tab Tài liệu, kèm story và test. Verify: `bunx vitest run InvoiceOriginalPdfSection`.
- [x] 4.3.2 Module nối API theo id (download, manual-upload qua `V2FileUpload` ≤10MB, lookup-info) bằng React Query, invalidate list và detail. Verify: `bunx vitest run invoices-finance`.

**Phase 5: QC và knowledge**
- [x] 5.1.1 Smoke API trên `erp_demo` (API riêng, cron tắt). Gồm:
  - XML khác ký hiệu → tạo mới;
  - nhập song song → không trùng;
  - ZIP lớn → 400;
  - user thiếu quyền → 403;
  - PDF gốc IN và OUT, mỗi chiều vài HĐ.
  - Sau đó chạy `verify-invoice-mirror .env.demo`.
  - Verify: smoke PASS, 0 lệch.
- [x] 5.1.2 E2E mở rộng `e2e/invoices-v2-header-actions.e2e.mjs`: drawer PDF gốc chạy terminal, drawer chi tiết có mục PDF gốc. Verify: E2E PASS.
- [x] 5.1.3 Kiểm cuối: erp-api `type:check`, `bunx jest src/v2 src/erp-invoices-core`, scanner `--strict`; erp-web `tsc`, `bun run test`, `/erp-local-changes-audit`. Verify: tất cả PASS.
- [x] 5.2.1 Knowledge-sync: skill API `einvoice-sync-finance` (PDF gốc, hook, khóa định danh), skill web `erp-invoice`, `erp-e2e-*`, `/sync-agents`, AFFiNE `[ERP] erp-ops-runbook`. Verify: `sync-agents --check` OK.

## Verification end-to-end

1. erp-api: jest các spec trên. API demo riêng, cron tắt, không dùng chung `dist/` với API 10002 của anh; in `current_database()` = `erp_demo` trước smoke.
2. Smoke 5.1.1 + `verify-invoice-mirror .env.demo` 0 lệch. Kiểm lại hóa đơn trùng bằng SQL chỉ đọc.
3. Web `vite` dev trỏ API demo, tài khoản `ai-test-admin`. Trên `/invoices-v2`:
   - "Đồng bộ & tải PDF gốc NCC" cho Mua vào rồi Bán ra, xem terminal từng HĐ;
   - đồng bộ 1 ngày, thấy bước `[PDF]` sau hook;
   - mở một HĐ: tải lại PDF gốc, tải lên tay, xem tra cứu;
   - cột PDF gốc trên bảng cập nhật.
4. Commit/push chỉ khi anh yêu cầu. Thứ tự: einvoice-sync-v2 (erp-api), invoices-v2-actions, rồi đợt này.

## Plane

- Module `invoices-v2-hardening` (`b4196d78-8cf5-4dd8-963b-b03ad19f2291`), Cycle `Cycle 2026-12-15 (15/12–19/12)`.
- Story: S1 KINDU-5121, S2 KINDU-5122, S3 KINDU-5123, S4 KINDU-5124, S5 KINDU-5125.
- Task: 1.0.1 KINDU-5126, 1.0.2 KINDU-5127, 2.1.1–2.2.2 KINDU-5128..5133, 3.1.1–3.2.2 KINDU-5134..5139, 4.1.1–4.3.2 KINDU-5140..5144, 5.1.1–5.2.1 KINDU-5145..5148.

## Kết quả spike 1.0.1 (2026-12-18, erp_demo, chỉ đọc)

- XML đầu ra lấy qua Cổng (`export-xml`, phiên demo): ZIP gồm `invoice.xml`, `invoice.html`, `details.js`, ảnh nền. XML (C26TGA 1853/1854/1855) có `KHMSHDon=1`, `KHHDon`, `SHDon`, `NLap`, `MST`; **không có** mã tra cứu Viettel, `TTKhac` rỗng. Nên adapter tra cứu công khai Viettel không dùng được cho đầu ra (đúng lý do 29 HĐ lỗi).
- S-Invoice API của công ty (`sinvoice_configs` active, MST `0318334886-003`):
  - Đường dẫn đúng: `<api_url>/InvoiceAPI/InvoiceUtilsWS/getInvoiceRepresentationFile` (code cũ `getInvoiceFile` thiếu `InvoiceAPI` nên 404).
  - Auth Basic `username:password` chạy được (Bearer từ `/auth/login` cũng được).
  - Body: `{ supplierTaxCode, invoiceNo: <KHHDon><SHDon>, templateCode: "<KHMSHDon>/001", fileType: "PDF" }`. Không gửi `transactionUuid` rỗng (400 `TRANSACTION_UUID_LENGTH_INVALID`); thiếu `templateCode` thì 400 `TEMPLATE_CODE_REQUIRED`.
  - Kết quả: HTTP 200, `fileToBytes` base64 → PDF gốc (Apache FOP). C26TGA1853 (từng lỗi) 263.078 byte; C25TGA399 267.495 byte.
- **Chiến lược đầu ra (3.1.4)**: HĐ OUT có `seller_tax_code` khớp `sinvoice_configs.supplier_tax_code` → gọi S-Invoice API (templateCode lấy từ `KHMSHDon` trong XML nếu có, mặc định `1`, đuôi `/001`; ghi đè bằng env `SINVOICE_TEMPLATE_CODE`). Không khớp hoặc chưa cấu hình → đi luồng adapter như đầu vào (dò NCC từ XML). `invoice.html` trong ZIP Cổng chưa dùng (cần trình duyệt headless để render), để ngoài phạm vi.

## Ghi chú thực thi Phase 3 (2026-12-18)

- Service V2: `EinvoiceOriginalPdfService` (một HĐ, tải tay, tra cứu) + `EinvoiceOriginalPdfBatchService` (khóa `einvoice-original-pdf:<dir>`, song song 3, SSE `stage: 'pdf'`), chiến lược trong `original-pdf/original-pdf-fetcher.ts`.
- Đầu ra: HĐ bán ra có MST người bán khớp `sinvoice_configs` đang bật thì gọi `SinvoiceOriginalPdfClient` (`getInvoiceRepresentationFile`, `templateCode` = `KHMSHDon/001`, env `SINVOICE_TEMPLATE_CODE`). S-Invoice báo lỗi thì ghi lỗi đó, không thử adapter.
- Hook `original-pdf` (order 100) ở `original-pdf/original-pdf-hook.registrar.ts`. Trigger `detail` chạy nền để không giữ request "Đồng bộ" một HĐ.
- V1: facade ủy quyền V2; worker `invoice-pdf-download-worker.service` đã xóa. `sync-advanced` nhận `includeFailed` (mặc định true), `runId`, trả thêm `runId`. `queryType` giữ trong DTO nhưng đánh dấu deprecated.
- Khác V1: `lookup-info` không còn đọc `erp_invoices.msttcgp` (V2 không có cột này); MCCQT lấy từ XML.

## Ghi chú thực thi Phase 4 (2026-12-18)

- `useInvoiceSyncStream.complete(runId)` đóng lượt còn `running`. Gọi ở ba chỗ: khi nhập XML xong, khi `bulkDownloadXml` trả count 0, và khi drawer PDF gốc trả `totalFound` 0.
- Drawer PDF gốc dùng terminal SSE theo `runId`, có tùy chọn "Thử lại cả hóa đơn đã tải lỗi". Đã bỏ `queryType`, query poll `sync-status` và `getOriginalPdfSyncStatus`.
- Core `InvoiceOriginalPdfSection` nằm ở `core/invoices/components/organisms/invoice-original-pdf/`. Drawer chi tiết nhận slot `originalPdfSection`. Module cấp `InvoiceOriginalPdfPanel` cùng `useInvoiceOriginalPdf`; tra cứu chỉ được gọi khi tab Tài liệu đang mở.
- Hành động "Thông tin tra cứu" trên dòng giờ áp dụng cho cả IN và OUT, và mở tab Tài liệu.
- Cảnh báo kích thước (chưa chặn): `InvoiceShapeDetailDrawer.tsx` 188 dòng, `invoiceRowActions.tsx` 184 dòng.

## Ghi chú thực thi Phase 5 (2026-12-18)

- 5.1.1: smoke `einvoice-original-pdf.smoke.mjs` PASS trên `erp_demo` (API build riêng port 10992, cron tắt), `verify-invoice-mirror .env.demo` 0 lệch. Không thử được 403 vì `ai-test-tao` cũng có quyền hóa đơn; RBAC được kiểm bằng jest metadata. Backup: `/home/lio/backups/erp_demo/pre-smoke-original-pdf-20261218-091357.dump`.
- 5.1.2: E2E `invoices-v2-header-actions` 16/16 PASS.
- 5.1.3:
  - erp-api: `type:check` 0. `bunx jest src/v2 src/erp-invoices-core`: 802 suite, 4926 test pass, 22 skip. Scanner `--strict` thoát 0. Đã sửa comment nhắc tên bảng V1 trong `einvoice-original-pdf.service.ts` để qua `v2-legacy-tables-boundary.spec.ts`.
  - erp-web: `type:check` 0. `bun run test`: 1313 file, 6016 test pass.
  - Audit: thêm 3 test còn thiếu từ đợt `invoices-v2-actions` (`V2SyncProgressToolbar`, `InvoiceXmlImportPanel`, `useInvoicePortalQueries`).
  - Nợ có sẵn, không phát sinh từ đợt này: `erp-invoices-core.controller.ts` đã 818 dòng ở HEAD, nay 841; `vietnam-invoice-xml.parser.ts` 866 dòng, chuyển nguyên sang core.
- 5.2.1: đã cập nhật skill `einvoice-sync-finance`, `erp-e2e-api-smoke`, web `erp-invoice`, `erp-e2e-playwright`; chạy `/sync-agents`; ghi AFFiNE `[ERP] erp-ops-runbook`.

## ⏸️ Session Checkpoint
- Phase 1–5 xong. Đã commit 2026-12-18: erp-api b72db635 (einvoice-sync-v2), f6cbb679 (invoices-v2-actions API), a9678f11 (đợt này); erp-web debe068f (invoices-v2-actions), ead31e56 (đợt này). Push lên github-industries erp-master sau rebase.
