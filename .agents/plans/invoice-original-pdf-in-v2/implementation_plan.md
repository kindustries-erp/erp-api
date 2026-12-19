# Tối ưu finding lượt đồng bộ + tải PDF gốc hóa đơn mua vào (adapter, chẩn đoán, tải bù)

Track: T2 (API + Web, có DB). Repo: `erp/erp-api` rồi `erp/erp-web`, branch `erp-master`.
Structure: `/erp-api-structure` (module có sẵn `einvoice-sync-finance`, core `einvoice-gdt-core/original-pdf`) + `/erp-ui-structure`.
Consistency Check: đạt. Mỗi AC có task, mỗi task truy về AC; đặt tên cột theo bảng V2 `finance_invoices`; i18n `v2.`; ngưỡng file.
Plane: sau `OK` tạo module mới `invoices-original-pdf-in` (Cycle tuần hiện tại 15/12–19/12, sang tuần sau nếu quá hạn).
Bản chốt lưu tại: `erp-api/.agents/plans/invoice-original-pdf-in-v2/implementation_plan.md`.
Nối tiếp: KINDU-5171 (`einvoice-sync-runs`, đã commit local `4ed6c760` / `0f5a2836`, chưa push).

## Context

**Finding từ review.** Audit và review trước có 4 finding chưa sửa:
- **F1:** Sweep đánh dấu `interrupted` cho cả lượt còn sống nếu lượt đó hơn 5 phút không phát log, và lượt giữ trạng thái này tới khi xong.
- **F2:** Khóa PDF đang bị hook giữ (bên trong một lượt `gdt-range`) thì `original-pdf/runs` trả 409 không kèm `runId`, nên web không nối được vào lượt đó.
- **F3:** Tracker kết nối lại SSE khi token đổi nhưng không tải bù log.
- **F4:** Nút "Bắt đầu đồng bộ" bấm được khi chưa chọn "Từ ngày".

**PDF gốc hóa đơn mua vào.** Số liệu trên `erp_demo`:

| Trạng thái | IN | OUT |
| :-- | --: | --: |
| Đã có PDF gốc | 471 | 51 |
| Lỗi | 89 | 28 |
| Chưa tải lần nào | 1779 | 2680 |

Lỗi IN chia theo nguyên nhân:
- 31 HĐ: BKAV, Thái Sơn và `OTHER` chưa có adapter, XML không có link tải PDF.
- 24 HĐ: cổng VinFast/MISA chặn bằng WAF/Cloudflare.
- 11 HĐ: HILO trả "không tìm thấy".
- 4 HĐ: Viettel đòi phiên tra cứu.
- 5 HĐ: EasyInvoice lỗi sau nhiều lần thử.

Bán ra chạy ổn vì gọi API chính thức S-Invoice. Mua vào phụ thuộc cổng tra cứu của từng NCC.

**Anh đã chốt:**
- Thêm adapter cho các NCC còn thiếu và có chẩn đoán lỗi. Vẫn chỉ lưu PDF gốc của NCC, không tự dựng PDF.
- Thêm job nền tải bù theo lô cho cả hai chiều.

**Kết quả mong muốn:**
- Tỷ lệ tải được PDF gốc của HĐ mua vào tăng lên.
- Mỗi HĐ lỗi được phân loại: tự thử lại được, hay cần tải tay. Trên UI nói rõ loại lỗi.
- HĐ cũ được tải bù dần mà không phải bấm tay.
- 4 finding được sửa.

## Thiết kế

### DB (bảng V2 `finance_invoices`, chỉ V2, không mirror sang V1)

| Cột | Kiểu | Ghi chú |
| :-- | :-- | :-- |
| `pdf_fail_kind` | varchar(16) null | `retryable` (timeout, 5xx, mạng), `manual` (WAF, captcha, cần phiên, chưa có adapter, XML không có mã tra cứu), `not_found` (cổng báo không có HĐ) |
| `pdf_attempts` | int not null default 0 | số lần tải tự động đã thử |
| `pdf_attempted_at` | timestamptz null | lần thử gần nhất |

- Index một phần: `(direction, invoice_date DESC) WHERE pdf_file_key IS NULL AND is_deleted = false`, cho job tải bù.
- Migration có `up()` và `down()`.
- Backfill trong migration: HĐ đang `failed` thì suy ra `pdf_fail_kind` từ `pdf_error` theo mẫu chuỗi đã biết (WAF/Cloudflare, "Chưa có adapter", "Không có XML", "Không tìm thấy" → `manual` hoặc `not_found`; còn lại → `retryable`).
- `LegacyInvoiceMirror` không đổi: 3 cột mới chỉ có ở V2.

### API

**Phân loại lỗi.**
- `DownloadPdfResult` (core `provider-adapter.interface.ts`) thêm `failKind?: 'retryable' | 'manual' | 'not_found'`.
- Helper `classifyPdfFailure` (core `original-pdf/pdf-failure.helper.ts`) phân loại khi adapter không trả `failKind`. Nguồn phân loại: lỗi mạng/timeout/HTTP, và `fatal`.
- `OriginalPdfFetcher` và `EinvoiceOriginalPdfService.downloadOne` ghi `pdf_fail_kind`, `pdf_attempts + 1` (chỉ với lượt tự động), `pdf_attempted_at`. Tải thành công thì xóa `pdf_fail_kind`.

**Adapter cho NCC còn thiếu.** Đặt trong `src/v2/core/einvoice-gdt-core/original-pdf/adapters/`, đăng ký qua `OriginalPdfProvidersModule`.
- Bước 1 là spike (task 2.1.1): lấy mẫu XML thật của HĐ lỗi theo từng NCC trên `erp_demo` (chỉ đọc R2). Ghi lại trường tra cứu (`MaTraCuu`, `TTKhac`, `Fkey`, link) và endpoint tra cứu công khai của cổng.
- Chỉ viết adapter cho cổng nào tải được bằng mã tra cứu, không cần vượt WAF hay captcha bảo vệ. Ứng viên: BKAV, Thái Sơn, VNPT, FPT, M-Invoice.
- Cổng có WAF hoặc Cloudflare (VinFast, MISA) và Viettel đòi phiên: không vượt rào. Trả `failKind: 'manual'` kèm link tra cứu.
- HILO: rà lại cách lấy `SearchKey` (đang báo "không tìm thấy" với mã có trong XML). Có thể sai trường hoặc sai base URL theo MST TCGP.
- Mỗi adapter có spec dùng fixture XML và mock `fetch`.
- Detector `invoice-provider-detector.service.ts` thêm MST TCGP và cách dò mã tra cứu cho các NCC mới.

**Thử lại.** Adapter dùng helper `fetchWithRetry` (core) cho lỗi `retryable`: 2 lần, backoff 1 s rồi 3 s, timeout 15 s mỗi lần.

**Job tải bù.** `jobs/einvoice-original-pdf-backfill.job.ts`, `ScheduledJob` `einvoice-original-pdf-backfill`.
- Lịch: mỗi giờ, phút 40, Asia/Ho_Chi_Minh; tránh phút 15 của cron GDT.
- Điều kiện chạy: `isCronEnabled()` và `ORIGINAL_PDF_BACKFILL_LIMIT` (mặc định 100 mỗi chiều, `0` là tắt).
- Chạy IN rồi OUT qua `EinvoiceOriginalPdfBatchService.runIfIdle` (khóa bận thì bỏ qua lượt này), `trigger: 'cron'`. Lượt được ghi vào bảng runs và xem được trên terminal.
- Chọn ứng viên: `findCandidates` thêm chế độ `backfill`. Lấy HĐ chưa có PDF, và:
  - `pdf_source IS NULL`, hoặc
  - `pdf_fail_kind = 'retryable' AND pdf_attempts < 3 AND pdf_attempted_at < now() - interval '6 hours'`.
- Mới nhất trước. HĐ IN phải có `xml_file_key`.
- Bỏ qua `manual` và `not_found`.

**Finding API.**
- F1: `sweepStale` bỏ qua `runId` đang có trong `recorder.active` (tiến trình này vẫn chạy). Upsert đưa `interrupted` về `running` khi lượt đó còn phát dòng mới.
- F2: `EinvoiceSyncLock.acquireKey(key, message, runId?)` giữ map `key → runId` trong bộ nhớ, xóa khi release. `ConflictException` kèm `runId`. `withRunningRunId` dùng `runId` có sẵn trong lỗi trước khi tra bảng. Batch và hook truyền `runId` khi lấy khóa.

**Response.**
- `lookup-info` (`EinvoiceOriginalPdfService.getLookupInfo`) trả thêm `pdfFailKind`, `pdfAttempts`, `pdfAttemptedAt`.
- DTO list/detail V2 hóa đơn không đổi.

### Web (`invoices-finance` + core `invoices`, không import V1)

- F3: `useInvoiceSyncRunsTracker` giữ `opened` trong `useRef` qua các lần effect chạy lại. Kết nối lại vì token đổi thì cũng refetch lượt đang chạy.
- F4: core `InvoiceSyncConditions` khóa nút khi kỳ "Tùy chỉnh" thiếu ngày đầu hoặc ngày cuối, và hiện gợi ý. Có key i18n VI/EN.
- Mục PDF gốc trong tab Tài liệu (core `organisms/invoice-original-pdf/InvoiceOriginalPdfSection`):
  - badge loại lỗi: "Sẽ tự thử lại", "Cần tải tay", "Cổng không có HĐ";
  - số lần đã thử và lần thử gần nhất;
  - với lỗi `manual`, nút mở cổng tra cứu và ô tải lên đưa lên trước.
  - Chỉ nhận props; module truyền dữ liệu từ `lookup-info`.
- DTO `invoiceOriginalPdf` thêm 3 trường. Locale `v2.invoices.originalPdf.failKind.*` đủ VI/EN.
- Terminal: dòng `pdf` lỗi thêm nhãn loại lỗi (sự kiện SSE mang `failKind` trong message hoặc trường mới, tùy cách gọn hơn khi làm).

## Spec

**Phạm vi:**
- 4 finding F1–F4.
- 3 cột chẩn đoán trên `finance_invoices`.
- Phân loại lỗi.
- Adapter mới cho NCC tải được bằng mã tra cứu, và sửa HILO.
- Thử lại có backoff.
- Job tải bù cả IN và OUT.
- UI loại lỗi trong tab Tài liệu.

**Ngoài phạm vi:**
- Vượt WAF/Cloudflare/captcha bảo vệ của cổng NCC.
- Tự dựng PDF từ XML.
- Xuất ZIP sang V2 (plan riêng).
- Mirror 3 cột mới sang V1.
- Production và downstream.

**Tiêu chí chấp nhận:**
- **AC-1:** Lượt còn chạy trong tiến trình không bị sweep đánh dấu `interrupted`. Lượt đã bị đánh dấu mà còn phát dòng mới thì quay về `running`.
- **AC-2:** 409 của `original-pdf/runs` khi khóa đang bị giữ (kể cả bởi hook trong lượt `gdt-range`) có kèm `runId` đúng lượt giữ khóa.
- **AC-3:** Kết nối lại SSE vì token đổi thì web tải bù lượt và log.
- **AC-4:** Nút "Bắt đầu đồng bộ" bị khóa khi kỳ "Tùy chỉnh" thiếu ngày.
- **AC-5:** Mỗi lần tải PDF lỗi ghi `pdf_fail_kind`, `pdf_attempts`, `pdf_attempted_at`. Migration backfill phân loại cho HĐ đang `failed`.
- **AC-6:** Có adapter mới (danh sách chốt sau spike 2.1.1), đều có spec. Chạy lại trên `erp_demo` thì số HĐ IN lỗi nhóm "chưa có adapter / XML không có link" giảm.
- **AC-7:** Job tải bù chạy theo lô cho IN và OUT; bỏ qua `manual`/`not_found`; thử lại `retryable` tối đa 3 lần, cách nhau ít nhất 6 giờ; ghi lượt vào bảng runs.
- **AC-8:** Tab Tài liệu hiện loại lỗi, số lần thử, và nút phù hợp. Đủ VI/EN.

| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 2.2.1 | jest recorder |
| AC-2 | 2.2.2 | jest lock + controller original-pdf + smoke 409 |
| AC-3 | 3.1.1 | vitest tracker |
| AC-4 | 3.1.2 | vitest InvoiceSyncConditions/drawer |
| AC-5 | 1.1.1, 1.2.1, 2.3.1 | jest migration + service, SQL đếm |
| AC-6 | 2.1.1, 2.4.1, 2.4.2 | jest adapter + smoke PDF IN trên erp_demo |
| AC-7 | 2.5.1 | jest job + chạy job một lần trên erp_demo |
| AC-8 | 3.2.1 | vitest section + story + E2E F1 |

## ⚠️ User Review Required

- **Migration thêm 3 cột và 1 index** trên `finance_invoices`. Chỉ chạy trên `erp_demo` sau khi báo `current_database()`. Production chỉ chạy khi anh yêu cầu.
- **Gọi cổng NCC thật.** Spike và smoke gọi cổng tra cứu công khai của NCC với vài HĐ trên `erp_demo`. Job tải bù trên demo chạy với `ORIGINAL_PDF_BACKFILL_LIMIT` nhỏ (10).
- **Danh sách adapter chốt sau spike.** NCC nào phải vượt captcha hoặc WAF thì chỉ phân loại `manual`, em báo lại anh.
- **2 commit local KINDU-5171 chưa push.** Task này commit tiếp trên đó và chỉ push khi anh yêu cầu.

## Rủi ro

- **Cổng NCC đổi giao diện hoặc endpoint:** adapter có spec bằng fixture, lỗi thì phân loại `retryable` hoặc `manual`, không làm hỏng lượt.
- **Job tải bù gọi cổng nhiều:** giới hạn lô 100 mỗi chiều mỗi giờ, song song 3 (giữ như batch hiện tại), dùng chung khóa với lượt tay.
- **Phân loại sai khi backfill trong migration:** chỉ ảnh hưởng việc có tự thử lại hay không. Bấm "Tải lại" trên UI vẫn chạy được.
- **Rollback:** revert commit; `migration:revert` xóa 3 cột và index.

## Task Breakdown

**Phase 1: DB**
- [x] 1.1.1 Entity `FinanceInvoice` thêm `pdfFailKind`, `pdfAttempts`, `pdfAttemptedAt`. Verify: `bunx tsc --noEmit`.
- [x] 1.2.1 Migration `add-finance-invoice-pdf-diagnostics` (cột, index một phần, backfill phân loại, có down) kèm spec. Verify: `bunx jest src/migrations/<file>.spec.ts`; `migration:run` trên `erp_demo` sau khi báo `current_database()`; SQL đếm theo `pdf_fail_kind`.

**Phase 2: API**
- [x] 2.1.1 Spike chỉ đọc: mẫu XML HĐ IN lỗi theo NCC (BKAV, Thái Sơn, VNPT, FPT, M-Invoice, OTHER, HILO). Ghi bảng trường tra cứu, endpoint, cổng nào cần captcha/WAF vào plan. Verify: bảng spike trong plan, anh xem danh sách adapter.
- [x] 2.2.1 F1: sweep bỏ qua lượt đang active; upsert hồi `interrupted` → `running`. Verify: `bunx jest einvoice-sync-run-recorder`.
- [x] 2.2.2 F2: lock giữ `runId`, 409 kèm `runId`, `withRunningRunId` ưu tiên `runId` trong lỗi; batch và hook truyền `runId`. Verify: `bunx jest einvoice-sync-lock sync-conflict einvoice-sync-original-pdf.controller einvoice-original-pdf-batch`.
- [x] 2.3.1 `failKind` trong `DownloadPdfResult`, helper `classifyPdfFailure`, service ghi 3 cột, `lookup-info` trả thêm. Verify: `bunx jest pdf-failure einvoice-original-pdf.service original-pdf-fetcher`.
- [x] 2.3.2 Helper `fetchWithRetry` cho adapter (retry có backoff, timeout). Verify: `bunx jest fetch-with-retry`.
- [x] 2.4.1 Adapter mới (theo kết quả 2.1.1) + detector thêm MST TCGP, mỗi adapter có spec fixture. Verify: `bunx jest src/v2/core/einvoice-gdt-core/original-pdf`.
- [x] 2.4.2 Sửa HILO (trường SearchKey, base URL theo NCC), gắn `failKind` cho các adapter cũ (VinFast, MISA, Viettel → `manual`). Verify: `bunx jest hilo-invoice vinfast-invoice misa-invoice viettel-invoice`.
- [x] 2.5.1 Job `einvoice-original-pdf-backfill` + chế độ `backfill` trong `findCandidates`, env `ORIGINAL_PDF_BACKFILL_LIMIT`. Verify: `bunx jest einvoice-original-pdf-backfill.job einvoice-original-pdf-batch`.

**Phase 3: Web**
- [ ] 3.1.1 F3: tracker giữ `opened` qua `useRef`, kết nối lại thì refetch. Verify: `bunx vitest run useInvoiceSyncRunsTracker`.
- [ ] 3.1.2 F4: `InvoiceSyncConditions` khóa nút khi thiếu ngày, gợi ý VI/EN. Verify: `bunx vitest run InvoiceSyncDrawer InvoiceSyncDrawerV2`.
- [ ] 3.2.1 DTO `lookup-info` thêm 3 trường; `InvoiceOriginalPdfSection` hiện badge loại lỗi, số lần thử, ưu tiên nút tải tay khi `manual`; story thêm trạng thái; locale VI/EN. Verify: `bunx vitest run InvoiceOriginalPdfSection InvoiceOriginalPdfPanel useInvoiceOriginalPdf`.

**Phase 4: QC và knowledge**
- [x] 4.1.1 Smoke trên `erp_demo` (API build riêng, cron tắt, báo `current_database()`):
  - `einvoice-original-pdf.smoke.mjs` mở rộng: tải lại HĐ IN theo nhóm NCC, đếm trước và sau, kiểm `pdf_fail_kind`;
  - 409 kèm `runId` khi hook giữ khóa;
  - chạy job tải bù một lần với limit 10.
  - Verify: smoke PASS, bảng trước/sau theo NCC.
- [x] 4.1.2 E2E `invoices-v2-header-actions`: F1b kiểm nhãn loại lỗi. Bước khóa nút khi thiếu ngày bỏ khỏi E2E (UI không tạo được trạng thái đó), giữ vitest. 24/24 PASS.
- [x] 4.1.3 Kiểm cuối:
  - API: `type:check`; `bunx jest src/v2/modules/einvoice-sync-finance src/v2/core/einvoice-gdt-core`; scanner `--strict`.
  - Web: `tsc`, `bun run test`, `bun run check:ci`.
  - Verify: tất cả PASS.
- [x] 4.2.1 Knowledge-sync:
  - skill API `einvoice-sync-finance` (cột chẩn đoán, job tải bù, adapter);
  - skill `download-provider-invoice-pdf`;
  - skill web `erp-invoice`;
  - `erp-e2e-*`;
  - `/sync-agents`;
  - AFFiNE `[ERP] erp-ops-runbook`.
  - Verify: `sync-agents --check` OK.

## Verification end-to-end

1. API build riêng trỏ `erp_demo`, cron tắt. Báo `current_database()` trước migrate và smoke.
2. SQL chỉ đọc trước và sau: đếm HĐ IN theo `provider_code` × `pdf_source` × `pdf_fail_kind`.
3. Chạy drawer "Đồng bộ & tải PDF gốc NCC" Mua vào, kỳ 1 tháng, bật "Thử lại cả HĐ đã lỗi". Xem terminal có nhãn loại lỗi, so số thành công với trước.
4. Chạy job tải bù một lần (limit 10). Lượt `trigger = cron` hiện trong `runs` và trên terminal.
5. Mở `/invoices-v2?overlay=invoice:<HĐ lỗi>` → tab Tài liệu thấy badge loại lỗi.
6. Commit theo thứ tự API rồi web. Push chỉ khi anh yêu cầu.

## Kết quả spike 2.1.1 (2026-12-18, erp_demo, chỉ đọc)

| NCC | Mẫu XML | Cổng tra cứu | Kết luận |
| :-- | :-- | :-- | :-- |
| HILO (11 HĐ) | `Hilo-SearchKey` có đủ | `gsm-einvoice.hilo.com.vn`, form + antiforgery token, không captcha | **Lỗi của adapter**: `lookup_url` có `/` cuối nên ghép thành `…vn//` → 404, bị báo nhầm "không tìm thấy". Gọi đúng URL thì tra được, `Inv/GetPdf` trả PDF 279 KB. Sửa trong 2.4.2. |
| BKAV (19) | Không có link tải, có mã tra cứu | `van.ehoadon.vn/TCHD?MTC=` dùng Google reCAPTCHA | `manual` (không vượt captcha) |
| Thái Sơn (4) | `Mã TC` + URL cổng riêng | `*.einvoice.com.vn` có captcha ảnh | `manual` |
| VNPT (TCGP `0100684378`, đang rơi vào OTHER) | `MaTraCuu`, `key`, không URL cổng | Cổng riêng từng bên bán, có captcha | `manual`; detector thêm `0100684378` → VNPT |
| TCGP `0108971656` (OTHER) | Không mã, không URL | Chưa rõ | `manual` |
| Viettel IN (4) | Mã tra cứu | Cổng có captcha / đòi phiên | `manual` |
| VinFast (18), MISA (6) | Có | WAF / Cloudflare | `manual` |
| EasyInvoice (6) | `PortalLink`, `Fkey` | Adapter có sẵn | `retryable` (giữ nguyên) |

**Phát hiện thêm:** bucket `demo` thiếu XML của phần lớn HĐ (mẫu 60 HĐ: thiếu 35/60 nhóm lỗi, 58/60 nhóm chưa tải, 59/60 nhóm đã có PDF). Lỗi "Không có XML" trên demo phần lớn do thiếu object trên storage, không phải do NCC. Fetcher sẽ báo riêng "Không đọc được tệp XML trên kho lưu trữ" (`manual`).

**Chốt danh sách adapter:** không thêm adapter mới (cổng còn lại đều có captcha hoặc WAF). AC-6 đổi thành: sửa HILO (tải lại được 11 HĐ), detector nhận VNPT, các NCC có captcha trả `manual` kèm link tra cứu.

## ⏸️ Session Checkpoint
- **Active Task**: `None` (đã xong 1.1.1–4.2.1, 2026-12-18)
- **Kết quả**: API jest 73 suite / 448 test PASS, type 0, scanner `--strict` 0; web `check:ci` 0, `bun run test` 1335 file / 6114 test PASS; smoke chẩn đoán ALL PASS; E2E 24/24 PASS trên `erp_demo`. Migration đã chạy trên `erp_demo`.
- **Hành động tiếp theo khi Resume**: commit API rồi web khi anh yêu cầu (chưa push; 2 commit KINDU-5171 cũng chưa push, cần `pull --rebase` trước).
