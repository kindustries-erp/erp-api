---
name: einvoice-sync-finance
description: Module v2 đồng bộ hóa đơn từ Cổng HĐĐT (hoadondientu.gdt.gov.vn) vào finance_invoices, mirror cùng id về erp_invoices trong cùng transaction, cron einvoice-gdt-sync, nhập XML/ZIP/PDF, controller V2 api/v2/einvoice-sync-finance (portal, xml-import, original-pdf, runs + SSE), lưu lượt và log vào einvoice_sync_runs_finance / einvoice_sync_run_lines_finance để web theo dõi lượt đang chạy, hook sau đồng bộ và tải PDF gốc NCC cho cả HĐ đầu vào và đầu ra (S-Invoice cho HĐ công ty tự phát hành). Lõi HTTP và helper GDT ở src/v2/core/engines/einvoice-gdt.
---

# Module Backend: Đồng bộ Cổng HĐĐT trên V2 (`einvoice-sync-finance`)

Plan: `.agents/plans/invoice-gdt-sync-v2/implementation_plan.md`, PDF gốc + hardening: `.agents/plans/invoice-original-pdf-v2/implementation_plan.md` (Plane module `invoices-v2-hardening`). Plan gốc (Plane module `einvoice-sync-v2`, KINDU-5037..5057). Nhập XML + terminal tiến độ: plan `erp-web/.agents/plans/invoices-v2-header-actions/implementation_plan.md` (Plane module `invoices-v2-actions`). Theo dõi lượt đang chạy + route V2: `.agents/plans/einvoice-sync-runs-v2/implementation_plan.md` (Plane module `einvoice-sync-runs`). Chẩn đoán lỗi PDF gốc, tải bù, sửa HILO: `.agents/plans/invoice-original-pdf-in-v2/implementation_plan.md` (Plane module `invoices-original-pdf-in`).

## 1. Vai trò
- V2 là nơi duy nhất kéo hóa đơn từ GDT. Ghi `finance_invoices`/`finance_invoice_items` trước, rồi `LegacyInvoiceMirror` chép về `erp_invoices`/`erp_invoice_items` (cùng id) trong cùng transaction, để VinFast ledger, garage và màn hình V1 vẫn đọc được.
- V1 không còn luồng ghi GDT: `ErpInvoicesCronService` chỉ giữ `resumeAfterPasswordUpdate`/`isAuthPaused`; `InvoicePortalService` (V1) ủy quyền sang module này, route/DTO/response V1 giữ nguyên cho trang V1.
- Web V2 (`invoices-finance`) chỉ gọi route V2 `api/v2/einvoice-sync-finance/*` (mục 2b). Route V1 `/api/v1/erp-invoices/portal/*`, `:id/sync-detail`, `bulk-import-xml/*`, `original-pdf/*` vẫn chạy cho trang V1. Xuất ZIP (`bulk-download-*`) còn ở V1, chờ task riêng.

## 2. Thành phần
| Thành phần | Việc |
| :--- | :--- |
| `src/v2/core/engines/einvoice-gdt/` | Helper GDT (move từ V1, V1 còn file re-export) và `GdtPortalClient` (danh sách theo cửa sổ ngày, chia đôi khi 400 hoặc chạm 50 trang, relogin một lần khi token hết hạn, chi tiết, HĐ gốc, XML, hồ sơ người nộp thuế). Không có bảng. |
| `services/gdt-session.service.ts` | Token/cookie/tài khoản trong `company_profile` (mật khẩu mã hóa; không giải mã được, ví dụ DB chép từ máy chủ có khóa khác, thì coi như chưa lưu: `hasPassword=false`, không tự đăng nhập, người dùng nhập lại ở form), captcha, đăng nhập (để trống mật khẩu thì dùng bản đã lưu nếu đúng tài khoản, không có thì 400 và không gọi Cổng), tự đăng nhập lại (một lần dùng chung, lỗi xác thực thì `GdtCronStateHelper.pauseDueToAuthError`), kiểm MST (`GDT_TAXPAYER_MISMATCH`), `ensureSession`. |
| `services/einvoice-invoice-store.service.ts` | `upsertListItem`, `applyDetail` (chỉ field Cổng quản, dòng khớp giữ id), `linkOriginal` (2 → gốc 4, 3 → gốc 5, khóa `pessimistic_write`), `setXmlKey`. Mỗi hàm một transaction và gọi mirror. |
| `services/einvoice-branch-resolver.service.ts` | Chi nhánh: OUT theo lệnh quyết toán + MST mua; IN theo MST, không ra thì lấy HĐ IN gần nhất cùng người bán trên `finance_invoices`. |
| `services/einvoice-detail-sync.service.ts` | Một hóa đơn: JSON chi tiết → XML lên R2 (`buildInvoiceR2Key`, `LegacyFileRegistrarService`) → HĐ gốc nếu 2/3. |
| `services/einvoice-gdt-sync.service.ts` | `syncRange`, `syncDetail`, `bulkDownloadXml`, `progress$`. Tải chi tiết chạy nền, chờ 4–7 giây giữa hai hóa đơn. Bước kéo danh sách + lưu từng dòng nằm ở `helpers/gdt-list-store.helper.ts` (`listAndStoreRange`, nhận dependency qua tham số). |
| `services/einvoice-sync-lock.service.ts` | `pg_try_advisory_lock(hashtext('einvoice-gdt-sync:<IN|OUT>'))` giữ trên một kết nối đến hết phần chạy nền. Đang bị giữ: 409 `{ code: 'INVOICE_SYNC_RUNNING' }`. |
| `invoice-sync-hook.registry.ts` | Hook chạy sau commit, tuần tự theo thứ tự đăng ký, lỗi chỉ log. V1 đăng ký qua `InvoiceSyncHooksRegistrar`: `vinfast-parts` (range: catalog IN + ledger theo khoảng; detail: ledger theo id) và `invoice-category-autopost` (HĐ IN). |
| `jobs/einvoice-gdt-sync.job.ts` | `ScheduledJob` `einvoice-gdt-sync`, `0 15 9-21 * * *` (Asia/Ho_Chi_Minh). IN rồi OUT (cách 5 giây), lùi `GDT_CRON_LOOKBACK_DAYS` (mặc định 35). Cổng: `isCronEnabled()` + `ENABLE_INVOICE_CRON` + không tạm dừng. Thông báo qua `EinvoiceSyncNotifier` (người có resource `invoices` hoặc `*`). |
| `services/einvoice-sync-progress.service.ts` + `einvoice-sync-run-reporter.ts` | Kênh SSE chung `portal/progress` (cả cron). Sự kiện thêm trường tùy chọn `runId`, `stage` (`session|list|store|detail|xml|related|hooks|import|pdf|done`), `level` (`info|success|warn|error`), `invoiceId`, `direction`; V1 bỏ qua. `RunReporter` gắn `runId` cho mọi dòng, `finish()` phát `done` (`completed: true`). |
| `services/einvoice-xml-import.service.ts` | Nhập XML/ZIP/PDF: giải nén (giới hạn tổng 50MB, tối đa 500 entry, ZIP lồng tối đa 2 cấp; vượt thì 400, kiểm `header.size` trước `getData()`), tách XML/PDF (`helpers/xml-import-files.helper.ts`), `EinvoiceXmlInvoiceStore.upsertFromXml` (khóa định danh, dòng hàng qua `finance-invoice-item.writer.ts`, mirror cùng transaction), lưu R2 + registrar, ghép PDF cùng tên, PDF lẻ (`xml-import-orphans.ts`, try/catch từng file, lỗi vào `pdfOrphans` kèm lý do), PDF ghép bị bỏ vì HĐ đã có PDF vào `pdfSkipped`, hook và `finish` nằm trong `finally`. Upload R2 rồi transaction lỗi thì xóa file vừa upload. Route `bulk-import-xml/*` cần `invoices:update` hoặc `invoices:create`, hook trigger `xml`. Trả đúng dạng `BulkImportResult` của V1. V1 `InvoiceImportService.bulkImportMixed` chỉ ủy quyền. |
| Khóa định danh hóa đơn | `buildInvoiceIdentityWhere` (core `helpers/invoice-identity.helper.ts`): số chuẩn hóa, ký hiệu, năm, chiều, đối tác (người bán với IN, người mua với OUT; null so `IS NULL`). `upsertListItem` và `upsertFromXml` gọi `pg_advisory_xact_lock(hashtext(<khóa>))` trước khi tìm và chèn, nên hai lượt song song không sinh trùng. Không có unique index. |
| `original-pdf/` (module) | `SinvoiceOriginalPdfClient` (HĐ OUT có `seller_tax_code` = `sinvoice_configs.supplier_tax_code` đang bật: POST `InvoiceUtilsWS/getInvoiceRepresentationFile`, `invoiceNo` = ký hiệu + số, `templateCode` = `<KHMSHDon>/001` hoặc env `SINVOICE_TEMPLATE_CODE`, timeout 30s), `OriginalPdfFetcher` (OUT thử S-Invoice trước, đã xử lý thì lấy kết quả đó; còn lại dò NCC → adapter → `XML_LINK`. Dò lại khi NCC đã lưu trống/`OTHER`, thiếu mã tra cứu hoặc link VinFast cũ `SearchBySalt`; có XML thì `detectFromXml`, không có thì `detectFromMetadata` theo MST người bán; gộp bằng `mergeDetectedLookup`), `OriginalPdfHookRegistrar`, `original-pdf.helper.ts`. Adapter, registry, detector, captcha solver (AI gateway V2, cho CyberBill/EasyInvoice), `DigitCaptchaOcrService` (OCR captcha số cục bộ cho VinFast, model ONNX trong `captcha-ocr/assets/`, copy vào `dist` qua `nest-cli.json` `**/*.onnx`) và XML reader nằm ở core `src/v2/core/engines/einvoice-gdt/original-pdf/` (V1 còn re-export) qua `OriginalPdfProvidersModule`. Captcha solver gọi AI qua `AI_GATEWAY_PORT` (module nối với `AiGatewayClient` của `ai-hub-gateway`), tier `AI_HUB_EINVOICE_CAPTCHA_TIER` (mặc định `low`), featureCode `EINVOICE_CAPTCHA`; gateway trả 503 (tắt, thiếu tier, key bị 401/403) thì adapter dừng ngay (`CaptchaSolverConfigError`). Route V1 tải PDF gốc dùng chung module này. |
| `services/einvoice-original-pdf.service.ts` | `downloadOne(id, { force })`: tải, upload R2 `invoices/pdf/<id>.pdf` (kiểm `%PDF`), một transaction ghi `pdf_file_key/pdf_source/pdf_error/provider_code/lookup_*` rồi mirror. Không ghi đè `manual_upload` trừ khi `force`. `uploadManual` (≤ 10MB, đúng PDF), `getLookupInfo` (`msttcgp` chỉ đọc từ XML). Persist lỗi thì xóa key mới upload. |
| `services/einvoice-original-pdf-batch.service.ts` | Lượt theo chiều: khóa `einvoice-original-pdf:<IN|OUT>` (`EinvoiceSyncLock.acquireKey`, bận thì 409 `INVOICE_SYNC_RUNNING`), chọn HĐ chưa có PDF từ `finance_invoices` (bỏ `failed` trừ khi `includeFailed`), lọc ids/kỳ, song song 3, mỗi HĐ một dòng SSE `stage: 'pdf'` rồi dòng tổng kết. `runIfIdle` trả null khi khóa bận. |
| `src/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror.ts` | Chỗ duy nhất của V2 ghi bảng V1 (ngoại lệ trong `v2-legacy-tables-boundary.spec.ts`). |

## 2b. Route V2 (`api/v2/einvoice-sync-finance`)
Guard `JwtAuthGuard` + `CoreRbacGuard`, resource `invoices`. Không import `src/erp-invoices-core`. 4 controller trong `controllers/`, route khai báo ở `einvoice-sync.route.ts`.

| Route | Quyền | Ghi chú |
| :--- | :--- | :--- |
| `GET runs?status&kind&direction&page&limit`, `GET runs/:id`, `GET runs/:id/lines?afterSeq&limit` | read | `EinvoiceSyncRunsQuery`, list `{ items, pagination }`, id lạ 404 |
| `SSE runs/stream` | read | `progress$` kèm `seq`, `kind`, `trigger`, `startedBy`, `at` (`helpers/sync-sse-stream.helper.ts`) |
| `GET/PUT portal/config`, `GET portal/captcha`, `POST portal/login` | read / update | captcha chỉ trả `{ content, key }`, không trả chữ đã giải |
| `POST portal/sync` `{ direction, dateFrom, dateTo, runId }`, `POST portal/xml-refetch` `{ direction, runId }` | update | chạy nền, thông báo khi lượt tay lỗi (`manualSyncFailed`) |
| `POST xml-import/:direction` | create hoặc update | multipart 200 tệp, 5MB/tệp, xml/pdf/zip |
| `POST original-pdf/runs` `{ direction, dateFrom, dateTo, includeFailed, runId }` → `{ runId, total }` | update | không ghi bảng phiên V1 |
| `POST original-pdf/invoices/:id/download`, `.../manual-upload` (≤ 10MB), `GET .../lookup-info` | update / read | |

409 `INVOICE_SYNC_RUNNING` kèm `runId` của lượt giữ khóa (`helpers/sync-conflict.helper.ts`, `withRunningRunId`). `findRunningId` đọc bộ nhớ của recorder trước (lượt vừa bắt đầu chưa kịp ghi DB), rồi mới tới bảng.

## 2c. Bảng lượt và log
- `einvoice_sync_runs_finance` (`EinvoiceSyncRunFinance`, `id` = `runId`): `kind` (`gdt-range|gdt-detail|xml-refetch|xml-import|original-pdf`), `direction`, `trigger` (`manual|cron|hook`), `status` (`running|done|error|interrupted`), `current/total`, `last_message`, `current_item`, `last_seq`, `started_by`, `started_at/finished_at/heartbeat_at`.
- `einvoice_sync_run_lines_finance`: một dòng mỗi sự kiện, `UNIQUE(run_id, seq)`, FK `ON DELETE CASCADE`. Migration `20261218150000-create-einvoice-sync-runs-finance`.
- `EinvoiceSyncRunRecorder` subscribe `progress$`: upsert run ở sự kiện đầu, ghi gộp mỗi 1 giây hoặc 200 dòng, `completed` thì chốt và flush ngay; lỗi DB chỉ log. Giữ map lượt đang chạy trong bộ nhớ (tối đa 200) cho `activeRunId`.
- Khởi động API: lượt `running` thành `interrupted`; sweep định kỳ đánh dấu lượt có `heartbeat_at` cũ hơn 5 phút, bỏ qua lượt còn trong map đang chạy của tiến trình này. Lượt đã `interrupted` mà còn phát dòng mới thì upsert đưa về `running` (xóa `finished_at`). Job `einvoice-sync-runs-cleanup` xóa lượt cũ hơn 30 ngày.
- `seq` đếm theo `runId` trong `EinvoiceSyncProgress`, hook dùng chung `runId` nên `seq` nối tiếp; xóa bộ đếm khi lượt `completed`.

## 3. Tiến độ theo `runId`
- Client tạo `runId` (uuid v4) TRƯỚC khi gọi route; route V1 và V2 đều nhận `runId`, không truyền thì server tự sinh. Web V2 theo dõi mọi lượt qua `runs/stream` và nạp lại log cũ bằng `runs/:id/lines?afterSeq`, bỏ trùng theo `seq`.
- `portal/sync` từ web chạy nền: trả ngay số 0 kèm `note`. Số liệu thật ở dòng `store` tổng kết ("Đã lưu n hóa đơn: thêm…, có sẵn…, lỗi…") và dòng `done`.
- Lượt `gdt-range`/`xml-refetch` có hóa đơn tải chi tiết lỗi thì dòng `done` mức `warn`: "Hoàn tất lượt đồng bộ IN, 1/54 hóa đơn lỗi chi tiết." Trạng thái lượt vẫn là `done`.

## 3b. PDF gốc NCC
- Route V1 `original-pdf/*` ủy quyền qua `InvoiceOriginalPdfFacade` sang hai service V2; response giữ nguyên. `sync-advanced` vẫn tạo dòng `erp_einvoice_sync` (V1 poll được), nhận thêm `includeFailed` (mặc định true) và `runId`, trả `runId`. `queryType` không còn tác dụng. Worker V1 `invoice-pdf-download-worker` đã bỏ.
- Quyền: route ghi cần `invoices:update`; `lookup-info` và `sync-status` cần `invoices:read`.
- Khóa `EinvoiceSyncLock` nhớ `runId` đang giữ từng khóa (`acquire(direction, runId)`, `acquireKey(key, msg, runId)`); 409 `INVOICE_SYNC_RUNNING` kèm `runId` của lượt giữ khóa, kể cả khi hook PDF giữ khóa trong lượt `gdt-range`. `withRunningRunId` dùng `runId` có sẵn trong lỗi trước khi tra bảng.
- Chẩn đoán trên `finance_invoices` (chỉ V2, không mirror): `pdf_fail_kind` (`retryable` | `manual` | `not_found`), `pdf_attempts` (chỉ tăng ở lượt tự động: batch, hook, job), `pdf_attempted_at`. Migration `20261218170000-add-finance-invoice-pdf-diagnostics` thêm 3 cột, index một phần `IDX_finance_invoices_pdf_backfill` và phân loại HĐ đang `failed` theo `pdf_error`. Phân loại khi tải: adapter trả `failKind`, không có thì `classifyPdfFailure` (core `original-pdf/pdf-failure.helper.ts`): `fatal` hoặc WAF/captcha/cần phiên/chưa có adapter/không có XML là `manual`, "không tìm thấy" là `not_found`, còn lại `retryable`. Tải được thì xóa `pdf_fail_kind`. `lookup-info` trả `pdfFailKind`, `pdfAttempts`, `pdfAttemptedAt`; download trả `pdfFailKind`. Dòng SSE lỗi có nhãn ` [sẽ tự thử lại]` / ` [cần tải tay]` / ` [cổng không có HĐ]`.
- Job `einvoice-original-pdf-backfill` (`0 40 * * * *`, Asia/Ho_Chi_Minh, cần `isInvoiceCronEnabled()`): chạy IN rồi OUT qua `runIfIdle({ backfill: true, skipEmpty: true, trigger: 'cron' })`, mỗi chiều tối đa `ORIGINAL_PDF_BACKFILL_LIMIT` (mặc định 100, 0 là tắt). Ứng viên: chưa có PDF và (`pdf_source` null, hoặc `retryable` với `pdf_attempts < 3` và lần thử cuối cách ít nhất 6 giờ); HĐ IN phải có `xml_file_key`; mới nhất trước; bỏ `manual`/`not_found`. Không có ứng viên thì không tạo lượt. Khóa bận thì bỏ qua chiều đó.
- Hook `original-pdf` (order 100, chạy sau các hook khác) cho trigger `range`, `detail`, `xml`: tải PDF cho HĐ của lượt chưa có PDF, tối đa `ORIGINAL_PDF_HOOK_LIMIT` (mặc định 50, 0 là tắt), dùng chung `runId` và không phát `done` riêng. Trigger `detail` chạy nền. Khóa bận thì ghi dòng cảnh báo rồi bỏ qua.

## 4. Quy tắc mirror
- Hóa đơn: chưa có ở V1 thì chép đủ cột chung; đã có thì ghi đè cột Cổng quản (người bán/mua, tiền, trạng thái thuế, loại, HĐ gốc, `xml_file_key`, `updated_at`). `settlement_order`, `license_plate`, `invoice_no_normalized`, `branch_id` chỉ điền khi V1 trống; `branch_ids` chỉ điền khi V1 rỗng. Danh mục, ghi chú không đụng. Năm cột PDF/tra cứu (`pdf_file_key`, `pdf_source`, `pdf_error`, `provider_code`, `lookup_*`) do V2 làm chủ và luôn ghi đè; `verify-invoice-mirror` so cả các cột này.
- Dòng hàng: xóa dòng V1 không còn ở V2 của cùng hóa đơn, rồi upsert theo id (không đè `item_code`).
- `lineNo` nằm trong `PORTAL_OWNED_ITEM_FIELDS`: đồng bộ lại ghi đúng thứ tự của Cổng và giữ id dòng. Cột chỉ có ở V2, mirror bỏ qua.
- `item_code` dài tối đa 128 ký tự ở cả `finance_invoice_items` và `erp_invoice_items` (migration `20261218190000-widen-invoice-item-code`); đổi độ dài phải đổi cả hai bảng và `INVOICE_ITEM_CODE_MAX_LENGTH`. `insertFinanceInvoiceItems` cắt mã dài hơn bằng `capInvoiceItemCode`. `vinfast_parts_ledger.part_sku` vẫn là 32 ký tự và tự cắt.
- Chặn trùng: V2 có id mới nhưng V1 đã có hóa đơn cùng khóa (số, ký hiệu, đối tác, năm, tiền) thì ném `LEGACY_IDENTITY_MISMATCH` và rollback. Nghĩa là phải chạy script migrate V1 → V2 trước khi bật đồng bộ V2 trên DB đó.

## 4b. Số tiền dòng hàng (KINDU-5288)

- Một hàm thuần cho Cổng, XML và mapper đọc: `resolveInvoiceLineAmounts` (`v2/core/engines/einvoice-gdt/helpers/`). Thứ tự: thẻ chuẩn → phần mở rộng `TTKhac`/`ttkhac` (chỉ nhận khi khớp trước thuế + thuế) → tính. Số 0 trên dòng có thuế suất được coi là thiếu.
- Kết quả lưu vào `finance_invoice_items.extra_data`: `computedFields`, `lineKind` (từ `TChat`), `vatRateLabel`; giữ các key khác. `extra_data` không mirror sang V1 (V1 không đọc).
- `ThTien` có thể đã trừ chiết khấu: so số lượng × đơn giá để không trừ hai lần. Dòng `DISCOUNT` lưu số dương, khi cộng phải trừ.
- `POST /api/v2/invoices/:id/sync-detail` (INVOICES UPDATE): đồng bộ một hóa đơn; lỗi 400 `EINVOICE_PORTAL_SESSION_REQUIRED`, `EINVOICE_DETAIL_SYNC_FAILED`, 404 `INVOICE_NOT_FOUND`.
- Upload XML cho hóa đơn đã có dòng: chỉ bù số thiếu hoặc tự tính (`xml-item-backfill.helper.ts`) khi dòng khớp; không có gì để bù thì báo `DUPLICATE`.

## 5. Vận hành
- Trước khi deploy lên một DB: `bun scripts/migrate-v1-invoices-to-finance.ts <env>` (dry-run), rồi `--apply` (production thêm `--confirm=<db>`). Sau đó `bun scripts/verify-invoice-mirror.ts <env>` (chỉ đọc, thoát mã 1 nếu lệch).
- Script migrate chép theo lô bằng `--from=YYYY-MM-DD --to=YYYY-MM-DD` (ngày hóa đơn, tính cả hai đầu); lần ghép điều chỉnh chỉ chép khi cả hai hóa đơn đã ở V2. Trong cùng transaction, script điền `invoice_no_normalized`, `pdf_fail_kind`/`pdf_attempts`/`pdf_attempted_at` và `line_no` cho các dòng vừa chép, và giữ khóa đồng bộ `einvoice-gdt-sync:IN|OUT` nên báo lỗi nếu cron đang chạy. `line_no` lấy theo thứ tự lưu ở V1, có thể lệch ở một số ít hóa đơn cho tới khi đồng bộ lại chi tiết. Dry-run vẫn ghi tạm rồi ROLLBACK.
- Rollback code: revert commit, cron V1 cũ chạy lại. V1 không mất dòng nào vì mirror chỉ upsert và chỉ xóa dòng hàng mà Cổng đã bỏ.
- Ngoài phạm vi: sửa tay và tạo hóa đơn ở V1 không sang V2; `finance_invoice_adjustments` do kế toán ghép ở màn hóa đơn V2 (skill `erp-invoice`), đồng bộ không tự ghép. Nhập XML đã chạy qua V2.
- Xuất Excel/PDF/XML của invoices-v2 vẫn đọc `erp_invoices` (route V1): cột chỉ sửa trên V2 (ví dụ phân loại) có thể chưa có trong file.

## 6. Test
`bunx jest src/v2/modules/einvoice-sync-finance src/v2/core/engines/einvoice-gdt src/v2/modules/invoices-finance/legacy-mirror src/erp-invoices-core/services/original-pdf src/erp-invoices-core/services/invoice-portal.service src/erp-invoices-core/services/invoice-sync-hooks src/erp-invoices-core/erp-invoices-cron v2-legacy-tables-boundary verify-invoice-mirror migrate-v1-invoices invoice-import`

Smoke nhập XML (API đang chạy, DB demo/dev): `node test/smoke/einvoice-xml-import.smoke.mjs` (đọc `E2E_API_URL`, `E2E_PASSWORD`, `SMOKE_DATABASE_URL` tường minh; in `current_database()`).

Smoke lượt đồng bộ + route V2: `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-sync-runs.smoke.mjs` (thêm `SMOKE_DATABASE_URL`, tùy chọn `EINVOICE_SMOKE_DAYS`, `EINVOICE_SMOKE_DIRECTION`, `E2E_LIMITED_EMAIL`; kiểm 401/403, SSE, 409 kèm `runId`, lines liền 1..n khớp `last_seq`, SSE = DB, `afterSeq`, 404, `original-pdf/runs`). Restart API giữa lượt thì lượt thành `interrupted`.

Smoke chẩn đoán PDF gốc: `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-original-pdf-diagnostics.smoke.mjs` (chỉ `erp_demo`; HILO tải lại được, NCC captcha thành `manual` và không tăng `pdf_attempts`, `lookup-info` đủ 3 trường, 409 kèm `runId`; in bảng trước/sau theo NCC).

Smoke PDF gốc VinFast: `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-original-pdf-vinfast.smoke.mjs` (chỉ `erp_demo`; tối đa `VINFAST_SMOKE_LIMIT` HĐ, mặc định 5, tối đa 10; HĐ có XML phải tải được ≥ 60% và không còn `manual`; `lookup-info` trả link SearchByFkey).

Smoke PDF gốc + hardening: `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-original-pdf.smoke.mjs` (cùng biến như trên; kiểm khóa định danh XML, nhập song song, hook `pdf`, ZIP vượt giới hạn, PDF gốc IN/OUT, khóa 409, tải lên tay; dọn bằng soft-delete). Chạy xong thì `bun scripts/verify-invoice-mirror.ts <env>`.

## Hook kho hóa đơn garage (2026-12-20, KINDU-5460)

Module `inventory-movements-garage-invoice-ledger` đăng ký hook `garage-invoice-stock` vào `InvoiceSyncHookRegistry`: sau mỗi lượt đồng bộ, các hóa đơn vừa đổi được tự ghép dòng với mã hàng garage và khớp sổ kho hóa đơn. Hook chỉ chạy khi env `GARAGE_INVOICE_STOCK_FROM` đã đặt; lỗi của hook không làm hỏng lượt đồng bộ. Chi tiết: skill `inventory-movements-garage-invoice-ledger`.

## Hạch toán tự sinh (KINDU-6071)

- `EinvoiceInvoiceStore.upsertListItem` / `applyDetail` và `EinvoiceXmlInvoiceStore.upsertFromXml` publish `DOCUMENT_CHANGED` scope `INVOICE` qua `FlowEventBus` sau khi transaction xong (chỉ khi tạo mới hoặc có thay đổi). `posting-flow-finance` nghe và tự sinh bút toán chờ duyệt cho hóa đơn. Spec dựng store phải truyền thêm bus.
