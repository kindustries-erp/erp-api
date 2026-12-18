# Plan: Sync hóa đơn từ Cổng HĐĐT (GDT) chạy trên V2, mirror ngược về V1

Track: T2 (V2 làm chủ đồng bộ hóa đơn). Repo: `erp/erp-api`, branch `erp-master`. Structure: `/erp-api-structure` (module v2 mới, tách helper khỏi service 1.979 dòng).
Slug lưu bản chốt: `.agents/plans/invoice-gdt-sync-v2/implementation_plan.md`.

## Context

- Hiện chỉ V1 kéo hóa đơn từ GDT: `ErpInvoicesCronService` (13 mốc 09:15–21:15) gọi `InvoicePortalService.syncFromPortal` và ghi `erp_invoices`/`erp_invoice_items`. Nó cũng gắn quan hệ HĐ gốc (`syncRelatedInvoiceStatus`, gốc thành 4 hoặc 5).
- V2 (`finance_invoices`) bắt đầu trống theo plan `v2-standalone-finance-tables` (KINDU-4887..4895). Phase 4 của plan đó (script migrate) chưa làm. Trên `erp_greenway_production`: V1 có 5.080 HĐ và 26.840 dòng hàng, V2 có 0. Có 2.017 phân bổ cấn trừ V2 trỏ vào id của V1.
- Không có cơ chế nào sync V1 → V2: không trigger DB, không job, không script. Vì vậy phần "ngắt sync V1 → V2" chỉ cần ghi nhận, không có gì để gỡ.
- Mục tiêu:
  - V2 là nơi duy nhất kéo hóa đơn từ GDT, gồm cron và các route portal.
  - Ghi vào `finance_*` trước, rồi mirror cùng id về `erp_invoices`/`erp_invoice_items` để các bên V1 còn đọc vẫn chạy: VinFast ledger, garage legacy, màn hình V1.
  - Luồng ghi GDT của V1 tắt hẳn.
- Anh đã chốt ba điểm: gộp script migrate V1 → V2 giữ id; sync ngược đặt ở `invoices-finance/legacy-mirror/` và khai ngoại lệ trong spec ranh giới; phạm vi là cron cộng các route portal của V1 (import XML và tạo/sửa tay V1 để đợt sau).

## Thiết kế

```mermaid
flowchart LR
  CRON[V2 ScheduledJob einvoice-gdt-sync] --> S[EinvoiceGdtSyncService]
  V1R[V1 routes portal/sync, :id/sync-detail, bulk-download-xml] -->|ủy quyền| S
  S --> GDT[(hoadondientu.gdt.gov.vn)]
  S -->|upsert, gắn quan hệ 4/5| F[(finance_invoices / items)]
  S -->|cùng transaction| M[legacy-mirror] --> V1T[(erp_invoices / items)]
  S -->|sau commit| H[Hook registry] --> VF[VinFast catalog/ledger]
  H --> AI[Phân loại AI V1]
```

**Lõi mới `src/v2/core/einvoice-gdt-core/`** chỉ chứa hàm thuần và client HTTP, không có bảng:
- Chuyển nguyên (move, không copy) các helper GDT từ `src/erp-invoices-core/helpers/`: `invoice-gdt`, `gdt-date-window`, `gdt-session`, `gdt-captcha-solver`, `gdt-cron-state`, `invoice-identity`, `portal-detail-merge`, `out-invoice-display` (`classifyInvoiceLine`), `invoice-progress-ref`.
- File cũ ở V1 chỉ còn `export * from '@/v2/core/einvoice-gdt-core'`. Chiều import V1 → V2 được phép.
- `GdtPortalClient`: lấy phần "kéo danh sách theo cửa sổ ngày, chia đôi khi bị 400 hoặc chạm trần 50 trang, tự đăng nhập lại" ra khỏi `syncFromPortal` (dòng 586–783), cùng `fetchRelativeInvoice`, phần tải JSON chi tiết và tải XML. Đầu ra là raw item, client không ghi DB.
- Tái dùng helper V2 đã có: `invoices-finance/helpers/invoice-item-code.helper.ts` (thay `extractStandardItemCode`) và `invoice-metadata.helper.ts`.

**Module mới `src/v2/modules/einvoice-sync-finance/`** (sinh bằng plop `api-module-v2`):
- `EinvoiceGdtSyncService.syncRange({direction, dateFrom, dateTo, actorId?})`, `syncDetail(id)` và `bulkDownloadXml(ids)`.
- Mỗi lượt đọc token/tài khoản từ `company_profile` (đọc qua `company-profile-core`, giữ mã hóa `safeDecrypt`).
- Mỗi HĐ được upsert trong một transaction:
  - Khóa định danh như `buildInvoiceIdentityWhere`, đọc trên `finance_invoices`.
  - Áp chi tiết theo quy tắc của `InvoicePortalDetailApplier`: dòng khớp được cập nhật tại chỗ để giữ id dòng hàng.
  - HĐ có trạng thái 2/3 thì ghi `related_*` rồi đổi HĐ gốc trong `finance_invoices` sang 4/5 (dùng `pickOriginalInvoiceCandidate`).
  - Gọi `LegacyInvoiceMirror.mirror(manager, invoiceIds)` ngay trong transaction đó.
- Chống chạy chồng giữa cron và lệnh tay: `pg_try_advisory_lock` theo hướng IN/OUT. Đang chạy thì trả 409 "đang đồng bộ".
- Có `progress$` (Subject) riêng. SSE `portal/progress` của V1 chuyển sang subscribe Subject này.
- Gán chi nhánh: tách `resolveBranchIdForIn/Out` và `invoice-branch.helper` vào lõi rồi ghi `branch_ids` trên `finance_invoices`; mirror mang giá trị này sang V1.
- File XML: lưu R2 bằng `buildInvoiceR2Key`, đăng ký qua `LegacyFileRegistrarService.registerInvoiceFile`. Service này đã là V2 nên không vướng ranh giới.
- `InvoiceSyncHookRegistry` (export): hook chạy sau commit với `invoiceIds` và `dateFrom/dateTo`. Lỗi của hook chỉ ghi log.

**`invoices-finance/legacy-mirror/legacy-invoice-mirror.ts`** (ngoại lệ duy nhất được ghi bảng V1):
- `INSERT INTO erp_invoices (<cột chung>) SELECT … FROM finance_invoices WHERE id = ANY($1) ON CONFLICT (id) DO UPDATE SET <chỉ cột GDT quản>`. Danh sách cột GDT quản lấy từ `portal-detail-merge` và thêm `tax_invoice_status`, `tax_process_status`, `tax_invoice_type`, `related_*`, `xml_file_key`.
- Các cột ERP tự quản (`category_id`, `notes`, chi nhánh đã có) không bị đè.
- Dòng hàng: upsert theo id, xóa ở V1 những dòng mà V2 đã xóa của cùng HĐ.
- Spec ranh giới thêm `EXCEPTIONS` cho đúng file này (`erp_invoices`, `erp_invoice_items`).

**Cron:**
- V2 có `EinvoiceGdtSyncJob extends ScheduledJob`, `cron = '0 15 9-21 * * *'`. Job chạy khi `isCronEnabled() && isGdtInvoiceCronEnabled()` và không bị `GdtCronStateHelper.isPaused()`. Mỗi lượt kéo IN rồi OUT, lùi `GDT_CRON_LOOKBACK_DAYS` ngày.
- Thông báo (sai mật khẩu, token hết hạn, sync thiếu, sync thành công) chuyển từ `ErpInvoicesCronService` sang job V2, gửi qua `NotificationsPublisherService`.
- Gỡ heartbeat `setInterval` và `autoSyncCurrentMonth` khỏi `ErpInvoicesCronService`. Hàm `resumeAfterPasswordUpdate` giữ lại vì gọi `GdtCronStateHelper` dùng chung.
- Không thêm cờ chọn V1/V2. Rollback bằng revert commit (mục Rollback).

**Phía V1 (chỉ ủy quyền):**
- `InvoicePortalService.syncFromPortal`, `syncDetailFromPortal` và `bulkDownloadXml` gọi sang `EinvoiceGdtSyncService`. Route và DTO giữ nguyên nên erp-web không phải đổi.
- Phần ghi `erp_invoices` trong các hàm này bị xóa (`downloadXmlsInBackground`, `downloadAndSaveXml`, `syncInvoiceDetailFromJson`, `syncRelatedInvoiceStatus`, `downloadXmlOnly`). Service nhỏ đi khoảng 1.000 dòng.
- Login, captcha và token (`portal/login`, `portal/captcha`, `portal/token`) giữ ở V1, vì chỉ ghi `company_profile`.
- `ErpInvoicesCoreModule` import `EinvoiceSyncFinanceModule` và đăng ký hai hook vào registry lúc `onModuleInit`: `VinfastPartsService.syncCatalog/syncLedger` (ledger đọc `erp_invoices`, nên phải chạy sau mirror) và `InvoiceCategoryAutopostService.classifyAndAutoPost` cho HĐ IN.

**Script migrate (Phase 1):** `scripts/migrate-v1-invoices-to-finance.ts`
- Mặc định dry-run. `--apply` mới ghi.
- Nhận file env tường minh, in `current_database()` và dừng chờ xác nhận.
- Copy `erp_invoices`, items, `erp_invoice_adjustment_netoff` sang `finance_*`, giữ id, `ON CONFLICT DO NOTHING`.
- Cuối cùng `VALIDATE CONSTRAINT` FK `cashflow_invoice_links.invoice_id`.
- Script nằm ngoài `src/v2`, nên spec ranh giới không chặn.

## Contract

- Không thêm route V2 công khai ở đợt này. V1 vẫn giữ `POST portal/sync` (body `PortalFetchDto`, response như cũ), `POST :id/sync-detail`, `POST portal/bulk-download-xml` và `SSE portal/progress`.
- Thêm một mã lỗi: khi đang có lượt sync khác, trả 409 `INVOICE_SYNC_RUNNING`.
- Bất biến:
  - Mỗi HĐ có cùng `id` ở `finance_invoices` và `erp_invoices`.
  - Các cột GDT quản ở V1 luôn bằng V2 ngay sau commit.
  - Không lượt sync nào ghi `erp_invoices` mà không đi qua mirror.

## Rủi ro và rollback

- **Lệch giữa V1 và V2:** mirror chạy cùng transaction nên không có trạng thái nửa vời. Script `verify` (Task 4.1.1) so sánh số dòng và checksum các cột GDT quản.
- **V1 vẫn sửa tay hoặc import XML (ngoài phạm vi):** các thay đổi đó không sang V2. Ghi rõ trong báo cáo và Module Skill, xử lý đợt sau.
- **Bù điều chỉnh:** `finance_invoice_adjustments` vẫn chưa có đường tạo trong V2. Migrate chỉ copy 27 cặp hiện có. Lỗi R3 từ lần review trước để đợt sau.
- **Rollback:**
  - Code: revert commit, cron V1 chạy lại như cũ.
  - Dữ liệu: V1 không mất dòng nào, vì mirror chỉ upsert và chỉ xóa dòng hàng mà GDT đã xóa.
  - Migrate: `DELETE FROM finance_*` theo danh sách id ghi trong log của script. Chỉ làm khi chưa có phân bổ mới.

## Bảo mật và đồng thời

- Mật khẩu GDT chỉ giải mã trong bộ nhớ. Log không in token hay cookie.
- Advisory lock theo hướng, cộng `FOR UPDATE` trên HĐ gốc khi đổi sang 4/5.
- Route V1 giữ nguyên `@RequirePermissions` hiện có.

## Task (X.Y.Z)

**Phase 1 — DB/dữ liệu**
- [ ] 1.1.1 `scripts/migrate-v1-invoices-to-finance.ts` + `.sql.ts`: dry-run và apply, giữ id. DoD: dry-run trên `erp_demo` in đúng 3 con số đếm. Verify: `bun scripts/migrate-v1-invoices-to-finance.ts --env .env.demo` (dry-run).
- [ ] 1.1.2 Spec cho mapper và câu SQL của script. Verify: `bunx jest migrate-v1-invoices`.

**Phase 2 — API lõi**
- [ ] 2.1.1 Tạo `v2/core/einvoice-gdt-core`, move helper GDT kèm spec, file cũ re-export. Verify: `bunx jest einvoice-gdt-core gdt-`.
- [ ] 2.1.2 `GdtPortalClient` (kéo danh sách, chia cửa sổ, relogin, chi tiết, quan hệ, XML) kèm spec mock fetch. Verify: `bunx jest gdt-portal-client`.
- [ ] 2.2.1 Plop `einvoice-sync-finance`; `EinvoiceGdtSyncService.syncRange` upsert `finance_*` (theo quy tắc `portal-detail-merge`). Verify: `bunx jest einvoice-gdt-sync.service`.
- [ ] 2.2.2 Gắn quan hệ 2/3 → gốc 4/5 trên `finance_invoices`, kèm spec (trùng số khác năm, không tìm thấy gốc). Verify: `bunx jest einvoice-related`.
- [ ] 2.2.3 `syncDetail`, `bulkDownloadXml`, lưu R2 và registrar, advisory lock. Verify: `bunx jest einvoice-gdt-sync`.
- [ ] 2.3.1 `legacy-mirror/legacy-invoice-mirror.ts` kèm spec, thêm EXCEPTIONS vào `v2-legacy-tables-boundary.spec.ts`. Verify: `bunx jest legacy-invoice-mirror v2-legacy-tables-boundary`.
- [ ] 2.3.2 `InvoiceSyncHookRegistry` kèm spec (lỗi hook không làm hỏng kết quả). Verify: `bunx jest invoice-sync-hook`.
- [ ] 2.4.1 `EinvoiceGdtSyncJob` và thông báo (chuyển từ cron V1). Verify: `bunx jest einvoice-gdt-sync.job`.

**Phase 3 — V1 ủy quyền**
- [ ] 3.1.1 `ErpInvoicesCronService`: gỡ heartbeat, sửa spec. Verify: `bunx jest erp-invoices-cron`.
- [ ] 3.1.2 `InvoicePortalService`: 3 hàm sync ủy quyền V2, xóa code ghi `erp_invoices`, SSE dùng `progress$` của V2. Verify: `bunx jest invoice-portal.service`.
- [ ] 3.1.3 `ErpInvoicesCoreModule` đăng ký hook VinFast và phân loại AI. Verify: `bunx jest erp-invoices-core.module`.

**Phase 4 — QC**
- [ ] 4.1.1 Script `verify-invoice-mirror.ts` (đếm và checksum V1 với V2). Verify: chạy trên `erp_demo`.
- [ ] 4.1.2 Smoke `test/smoke/einvoice-gdt-sync.smoke.mjs` trên `erp_demo`: sync 1 ngày IN và OUT, kiểm tra `finance_invoices` = `erp_invoices` theo id, kiểm tra HĐ gốc 4/5, gọi lại lần hai thì không sinh bản mới. Cần token GDT thật, anh xác nhận trước khi chạy.
- [ ] 4.1.3 `bun run type:check`, `bunx jest src/v2 src/erp-invoices-core`.
- [ ] 4.2.1 Knowledge-sync: skill module `einvoice-sync-finance` (mới), `erp-invoice`, `invoice-netoff`, `netoff-flow-finance` mục 5b, `scheduler-jobs`; chạy `/sync-agents`; ghi tóm tắt lên AFFiNE (nếu chưa có note thì nói rõ).

Plane: tạo Module `[einvoice-sync-v2]` và Cycle tuần này; Story theo Phase; Task theo X.Y.Z. Liên kết KINDU-4887 (tiền lệ `v2-standalone-finance`).

## Verification end-to-end

1. Trên `erp_demo`: chạy migrate dry-run, rồi `--apply`, rồi `verify-invoice-mirror` (0 lệch).
2. Bật `ENABLE_CRON=true` ở local (`bun run start:dev`), gọi tay `POST api/erp-invoices/portal/sync` cho 1 ngày. Xem SSE progress, đếm dòng ở cả hai bảng, chạy lại lần hai để kiểm tra idempotent.
3. Kiểm tra cấn trừ V2: `GET api/v2/netoff-flow-finance/targets/:id/allocations` trả đủ thông tin hóa đơn của phân bổ cũ.
4. Production: chỉ deploy và chạy migrate khi anh yêu cầu riêng (in `current_database()` trước khi ghi).

## 🔎 Tiền lệ trên Plane
- KINDU-4887..4895 (`v2-standalone-finance`): tách bảng `finance_*`, Phase 4 migrate để lại. Plan này làm tiếp Phase 4 và thêm sync GDT V2 (tạo mới, liên kết tiền lệ).

## Plane
- Module `einvoice-sync-v2`, Cycle `Cycle 2026-12-15 (15/12–19/12)`.
- Story: KINDU-5037 (Phase 1), KINDU-5038 (Phase 2), KINDU-5039 (Phase 3), KINDU-5040 (Phase 4).
- Task: 1.1.1 KINDU-5041, 1.1.2 5042, 2.1.1 5043, 2.1.2 5044, 2.2.1 5045, 2.2.2 5046, 2.2.3 5047, 2.3.1 5048, 2.3.2 5049, 2.4.1 5050, 3.1.1 5051, 3.1.2 5052, 3.1.3 5053, 4.1.1 5054, 4.1.2 5055, 4.1.3 5056, 4.2.1 5057.

## ⏸️ Session Checkpoint (2026-12-17 23:10)

- Done: 1.1.1, 1.1.2, 2.1.1–2.4.1, 3.1.1–3.1.3, 4.1.1, 4.1.3, 4.2.1 (Plane KINDU-5041..5057, trừ 5055).
- Còn lại: 4.1.2 smoke `einvoice-gdt-sync` trên `erp_demo`. Cần anh xác nhận vì phải `--apply` migrate trên `erp_demo` trước và dùng token GDT thật.
- Chưa commit/push. Chưa chạy migrate `--apply` ở DB nào.
- Lệch so với plan: module viết tay (plop `api-module-v2` chỉ sinh CRUD); `InvoicePortalDetailApplier` V1 đã gỡ; phần đăng nhập/captcha/token cũng chuyển vào `GdtSessionService` V2 (V1 ủy quyền) vì cron V2 cần relogin mà không được import V1.
- Verify cuối: `bun run type:check` 0 lỗi; `bunx jest src/erp-invoices-core src/v2 src/vinfast-parts --forceExit` 803 suite / 4.949 test PASS.

### Cập nhật 2026-12-17 (4.1.2 xong)
- erp_demo: migrate `--apply` (4.940 HĐ, 25.458 dòng, 27 adjustment; backup `/home/lio/backups/erp_demo/erp_demo-before-einvoice-sync-v2-20261217-231151.dump`).
- Mật khẩu GDT ở demo còn mã hóa bằng khóa production (JWT_SECRET khác) → chép token/tài khoản từ production, mã hóa lại bằng khóa demo (bản cũ: `/home/lio/backups/erp_demo/company_profile-gdt-before-copy.json`).
- Smoke `test/smoke/einvoice-gdt-sync.smoke.mjs` ngày 2026-12-16: PASS toàn bộ (IN 3 HĐ, XML 3/3; OUT 0; 409 đúng; idempotent; sync-detail V1 = V2). Verify mirror: 0 lệch.
- Chưa kiểm sống: gắn HĐ gốc 4/5 (ngày smoke không có HĐ 2/3), chiều OUT có dữ liệu.
- Còn lại: commit/push khi anh yêu cầu; migrate production theo yêu cầu riêng.
