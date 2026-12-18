# Chuẩn hóa core đối soát (`reconciliation-core`) và tên gọi; sao kê có bỏ lô và file kết quả (erp-api + erp-web)

Track: N/A (module V2 có sẵn) · Structure: /erp-api-structure (core mới, Phần A tách/đưa lên core) + /erp-ui-structure (đổi tên, folder-per-component) · Plane: tạo sau OK
Consistency Check: đạt (xem cuối plan)

## Context
Đối soát bằng file V2 có hai luồng:
- **A. Sao kê / sổ quỹ**, nằm trong `netoff-flow-finance`.
- **B. Thu chi PDV garage**, nằm trong `cashflow-garage/reconciliation`.

Core API `reconciliation-file-core` hiện chỉ có hợp đồng và hai engine diff. Mọi phần còn lại hai module tự viết riêng: bảng lô, vòng đời trạng thái, lưu file, đọc/ghi workbook, lịch sử, bỏ lô, file kết quả. Hệ quả:
- **Tên lệch nhau.** Bảng `finance_reconciliation_batches` sai rule `<gốc>_<hậu tố>`. File B có tiền tố `garage-recon-`. Class hai luồng không cùng kiểu.
- **Tính năng lệch nhau.** A chưa có bỏ lô và file kết quả.
- **Lịch sử chậm.** Mỗi lần mở lịch sử phải đọc cả jsonb `changes` chỉ để đếm.

Mục tiêu: có một `reconciliation-core` chuẩn. Module nào muốn đối soát bằng file chỉ cần khai báo cột, snapshot, cách đọc số hiện tại và apply/revert nghiệp vụ. Mọi việc khác core lo.

Anh đã chốt:
- Tên core: `reconciliation-core`. Core có base entity nên dùng `-core`, không dùng `-flow-core`.
- Đổi tên bảng A, đồng thời thêm cột đếm.
- A được bật bỏ lô và file kết quả. Drawer review cho A làm ở story sau.
- Ghi rõ rule đặt tên core. Không đổi tên thư mục `debts-core` và `link-override-core`, vì hai tên này đã đúng rule.
- Cấn trừ garage qua netoff-flow là story riêng, plan riêng.

## 🔎 Tiền lệ trên Plane
| Item | State | Giống/khác |
|---|---|---|
| KINDU-4351 `[netoff-flow] 4.1.1 Migration batches, reconciliation-file-core…` | Done | Tạo core và bảng A. Đợt này gộp core đó vào `reconciliation-core` |
| KINDU-5002 `…reconciliation-file-core: ReconCreateRow và diffEntityRows` | Done | Engine thực thể, giữ nguyên logic, chỉ đổi chỗ |
| KINDU-5149, KINDU-5162 (đối chiếu PDV 8, 9) | Done | Bỏ lô và file kết quả của B sẽ đưa lên core |

Quyết định: (c) tạo mới, liên kết `relates_to` với KINDU-4351 và KINDU-5162.
- Plane module mới: `reconciliation-core`.
- Story: `[reconciliation-core] 1. Chuẩn hóa core đối soát và tên gọi; sao kê có bỏ lô và file kết quả`.

## 📝 Spec
**Phạm vi:**
- Core API mới.
- Đưa A và B lên core.
- Đổi tên API và web.
- Migration (đổi tên bảng A, thêm cột đếm, index GIN).
- A có bỏ lô và file kết quả.
- Rule đặt tên core trong skill.

**Ngoài phạm vi:**
- Drawer review cho A.
- Cấn trừ garage qua netoff-flow (Story 2, plan riêng).
- Đổi route, permission, giá trị `FileOwnerType` và `actionType` audit đã lưu.
- Chuyển drawer garage sang module web khác.
- Các skill V1 `garage-bank-reconciliation` và `garage-invoice-reconciliation`.

**Tiêu chí chấp nhận:**
- **AC-1 Core chuẩn.** `src/v2/core/reconciliation-core` gồm:
  - hợp đồng và engine diff (chuyển từ `reconciliation-file-core`, xóa core cũ);
  - `BaseReconciliationBatchEntity` (không gắn `@Entity`);
  - helper workbook: sheet meta chứa mã lô, đọc cột theo tiêu đề, đọc ô, ghi cột "Kết quả", tên file kết quả;
  - các abstract service cho vòng đời lô, file và lịch sử;
  - base owner policy;
  - helper audit.
  
  Core không import module và không chứa tên module.
- **AC-2 Hai module dùng core.** A và B kế thừa core, chỉ còn phần nghiệp vụ riêng. Hành vi hiện tại không đổi: route, quyền, file Excel, mọi spec, smoke và E2E cũ đều pass.
- **AC-3 Tên đúng rule.**
  - Bảng: `reconciliation_batches_finance` và `reconciliation_batches_garage`.
  - File trong cả hai module: `reconciliation-*`.
  - Class: `ReconciliationFinance*` và `ReconciliationGarage*`.
  - Web: `reconciliationFinanceApi`, `reconciliationGarageApi`, các drawer dạng thư mục `reconciliation-{finance,garage}-drawer/`, locale `v2.reconciliationGarage.*`.
- **AC-4 Migration.**
  - Đổi tên bảng A, kèm PK, FK, index.
  - Thêm `change_count` và `applied_count` cho cả hai bảng, backfill từ jsonb.
  - Thêm index GIN trên `reconciliation_batches_garage.case_ids`.
  - Có `down()` đầy đủ.
  - Lịch sử không còn select `changes`.
- **AC-5 A có bỏ lô và file kết quả.**
  - Upload hoặc áp một lô thì các lô chờ cùng file xuất chuyển DISCARDED.
  - Có `POST :batchId/discard` (audit `NETOFF_RECONCILIATION_DISCARD`).
  - Áp xong thì lưu `<tên>-ket-qua.xlsx`. Tải bằng `GET :batchId/file?variant=result`.
  - UI sao kê hiện "Bỏ lô" và "Tải file kết quả", hiện cột "Đã áp / thay đổi".
- **AC-6 Tri thức.**
  - `erp-api-structure` có bảng rule đặt tên core: `-core` có entity, `-flow-core` chỉ điều phối không entity, kiểu lớp cơ sở, `style` manifest.
  - Manifest `link-override-core` có `style: engine`.
  - Đã cập nhật skill module và AFFiNE.

| AC | Task | Verification |
|---|---|---|
| AC-1 | 2.1.1–2.1.4 | jest `src/v2/core/reconciliation-core`, tsc, check boundary core |
| AC-2 | 2.2.1, 2.2.2, 2.3.1, 4.1.1, 4.1.2 | jest hai module, smoke A+B, E2E A+B |
| AC-3 | 2.2.2, 2.3.1, 3.1.1, 3.1.2 | tsc, eslint, `/usr/bin/grep` không còn `garage-recon`/`finance_reconciliation` ngoài migration cũ |
| AC-4 | 1.1.1, 2.1.4 | spec migration, `migration:run` trên `erp_demo`, spec query |
| AC-5 | 2.3.2, 2.3.3, 3.1.3, 4.1.1, 4.1.2 | spec, smoke A mục mới, E2E sao kê |
| AC-6 | 4.2.1 | `validate-agent-system.sh`, `/sync-agents --check` |

## ⚠️ User Review Required
- **Đổi tên bảng A** chạy tự động qua stack migrate khi deploy (pipeline có `migrate.compose.yaml` chạy trước app). Demo sẽ đổi ngay khi push `erp-master`. Greenway và klotus chỉ đổi khi anh yêu cầu sync. Code mới cần bảng mới, nên sync downstream bắt buộc phải đi cùng migration (pipeline đã đảm bảo thứ tự này).
- **Giữ nguyên** các giá trị đã lưu trong DB hoặc log: route, permission, `FileOwnerType.NETOFF_RECONCILIATION` / `GARAGE_CASE_RECONCILIATION`, `actionType` audit (`NETOFF_RECONCILIATION_*` và `RECONCILIATION_*`). Đổi các giá trị này sẽ làm lịch sử bị cắt đôi.
- **Đổi key locale garage** từ `v2.garageCaseReconciliation.*` sang `v2.reconciliationGarage.*`. Không ảnh hưởng dữ liệu.

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart TB
  subgraph core[reconciliation-core]
    C1[contracts + engines diff]
    C2[BaseReconciliationBatchEntity]
    C3[helpers workbook: meta, header map, readCell, result column]
    C4[AbstractReconciliationBatchService: lock, discard, discardSiblings, markApplied, revertRecord]
    C5[AbstractReconciliationFileService: store, read, storeResult, readResult]
    C6[AbstractReconciliationQueryService: history không đọc changes, actor names]
    C7[BaseReconciliationFileOwnerPolicy, reconciliationAudit]
  end
  A[netoff-flow-finance: ReconciliationFinance*] --> core
  B[cashflow-garage/reconciliation: ReconciliationGarage*] --> core
  A -->|apply/revert| N[netoff-flow-core]
  B -->|apply/revert| D[debts-core: recordVoucherWithin]
```

**Hợp đồng module ↔ core (port)**
- `ReconciliationScope<TBatch>`: `entity` (class bảng lô), `ownerType`, `fileName(scope)`, `resultLabels(batch, buffer) → Map<sheet, Map<row,label>>`, `headerRow(sheetName)`.
- Module giữ lại phần riêng:
  - columns, labels, snapshot, rows, changes;
  - data/current;
  - apply/revert nghiệp vụ, chạy bên trong transaction do core mở qua `runInTransaction` của orchestrator tương ứng;
  - controller và DTO riêng, vì route khác nhau.
- Core service không có `@Injectable`. Module kế thừa và khai báo port bằng Clean DI constructor, theo mẫu `AbstractNetoffFlowService`.

**Tận dụng code có sẵn**
- `CoreAuditedEntity` (`@/v2/core/base-core/entities/core-audited.entity`).
- `normalizeCellValue`, `buildImportTemplate`, `parseImportNumber` (`@/v2/core/xlsx-core`).
- `FileOwnerRegistry`, `FileOwnerPolicyPort` (`@/v2/core/file-attachments-core`).
- `FileAttachmentCommandService`, `FileStorageGateway`.
- `AuditLog` (`@/v2/core/audit-core/decorators/audit-log.decorator`).
- Mẫu thực thi bỏ lô và file kết quả đã có: `garage-recon-apply.service.ts`, `garage-recon-file.service.ts`, `garage-recon-result.helper.ts`.

**Migration** `20261218100000-standardize-reconciliation-batches.ts`
- `up()`:
  - `ALTER TABLE finance_reconciliation_batches RENAME TO reconciliation_batches_finance`;
  - đổi tên `PK_…`, `FK_…_parent`, `IDX_…_created`;
  - `ADD COLUMN change_count int NOT NULL DEFAULT 0` và `applied_count int NOT NULL DEFAULT 0` cho cả hai bảng;
  - `UPDATE … SET change_count = jsonb_array_length(changes), applied_count = (SELECT count(*) FROM jsonb_array_elements(changes) e WHERE (e->>'applied')::boolean)`;
  - `CREATE INDEX … USING gin (case_ids)` trên bảng garage.
- `down()`: làm ngược lại theo đúng thứ tự.
- Kèm spec theo mẫu `20261217100000-create-reconciliation-batches-garage.spec.ts`.
- Cập nhật `netoff-partner.sql.ts`, đang JOIN theo tên bảng cũ.

**Bảo mật và đồng thời**
- Giữ nguyên `@RequirePermissions` hiện có. Discard của A dùng quyền ghi giống apply của A.
- `lockBatch` dùng `pessimistic_write` trong transaction, như hiện tại.
- Không thêm đường ghi nghiệp vụ mới: A vẫn đi qua netoff-flow, B vẫn đi qua debts flow.
- Upload giữ giới hạn `RECON_MAX_FILE_BYTES` đang có.

**Rollback**
- Code: revert commit.
- DB: `migration:revert` chạy `down()` (đổi lại tên bảng, xóa cột đếm và index).
- Dữ liệu nghiệp vụ không đổi, vì cột đếm chỉ là dẫn xuất từ `changes`.

## 📋 Task Breakdown

**Phase 1 — DB**
- [ ] **1.1.1** Migration chuẩn hóa bảng lô + spec · Files: `[NEW]` `src/migrations/20261218100000-standardize-reconciliation-batches{,.spec}.ts` · DoD: up/down đúng như mục Migration · Verify: `bunx jest src/migrations/20261218100000-standardize-reconciliation-batches.spec.ts`. Chạy `migration:run` trên `erp_demo` ở bước 4.1.1, sau khi báo `current_database`.

**Phase 2 — API**
- [ ] **2.1.1** Khung `reconciliation-core`:
  - `git mv` contracts và engines từ `reconciliation-file-core`; thêm manifest (`style: orchestrator`, `baseClasses`) và barrel;
  - sửa 12 import; xóa core cũ.
  - Verify: `bunx jest src/v2/core/reconciliation-core`, `bunx tsc --noEmit`.
- [ ] **2.1.2** `BaseReconciliationBatchEntity`, gồm kind, status (có DISCARDED), parentId, fileName, fileAttachmentId, snapshot, changes, changeCount, appliedCount, actorId, appliedAt, dateFrom, dateTo. Kiểu `ReconciliationBatchKind/Status` dùng chung.
  - Verify: tsc, spec entity metadata.
- [ ] **2.1.3** Helper workbook của core:
  - `writeBatchMeta`/`readBatchMeta`, `mapColumnsByHeader`, `readReconCell`;
  - `appendResultColumn`, `reconResultFileName` (khái quát từ B).
  - Kèm spec.
  - Verify: `bunx jest src/v2/core/reconciliation-core/helpers`.
- [ ] **2.1.4** Abstract services của core:
  - `AbstractReconciliationBatchService`: `lock`, `discard`, `discardSiblings`, `markApplied` (ghi `appliedCount`), `createRevertRecord`.
  - `AbstractReconciliationFileService`: `store`, `read`, `storeResult`, `readResult`.
  - `AbstractReconciliationQueryService`: lịch sử select cột đếm, không select `changes`; tên người thao tác.
  - `BaseReconciliationFileOwnerPolicy` (tối đa 2 file).
  - `reconciliationAudit(prefix)`.
  - Spec dùng `in-memory-ledger.testing.ts` nếu hợp, hoặc mock repo.
  - Verify: `bunx jest src/v2/core/reconciliation-core/services`.
- [ ] **2.2.1** B dùng core:
  - entity B extends base;
  - preview, apply, file, query, policy kế thừa core;
  - bỏ code trùng.
  - Verify: `bunx jest src/v2/modules/cashflow-garage/reconciliation`.
- [ ] **2.2.2** B đổi tên (làm máy móc):
  - `git mv` file `garage-recon-*` → `reconciliation-*`;
  - class `GarageRecon*` / `GarageCaseReconciliation*` → `ReconciliationGarage*`;
  - module `ReconciliationGarageModule`;
  - smoke giữ tên file.
  - Verify: jest module, tsc, eslint thư mục.
- [ ] **2.3.1** A dùng core và đổi tên:
  - entity `ReconciliationBatchFinance` trên bảng `reconciliation_batches_finance`;
  - class `ReconciliationFinance*` (controller, facade `ReconciliationFinanceService`);
  - sửa `netoff-partner.sql.ts`.
  - Verify: `bunx jest src/v2/modules/netoff-flow-finance`, tsc.
- [ ] **2.3.2** A bỏ lô:
  - tự bỏ lô chờ khi upload hoặc áp;
  - `POST :batchId/discard`, quyền ghi như apply, audit `NETOFF_RECONCILIATION_DISCARD`;
  - câu 409 thống nhất.
  - Verify: spec apply, upload, controller của A.
- [ ] **2.3.3** A file kết quả:
  - `resultLabels` cho A: Đã áp dụng / Bỏ qua / Lỗi: … / Không đổi, theo `rowNumber` của changes và errors;
  - `storeResult` sau khi áp (lỗi chỉ ghi log);
  - `GET :batchId/file?variant=result`;
  - owner policy 2 file.
  - Verify: spec result labels và facade của A.

**Phase 3 — Web**
- [ ] **3.1.1** Garage đổi tên:
  - `api/caseReconciliationApi.ts` → `reconciliationGarageApi.ts`;
  - `hooks/useGarageCaseReconciliationPort.ts` → `useReconciliationGaragePort.ts`;
  - `drawers/GarageCaseReconciliationDrawer.tsx` → `drawers/reconciliation-garage-drawer/ReconciliationGarageDrawer.tsx` (+ index, test);
  - locale → `reconciliationGarage.locale.ts`, key `v2.reconciliationGarage.*`;
  - sửa `useGarageReconcileLookup.tsx`, `useGarageCasesHeader.tsx`, `garageCasesTab.actions.tsx`, barrel.
  - Verify: `bunx vitest --run src/v2/modules/cases-garage src/v2/app/composition`, tsc.
- [ ] **3.1.2** Finance đổi tên:
  - `cashflowReconciliationApi.ts` → `reconciliationFinanceApi.ts`;
  - `drawers/cashflow-reconciliation-drawer/` → `drawers/reconciliation-finance-drawer/` (`ReconciliationFinanceDrawer`, `useReconciliationFinancePort`).
  - Verify: `bunx vitest --run src/v2/modules/cashflow-vouchers-management`.
- [ ] **3.1.3** Port finance thêm `discard`, `downloadResult`, map `appliedCount`/`hasResultFile`. Test port.
  - Verify: vitest drawer finance, `bunx vitest --run src/v2/core/reconciliation`.

**Phase 4 — QC và giao hàng**
- [ ] **4.1.1** Smoke trên `erp_demo` (báo `current_database` trước), sau `migration:run`:
  - `netoff-reconciliation.smoke.mjs` thêm mục bỏ lô (tự và tay) và file kết quả;
  - `garage-case-reconciliation.smoke.mjs` chạy lại đủ A–H.
- [ ] **4.1.2** E2E (`ai-test-admin`):
  - `cashflow-netoff-v2.e2e.mjs` thêm bước lịch sử: "Đã bỏ", "x/y", tải `*-ket-qua.xlsx`;
  - `garage-case-reconciliation.e2e.mjs` chạy lại.
- [ ] **4.2.1** Tri thức:
  - `erp-api-structure` (`references/v2-module.md`): bảng rule tên core, `-core` và `-flow-core`, lớp cơ sở, `style`;
  - `link-override-core/core.manifest.json` có `style: engine`;
  - skill module: `netoff-flow-finance`, `garage-cashflow` (API), `garage-cases`, `cashflow-vouchers-management` (web), `erp-e2e-*`;
  - `/sync-agents`, `validate-agent-system.sh`;
  - AFFiNE `[ERP] erp-structure-standards` và note f9Lz1ALMQm.
- [ ] **4.2.2** Commit → `pull --rebase` → push `erp-master` cả hai repo, theo dõi CI xanh. Không sync downstream.

## Story 2 (chỉ ghi lại, plan riêng sau khi Story 1 xong)
`[netoff-flow] Phiếu garage cấn vào dòng tiền qua netoff-flow`
- Thêm đích `GARAGE_VOUCHER`, `pool` riêng, vào `netoff-flow-finance`.
- `GarageVoucherManagementLinkService` gọi `executeWithin`.
- Backfill từ `cashflow_management_id`. Có 23 file đang đọc cột này.
- Cần Gate 0 DB, và OK riêng cho từng DB khi backfill.

## Verification tổng (Giai đoạn 5)
- API: `bunx jest src/v2/core/reconciliation-core src/v2/modules/netoff-flow-finance src/v2/modules/cashflow-garage src/migrations/20261218100000*`, tsc, eslint.
- Web: `bunx vitest --run src/v2/core/reconciliation src/v2/modules/cases-garage src/v2/modules/cashflow-vouchers-management src/v2/app/composition`, tsc, eslint.
- Smoke A và B, E2E A và B trên `erp_demo`. CI xanh cả hai repo.
- Kiểm còn sót tên cũ: `/usr/bin/grep -rn "garage-recon\|GarageRecon\|finance_reconciliation_batches\|reconciliation-file-core" src`. Chỉ được phép còn trong migration cũ.

Consistency Check: đạt. Mỗi AC có task và verification. Core không import module. File service không vượt 500 dòng, controller không vượt 300 (B hiện 181, A 170). Web tuân thủ ngưỡng 180/250 và folder-per-component. Thứ tự DB → API → UI → QC.

## ⏸️ Session Checkpoint
- **Active Task**: None
- **Tiến độ**: chưa bắt đầu, chờ OK
- **Resume**: sau OK → tạo Plane (module `reconciliation-core`, Story, 16 task) → 1.1.1
