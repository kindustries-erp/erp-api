# Theo dõi lượt đồng bộ hóa đơn đang chạy, chuẩn V2 từ UI đến API

Track: T2 (chuyển route đồng bộ của web V2 sang API V2). Repo: `erp/erp-api` rồi `erp/erp-web`, branch `erp-master`.
Structure: `/erp-api-structure` (Phần B: controller V2 trong module có sẵn `einvoice-sync-finance`) + `/erp-ui-structure` + `/standardize-drawer`.
Consistency Check: đạt (mỗi AC có task, mỗi task truy về AC; không mâu thuẫn quy tắc đặt tên V2, ngưỡng file, i18n `v2.`).
Plane: Story KINDU-5171, task KINDU-5172..5192 (module `einvoice-sync-runs`, Cycle 2026-12-15).
Bản chốt lưu tại: `erp-api/.agents/plans/einvoice-sync-runs-v2/implementation_plan.md`.

## Context

Anh hỏi: đóng drawer "Đồng bộ hóa đơn" khi đang chạy thì có chạy nền không, mở lại có theo dõi tiếp được không.

Hiện tại:
- Server chạy tiếp tới hết, vẫn giữ khóa theo chiều.
- Web thì ngắt SSE khi drawer đóng (`useInvoiceSyncStream(open)`). Mở lại drawer thì terminal bị xóa (`resetStream()`).
- Server không lưu log: kênh `EinvoiceSyncProgress.progress$` là `Subject` không có bộ đệm, và không có API "lượt đang chạy".
  - Mở lại drawer thấy terminal trống, nút Đồng bộ bấm được, bấm thì bị 409.
  - Lượt chạy xong lúc drawer đóng thì bảng không tự làm mới.
  - Lượt cron và lượt mở từ tab khác đều không xem được.
- Web V2 vẫn gọi route V1 `/api/v1/erp-invoices/...`: portal, nhập XML, PDF gốc, SSE. Bên trong các route này đã chạy service V2 (`EinvoiceGdtSyncService`, `GdtSessionService`, `EinvoiceXmlImportService`, `EinvoiceOriginalPdfService`, `EinvoiceOriginalPdfBatchService`). Module `einvoice-sync-finance` chưa có controller.

Anh đã chốt:
- Chuyển hết route đồng bộ mà web V2 dùng sang controller V2. Route V1 giữ nguyên cho trang V1.
- Lưu lượt và log vào bảng DB V2.

Kết quả mong muốn:
- Đóng drawer thì lượt vẫn chạy và web vẫn theo dõi ngầm.
- Mở lại drawer (hoặc tải lại trang, mở tab khác) thấy lại đủ log, nối tiếp theo thời gian thực.
- Nút Đồng bộ trên header báo khi có lượt đang chạy.

## Thiết kế

```mermaid
flowchart LR
  subgraph API V2 einvoice-sync-finance
    R[EinvoiceSyncRunReporter: gắn runId, seq, kind, trigger, startedBy] --> P[EinvoiceSyncProgress.progress$]
    P --> REC[EinvoiceSyncRunRecorder: ghi gộp ~1s]
    REC --> T1[(einvoice_sync_runs_finance)]
    REC --> T2[(einvoice_sync_run_lines_finance)]
    P --> SSE[SSE api/v2/einvoice-sync-finance/runs/stream]
    C[Controllers V2: runs, portal, xml-import, original-pdf] --> S[Service V2 có sẵn] --> R
  end
  subgraph Web invoices-finance
    PROV[InvoiceSyncRunsProvider ở cấp trang: SSE luôn mở + GET runs?status=running] --> D1[Drawer đồng bộ]
    PROV --> D2[Drawer PDF gốc]
    PROV --> H[Nút header: chấm 'đang chạy']
  end
  SSE --> PROV
  T1 & T2 -->|GET runs, runs/:id/lines?afterSeq| PROV
```

### DB (module `einvoice-sync-finance`, theo quy tắc đặt tên bảng V2: `<gốc>_<hậu tố>`, không `erp_`/`core_`)

`einvoice_sync_runs_finance`, entity `EinvoiceSyncRunFinance`. Một dòng cho mỗi lượt, `id` chính là `runId`:

| Cột | Kiểu | Ghi chú |
| :-- | :-- | :-- |
| `id` | uuid PK | |
| `kind` | varchar(32) | `gdt-range`, `gdt-detail`, `xml-refetch`, `xml-import`, `original-pdf` |
| `direction` | varchar(3) null | `IN` / `OUT` |
| `trigger` | varchar(16) | `manual` / `cron` / `hook` |
| `status` | varchar(16) | `running` / `done` / `error` / `interrupted` |
| `current`, `total` | int | |
| `last_message`, `current_item` | text null | |
| `last_seq` | int | |
| `started_by` | uuid null | user chạy tay |
| `started_at`, `finished_at`, `heartbeat_at` | timestamptz | |

Index: `(status)`, `(started_at DESC)`.

`einvoice_sync_run_lines_finance`, entity `EinvoiceSyncRunLineFinance`:
- Cột: `id` bigserial, `run_id` (FK, `ON DELETE CASCADE`), `seq` int, `stage`, `level`, `message`, `current_item`, `invoice_id`, `current`, `total`, `created_at`.
- `UNIQUE(run_id, seq)`.

Migration có cả `up()` và `down()`, tạo bảng mới, không đụng bảng cũ.

### API

**Reporter.** `EinvoiceSyncRunReporter` thêm:
- `seq` tăng dần theo lượt.
- `kind`, `trigger`, `startedBy`, truyền từ chỗ khởi tạo hiện có trong `einvoice-gdt-sync.service.ts`, `einvoice-xml-import.service.ts`, `einvoice-original-pdf-batch.service.ts`, `original-pdf-hook.registrar.ts`.

Hook dùng chung `runId` của lượt, nên `seq` phải nối tiếp. Cách làm: một registry `runId → counter` trong bộ nhớ, đặt trong `EinvoiceSyncProgress`, xóa khi lượt `completed`.

**Recorder.** `EinvoiceSyncRunRecorder` mới (`OnModuleInit` subscribe `progress$`):
- Sự kiện đầu của lượt: upsert dòng run.
- Ghi gộp dòng log mỗi 1 giây hoặc 200 dòng, rồi cập nhật run (`current/total/last_*/heartbeat_at`).
- `completed`: chốt `status` và `finished_at`, flush ngay.
- Lỗi ghi DB chỉ log, không làm hỏng lượt đồng bộ.

**Lượt treo.** Lúc khởi động API (`onApplicationBootstrap`), đánh dấu `interrupted` cho các lượt `running` có `heartbeat_at` cũ hơn 2 phút, vì deploy hoặc restart làm mất lượt. Hiện API chạy 1 instance (compose không có `replicas`).

**Dọn dữ liệu.** Job `einvoice-sync-runs-cleanup` (`ScheduledJob`, chạy hằng ngày) xóa lượt cũ hơn 30 ngày; dòng log xóa theo cascade.

**Controller V2.** `@Controller('api/v2/einvoice-sync-finance')`, tách 4 file, mỗi file dưới 300 dòng. Dùng guard chuẩn V2 (`JwtAuthGuard`, `CoreRbacGuard`, `RequirePermissions` + `ErpResource.INVOICES` từ `@/v2/core/rbac-core`). Không import gì từ `src/erp-invoices-core`.

| Route | Quyền | Gọi |
| :-- | :-- | :-- |
| `GET runs?status&kind&direction&page&limit` → `{ items, pagination }` | READ | `EinvoiceSyncRunsQuery` mới |
| `GET runs/:id` | READ | |
| `GET runs/:id/lines?afterSeq&limit` → `{ items, pagination }` | READ | |
| `SSE runs/stream` | READ | `progress$` kèm `seq` |
| `GET portal/config`, `PUT portal/config` | READ / UPDATE | `GdtSessionService` |
| `GET portal/captcha`, `POST portal/login` | UPDATE | `GdtSessionService` |
| `POST portal/sync` `{ direction, dateFrom, dateTo, runId }` | UPDATE | `EinvoiceGdtSyncService.syncRange` + thông báo khi xong (`NotificationsPublisherService` V2, chuyển từ controller V1) |
| `POST portal/xml-refetch` `{ direction, runId }` | UPDATE | `EinvoiceGdtSyncService.bulkDownloadXml` |
| `POST xml-import/:direction` (multipart, 200 tệp, 5MB/tệp, cùng bộ lọc đuôi file) | CREATE hoặc UPDATE | `EinvoiceXmlImportService.importFiles` |
| `POST original-pdf/runs` `{ direction, dateFrom, dateTo, includeFailed, runId }` | UPDATE | `EinvoiceOriginalPdfBatchService.start` (không ghi bảng phiên V1) |
| `POST original-pdf/invoices/:id/download` | UPDATE | `EinvoiceOriginalPdfService.downloadOne` |
| `POST original-pdf/invoices/:id/manual-upload` (≤10MB, đúng PDF) | UPDATE | `uploadManual` |
| `GET original-pdf/invoices/:id/lookup-info` | READ | `getLookupInfo` |

- Lượt cùng chiều đang chạy vẫn trả 409 `INVOICE_SYNC_RUNNING`. Response 409 kèm `runId` của lượt đang giữ khóa (lấy từ bảng runs), để web nối vào lượt đó.
- DTO V2 mới đặt trong `einvoice-sync-finance/dto/`, dùng `direction: 'IN' | 'OUT'` thay cho `type: purchase/sold`. Response DTO không trả entity.
- Route V1 (`erp-invoices-core`) giữ nguyên, trang V1 không đổi.

### Web (module `invoices-finance`, không import V1)

**API.**
- `api/einvoiceSyncFinanceApi.ts` mới, base `/api/v2/einvoice-sync-finance`, thay mọi chỗ gọi `/api/v1` trong `invoiceSyncApi.ts` và `invoiceOriginalPdfApi.ts`.
- Phần xuất ZIP (`bulk-download-selected/files`) tách sang `invoiceFileExportApi.ts`, vẫn gọi V1. Xem mục Ngoài phạm vi.
- DTO trong `api/dtos/einvoiceSyncRun.dto.ts`.

**Provider và state.**
- `components/InvoiceSyncRunsProvider.tsx` gắn ở `InvoiceShapePage`, chạy trong suốt thời gian trang mở:
  - SSE `runs/stream` luôn mở.
  - Query `GET runs?status=running` lúc vào trang, và refetch khi SSE báo một `runId` lạ.
  - Lưu state lượt theo `runId`.
  - Nối log: lấy `runs/:id/lines?afterSeq=` trước, rồi ghép dòng SSE, bỏ trùng theo `seq`.
  - Lượt chuyển `done`/`error` thì `invalidateInvoiceLists`, kể cả khi drawer đang đóng.
- `hooks/useInvoiceSyncRun.ts` (`kind`, `direction`) thay `useInvoiceSyncStream`. Hook trả lượt đang chạy, hoặc lượt anh vừa chạy trong phiên. Có `start`/`fail`/`complete`/`attach(runId)`.
- Helper ghép sự kiện dùng lại `invoiceSyncStream.helper.ts`, thêm bỏ trùng theo `seq`.

**Drawer.**
- `InvoiceSyncDrawerV2.hook.ts` và `InvoiceOriginalPdfSyncDrawer.hook.ts`:
  - Mở drawer mà có lượt cùng loại và chiều đang chạy thì hiện lượt đó, không reset. Khóa nút chạy, kèm dòng "Lượt đang chạy từ HH:mm (người chạy / cron)".
  - Gặp 409 kèm `runId` thì tự nối vào lượt đó.
  - Đóng drawer khi đang chạy: không hỏi xác nhận nữa, hiện toast "Đồng bộ vẫn chạy nền".
- Cả hai file hook giữ dưới 180 dòng; phần nối lượt tách ra `useAttachRunningSync.ts`.

**Header.**
- `InvoiceShapePage.actions.header.tsx` hiện chấm "đang chạy" trên nút Đồng bộ khi provider có lượt `running`.
- Dùng prop sẵn có của action button V2 nếu có. Nếu chưa có thì thêm prop `indicator` ở component shared V2, kèm test và story.

**i18n.** Key `v2.invoicesSync.runs.*` đủ VI và EN.

## Spec

**Phạm vi:** bảng lượt và log; recorder; controller V2 cho đồng bộ Cổng, cấu hình và đăng nhập Cổng, tải lại XML, nhập XML, PDF gốc (lượt và từng HĐ), runs, SSE; chuyển web V2 sang route V2; provider theo dõi lượt; nối lượt ở hai drawer; chấm báo trên header.

**Ngoài phạm vi:**
- Xuất ZIP `bulk-download-selected/files`: còn chạy `ErpInvoicesCoreService` V1, để task riêng chuyển sang V2.
- Màn lịch sử lượt: API đã có `GET runs` nên làm sau được.
- Trang V1.
- Downstream và production.

**Tiêu chí chấp nhận:**
- **AC-1:** Mỗi lượt (tay, cron, hook) có một dòng trong `einvoice_sync_runs_finance`, log đủ và đúng thứ tự trong `einvoice_sync_run_lines_finance`. Lỗi ghi DB không làm hỏng lượt.
- **AC-2:** API khởi động lại khi đang có lượt dở thì lượt đó thành `interrupted`. Dữ liệu cũ hơn 30 ngày được dọn.
- **AC-3:** Controller V2 phục vụ đủ các route trong bảng trên, đúng quyền (thiếu quyền nhận 403), không import `src/erp-invoices-core`. Route V1 vẫn chạy như cũ.
- **AC-4:** Lượt cùng chiều đang chạy trả 409 kèm `runId`.
- **AC-5:** Web V2 (`src/v2/modules/invoices-finance`) không còn gọi `/api/v1` cho đồng bộ, Cổng, nhập XML, PDF gốc, SSE.
- **AC-6:** Đóng drawer khi đang chạy rồi mở lại thì thấy đủ log cũ và log mới tiếp tục chạy. Tải lại trang cũng vậy. Nút chạy bị khóa trong lúc lượt còn chạy.
- **AC-7:** Lượt xong khi drawer đang đóng thì bảng tự làm mới. Nút header báo đang chạy.
- **AC-8:** Lượt cron đang chạy xem được khi mở drawer cùng chiều.

| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 1.1.1, 1.2.1, 2.2.1, 2.2.2 | jest recorder/reporter + smoke 4.1.1 (SQL đếm dòng) |
| AC-2 | 2.2.3 | jest recorder + jest job |
| AC-3 | 2.1.1, 2.3.1–2.3.4 | jest controller + boundary spec + smoke 403 |
| AC-4 | 2.3.2 | jest controller |
| AC-5 | 3.1.1 | vitest api + grep `/api/v1` |
| AC-6 | 3.2.1, 3.2.2, 3.3.1, 3.3.2 | vitest provider/hook + E2E 4.1.2 |
| AC-7 | 3.2.1, 3.3.3 | vitest + E2E |
| AC-8 | 2.2.1, 3.2.1 | smoke cron trigger + E2E |

## ⚠️ User Review Required

- **Migration tạo 2 bảng mới.** Chỉ chạy `migration:run` trên DB master hoặc demo sau `OK`, và báo tên DB trước khi chạy. Production chỉ chạy khi anh yêu cầu.
- **Breaking change cho web V2:** đổi sang route V2. Web và API phải deploy cùng nhau; push API trước rồi mới push web.
- **Xuất ZIP còn gọi V1.** Em đề xuất làm task riêng.

## Rủi ro

- **Ghi log nhiều dòng:** khoảng 4 dòng mỗi HĐ, 1.000 HĐ là 4.000 dòng. Ghi gộp mỗi giây và dọn sau 30 ngày nên chấp nhận được.
- **Lượt không gửi `completed`:** heartbeat cũ hơn 2 phút thì web coi là treo; khởi động API thì đánh dấu `interrupted`.
- **SSE ở cấp trang** giữ kết nối suốt lúc mở trang hóa đơn. Mỗi tab một kết nối, nhẹ, có keep-alive sẵn.
- **Rollback:** revert commit web rồi API; `migration:revert` xóa 2 bảng mới. Bảng cũ không đổi.

## Task Breakdown

**Phase 1: DB**
- [x] 1.1.1 Entity `EinvoiceSyncRunFinance` và `EinvoiceSyncRunLineFinance` (`einvoice-sync-finance/entities/`), đăng ký `TypeOrmModule.forFeature` và `data-source.ts`. Verify: `bunx tsc --noEmit`.
- [x] 1.2.1 Migration `create-einvoice-sync-runs-finance` (up/down, index, unique, FK cascade) kèm spec. Verify: `bunx jest src/migrations/<file>.spec.ts`; `migration:run` trên DB master sau khi báo `current_database()`.

**Phase 2: API**
- [x] 2.1.1 DTO V2: runs query/response, lines, portal sync, xml-refetch, original-pdf run, login, config. Verify: `bunx tsc --noEmit`.
- [x] 2.2.1 Reporter thêm `seq`/`kind`/`trigger`/`startedBy`, sửa 4 chỗ khởi tạo. Verify: `bunx jest einvoice-sync-run-reporter einvoice-gdt-sync einvoice-xml-import einvoice-original-pdf-batch original-pdf-hook`.
- [x] 2.2.2 `EinvoiceSyncRunRecorder` (ghi gộp, upsert run, chốt trạng thái, lỗi DB chỉ log). Verify: `bunx jest einvoice-sync-run-recorder`.
- [x] 2.2.3 Đánh dấu `interrupted` khi khởi động, kèm job `einvoice-sync-runs-cleanup` 30 ngày. Verify: `bunx jest einvoice-sync-run-recorder einvoice-sync-runs-cleanup.job`.
- [x] 2.2.4 `EinvoiceSyncRunsQuery` (list, detail, lines theo `afterSeq`) và tra `runId` đang giữ khóa. Verify: `bunx jest einvoice-sync-runs.query`.
- [x] 2.3.1 `einvoice-sync-runs.controller.ts` (runs, lines, SSE). Verify: `bunx jest einvoice-sync-runs.controller`.
- [x] 2.3.2 `einvoice-sync-portal.controller.ts` (config, captcha, login, sync + thông báo, xml-refetch, 409 kèm `runId`). Verify: `bunx jest einvoice-sync-portal.controller`.
- [x] 2.3.3 `einvoice-sync-xml-import.controller.ts`. Verify: `bunx jest einvoice-sync-xml-import.controller`.
- [x] 2.3.4 `einvoice-sync-original-pdf.controller.ts`, đăng ký 4 controller trong module, cập nhật docstring module. Verify: `bunx jest einvoice-sync-original-pdf.controller einvoice-sync-finance.di v2-legacy-tables-boundary`.

**Phase 3: Web**
- [x] 3.1.1 `einvoiceSyncFinanceApi.ts` + DTO; tách `invoiceFileExportApi.ts`; sửa mutations/queries dùng API mới. Verify: `bunx vitest run einvoiceSyncFinanceApi invoiceFileExportApi useInvoiceSyncMutations useInvoicePortalQueries`.
- [x] 3.2.1 `InvoiceSyncRunsProvider` (SSE trang, runs đang chạy, nối log theo `seq`, invalidate khi xong) + helper bỏ trùng. Verify: `bunx vitest run InvoiceSyncRunsProvider invoiceSyncStream.helper`.
- [x] 3.2.2 `useInvoiceSyncRun` thay `useInvoiceSyncStream` (gỡ file cũ cùng test). Verify: `bunx vitest run useInvoiceSyncRun`.
- [x] 3.3.1 Drawer đồng bộ: nối lượt đang chạy, khóa nút, 409 thì nối lượt, đóng không hỏi kèm toast (`useAttachRunningSync.ts`). Verify: `bunx vitest run InvoiceSyncDrawerV2 useAttachRunningSync`.
- [x] 3.3.2 Drawer PDF gốc: cùng cơ chế. Verify: `bunx vitest run InvoiceOriginalPdfSyncDrawer`.
- [x] 3.3.3 Gắn provider vào `InvoiceShapePage`; chấm "đang chạy" trên nút header (prop `indicator` nếu thiếu, kèm story); locale VI/EN. Verify: `bunx vitest run InvoiceShapePage.actions.header`.

**Phase 4: QC và knowledge**
- [x] 4.1.1 Smoke API trên `erp_demo` (API riêng, cron tắt, báo `current_database()`):
  - đồng bộ 1 ngày → bảng runs/lines đủ dòng;
  - gọi lần 2 → 409 kèm `runId`;
  - user thiếu quyền → 403;
  - `runs/:id/lines?afterSeq` đúng;
  - restart API giữa lượt → `interrupted`.
  - Verify: smoke PASS.
- [x] 4.1.2 E2E mở rộng `e2e/invoices-v2-header-actions.e2e.mjs`: bắt đầu đồng bộ, đóng drawer, thấy chấm header, mở lại thấy log cũ và log mới, tải lại trang vẫn nối được, xong thì bảng làm mới. Verify: E2E PASS.
- [x] 4.1.3 Kiểm cuối: API `type:check`, `bunx jest src/v2/modules/einvoice-sync-finance src/erp-invoices-core`, scanner `--strict`; web `tsc`, `bun run test`, `bun run check:ci`, grep không còn `/api/v1` trong phần đồng bộ của `invoices-finance`. Verify: tất cả PASS.
- [x] 4.1.4 (phát sinh, KINDU-5211) Drawer hiện lượt gần nhất cùng loại và chiều kể cả đã xong; vừa F5 thì `useLatestSyncRun` đọc `GET runs?direction` và nạp log; `reset` (Nhập thêm) ẩn lượt đã xong. Verify: vitest + E2E G6/G7.
- [x] 4.3.1 (phát sinh, KINDU-5212) Sửa finding `/erp-local-changes-audit`: `EinvoiceSyncRunsQuery` nhận recorder bắt buộc (bỏ `@Optional()`), thêm `sync-sse-stream.helper.spec.ts`, web thêm `useInvoiceSyncRunsStore.test.ts`.
- [x] 4.2.1 Knowledge-sync:
  - skill API `einvoice-sync-finance`: bảng, route V2, recorder;
  - skill web `erp-invoice`;
  - skill `erp-e2e-*`;
  - `/sync-agents`;
  - AFFiNE `[ERP] erp-ops-runbook`.
  - Verify: `sync-agents --check` OK.

## Verification end-to-end

1. API dev riêng trỏ `erp_demo` (không dùng chung `dist/` với API 10002 của anh), cron tắt; báo `current_database()` trước khi migrate và smoke.
2. Smoke 4.1.1, rồi SQL chỉ đọc đếm `einvoice_sync_run_lines_finance` theo `run_id`.
3. Web dev trỏ API demo, tài khoản `ai-test-admin`. Trên `/invoices-v2`:
   - Bấm Đồng bộ Bán ra tháng hiện tại → đóng drawer → nút header có chấm.
   - Mở lại thấy log nối tiếp; F5 vẫn nối được.
   - Lượt xong thì bảng tự cập nhật.
   - Thử tương tự với drawer PDF gốc.
4. Commit và push chỉ khi anh yêu cầu: API trước, web sau.

## ⏸️ Session Checkpoint
- **Active Task**: `None` (Phase 4 xong, KINDU-5172 → 5192 và 5211 Done).
- **Kết quả kiểm 2026-12-18**:
  - Smoke `test/smoke/einvoice-sync-runs.smoke.mjs` trên `erp_demo`: ALL PASS; SKIP 403 (`ai-test-tao` có quyền sửa) và PDF (không có HĐ thiếu PDF). Restart API giữa lượt → `interrupted`.
  - E2E `invoices-v2-header-actions` 22/22 PASS (API demo 10992 cron tắt, vite dev 5992, `ai-test-admin`).
  - API: tsc 0; jest einvoice-sync-finance + erp-invoices-core + migration 77 suite / 430 test PASS; scanner `--strict` exit 0.
  - Web: tsc 0, `bun run test` và `check:ci` PASS (chạy lại sau 4.1.4).
- **Chênh lệch so với plan**:
  - Web dùng store zustand `useInvoiceSyncRunsStore` + hook `useInvoiceSyncRunsTracker`, thay cho React context `InvoiceSyncRunsProvider`. Hành vi giữ nguyên.
  - Chấm "đang chạy" ghép qua prop `icon` của `V2SplitButton` (không sửa shared). Core `InvoiceSyncDrawer` thêm prop `runNotice`.
  - API `GET portal/captcha` V2 chỉ trả `content`, `key`.
  - Drawer PDF gốc bỏ ô MST.
  - Nối lượt khi 409 thì bỏ lượt tạm rỗng (`discardEmptyRun`).
  - Recorder giữ lượt đang chạy trong bộ nhớ (`activeRunId`) để 409 trong giây đầu vẫn có `runId`.
  - Sweep heartbeat 5 phút (plan ghi 2 phút lúc khởi động).
- **Còn V1 ở web V2 (ngoài phạm vi)**: xuất ZIP (`invoiceFileExportApi`), xuất Excel (`invoiceExportApi`), `financeInvoiceV2Api` (`V1_BASE_URL`, stats/dashboard).
- **Finding ngoài phạm vi**: nút "Bắt đầu đồng bộ" bấm được khi ô "Từ ngày" trống (API trả 400), `core/invoices/drawers/InvoiceSyncConditions.tsx`.
- **Hành động tiếp theo khi Resume**: đã commit local (API trước, web sau), chưa push. Chờ anh yêu cầu push. ZIP → V2 lên plan riêng.
