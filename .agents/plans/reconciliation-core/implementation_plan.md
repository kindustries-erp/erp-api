# Story B KINDU-5193 (`reconciliation-core`): phần còn lại sau đối chiếu code 2026-12-21 (erp-api + erp-web)

Track: N/A (module V2 có sẵn) · Structure: /erp-api-structure (đưa phần chung lên `core/engines/reconciliation`) + /erp-ui-structure (đổi tên, folder-per-component)
Consistency Check: đạt (cuối plan) · Hướng dẫn: `HUONG-DAN-DOI-CHIEU-SO-QUY.md` (4.1.3) · Plane: Story KINDU-5193, task KINDU-5194…5210 + 6 task mới

## Context
Đối soát bằng file V2 có hai luồng. **A** là sao kê / sổ quỹ (`netoff-flow-finance`, ghi qua `core/flows/netoff`). **B** là thu chi PDV garage (`cashflow-garage/reconciliation`, ghi qua `core/flows/debts`). Hai module tự viết riêng vòng đời lô, lưu file, workbook và lịch sử. Tên đặt lệch rule. A chưa có bỏ lô và file kết quả. Lịch sử đọc cả jsonb `changes` chỉ để đếm.

Story A (KINDU-5229, commit `a40ee223`) đã làm trước khung core `src/v2/core/engines/reconciliation` (contracts, engine diff, `BaseReconciliationBatchEntity` có `changeCount`/`appliedCount`/`DISCARDED`). Migration đã viết nhưng nằm ở `.agents/plans/reconciliation-core/wip/`. Mọi việc khác chưa làm. Plan này làm nốt phần còn lại.

Anh đã chốt (21/12):
- Làm luôn FlowResult: áp và hoàn tác của A và B trả `FlowResult`, B kế thừa `AbstractFlow`.
- Bắt đầu ngay: dời task sang cycle hiện tại và cycle kế tiếp.

## 🔎 Tiền lệ trên Plane
| Item | State | Quyết định |
|---|---|---|
| KINDU-5193 Story B, 17 task con 5194–5210 | 5195, 5196 Done (đúng code); **5194 Done nhưng migration chưa vào `src/migrations`** | Tiếp tục. 5194 về In Progress; thêm 6 task mới |
| KINDU-5229 Story A (v2-layers) | Done | `relates_to` có sẵn. Plan v2-layers dòng 98: endpoint đối chiếu dùng FlowResult ở Story B |
| KINDU-5149, 5162 (đối chiếu PDV) | Done | Mẫu bỏ lô và file kết quả của B, đưa lên core |

## 📝 Spec
**Phạm vi:** helper, service và port của core; A và B dùng core; đổi tên API và web; migration; A có bỏ lô và file kết quả; áp/hoàn tác trả FlowResult; hướng dẫn có hình; tri thức.
**Ngoài phạm vi:** drawer review cho A; cấn trừ garage qua netoff (Story 2); đổi route, permission, `FileOwnerType`, `actionType` audit đã lưu; skill V1.

**Tiêu chí chấp nhận**
- **AC-1** Core `engines/reconciliation` có helper workbook, lifecycle lô, file service qua port, query lịch sử, base owner policy, helper audit. Core chỉ import `platform`/`engines` (spec `v2-layer-boundary` pass), không chứa tên module.
- **AC-2** A và B kế thừa core, bỏ code trùng. Route, quyền, file Excel không đổi. Spec, smoke và E2E cũ pass.
- **AC-3** Tên đúng rule: bảng `reconciliation_batches_{finance,garage}`, file `reconciliation-*`, class `ReconciliationFinance*`/`ReconciliationGarage*`, web `reconciliation{Finance,Garage}Api`, drawer `reconciliation-{finance,garage}-drawer/`, locale `v2.reconciliationGarage.*`.
- **AC-4** Migration đổi tên bảng A (PK/FK/index), thêm cột đếm cho hai bảng có backfill, GIN `case_ids`, `down()` đủ. Lịch sử không select `changes`.
- **AC-5** A: upload hoặc áp thì lô chờ cùng file xuất thành `DISCARDED`; có `POST :batchId/discard`; áp xong lưu `<tên>-ket-qua.xlsx`, tải bằng `GET :batchId/file?variant=result`; UI có "Bỏ lô", "Tải file kết quả", cột "Đã áp / thay đổi".
- **AC-6** Áp/hoàn tác A và B trả `FlowResult`; web đọc qua `flowRequest`, lỗi hiện bằng `V2FlowIssues`.
- **AC-7** Module Skill, `v2-module.md` mục 0c, AFFiNE cập nhật; có hướng dẫn có hình cho thao tác mới.

| AC | Task | Verification |
|---|---|---|
| AC-1 | 2.1.3–2.1.6 | jest `src/v2/core/engines/reconciliation`, `src/v2/v2-layer-boundary.spec.ts` |
| AC-2 | 2.2.1, 2.2.2, 2.3.1, 4.1.1, 4.1.2 | jest 2 module, smoke A+B, E2E A+B |
| AC-3 | 2.2.2, 2.3.1, 3.1.1, 3.1.2 | tsc, `/usr/bin/grep` tên cũ |
| AC-4 | 1.1.1, 2.1.6, 4.1.1 | spec migration, `migration:run` `erp_demo`, spec query |
| AC-5 | 2.3.2, 2.3.3, 3.1.3, 4.1.1, 4.1.2 | spec, smoke A mục mới, E2E sao kê |
| AC-6 | 2.2.3, 2.3.4, 3.1.4, 4.1.2 | spec apply, vitest port, E2E |
| AC-7 | 4.1.3, 4.2.1 | `validate-agent-system.sh`, `/sync-agents --check` |

## 💡 Giải thích dễ hiểu
- **Hiện tại:** kế toán tải file đối chiếu sổ quỹ, sửa 3 dòng, tải lên lần 1. Thấy sai, sửa lại, tải lên lần 2. Lịch sử có **hai lô "Chưa áp dụng"** cho cùng một file, và áp nhầm lô 1 vẫn được. Áp xong không có file nào cho biết dòng nào đã áp, dòng nào bị bỏ qua. Garage thì đã có cả hai thứ này (xem `overview.md`, ảnh lịch sử A và B).
- **Sau khi làm:** tải lên lần 2 thì lô 1 tự thành **"Đã bỏ"**. Áp lô 2 xong, lịch sử hiện `3/3` và nút **"Tải file kết quả"**. File `doi-chieu-sua-ket-qua.xlsx` có thêm cột "Kết quả" ghi "Đã áp dụng" / "Bỏ qua" / "Lỗi: …" / "Không đổi" cho từng dòng. Nếu một dòng tiền bị người khác sửa giữa lúc xem và lúc áp, màn hình hiện lỗi theo `FlowResult` (danh sách lỗi có mã), không còn câu 409 chung chung.
- **Hình:** ảnh hiện tại ở `.agents/plans/reconciliation-core/assets/` (`A-sao-ke-lich-su.png`, `B-garage-lich-su.png`). Vị trí mới ở lịch sử A:
```
| # | Thời điểm | Loại   | Trạng thái | Đã áp / TĐ | Người làm | File            | ⋯ |
| 1 | 07:32     | Upload | Đã áp dụng | 3/3        | ai-test…  | doi-chieu-…xlsx | [Tải file kết quả] [Hoàn tác] |
| 2 | 07:20     | Upload | Đã bỏ      | 0/3        | ai-test…  | doi-chieu-…xlsx |   |
| 3 | 07:18     | Upload | Chưa áp    | 0/2        | ai-test…  | …               | [Bỏ lô] |
```

## ⚠️ User Review Required
- **Đổi tên bảng A** chạy tự động qua stack migrate khi push `erp-master` (demo đổi ngay). Greenway và klotus chỉ đổi khi anh yêu cầu sync.
- **Breaking contract web:** apply/revert của A và B trả `FlowResult` thay cho object cũ. Web sửa cùng đợt (3.1.4), push hai repo liền nhau.
- Giữ nguyên route, permission, `FileOwnerType.NETOFF_RECONCILIATION`/`GARAGE_CASE_RECONCILIATION`, `actionType` audit (`NETOFF_RECONCILIATION_*`, `RECONCILIATION_*`).

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart TB
  subgraph core[core/engines/reconciliation — chỉ import platform, engines]
    H[helpers/reconciliation-workbook.helper<br/>meta lô, cột Kết quả, tên file kết quả]
    L[AbstractReconciliationBatchService<br/>lock, discard, discardSiblings, markApplied, markReverted, createRevert]
    F[AbstractReconciliationFileService<br/>store, storeOrDiscard, read, storeResult, readResult]
    P[[ReconciliationAttachmentPort]]
    Q[AbstractReconciliationQueryService<br/>history chọn change_count/applied_count]
    O[BaseReconciliationFileOwnerPolicy, reconciliationAudit]
    F --> P
  end
  AD[file-attachments-management<br/>ReconciliationAttachmentAdapter] -. cài .-> P
  A[A: ReconciliationFinance* — ApplyService extends AbstractFlow] --> core
  B[B: ReconciliationGarage* — ApplyService extends AbstractFlow] --> core
  A -->|applyWithin| N[core/flows/netoff]
  B -->|recordVoucherWithin| D[core/flows/debts]
```

**Ràng buộc tầng:** `engines` không được import `flows`. Vì vậy phần lệnh (`AbstractFlow`, `FlowResult`) nằm ở service apply của từng module. Core chỉ cung cấp thao tác lô nhận `EntityManager` của transaction đang chạy.

**Hợp đồng core** (không `@Injectable`, module kế thừa và truyền entity class qua constructor, mẫu `AbstractNetoffFlowService`):
- `AbstractReconciliationBatchService<T extends BaseReconciliationBatchEntity>`:
  - `lock(manager, id, 'PREVIEWED'|'APPLIED')` dùng `pessimistic_write`, câu 409 thống nhất;
  - `discard(manager, id)`;
  - `discardSiblings(manager, batch)`;
  - `markApplied(manager, batch, all, wanted)`: ghi `applied`, `changeCount`, `appliedCount`, `appliedAt`;
  - `markReverted`;
  - `createRevert(manager, batch, changes, actorId, scope: Partial<T>)`;
  - `withCounts(changes)` dùng khi tạo lô upload.
- `ReconciliationAttachmentPort`: `upload({ownerType, ownerId, fileName, buffer, userId})`, `find({ownerType, ownerId, id?|fileName?})`, `download(fileKey)`. Adapter gói `FileAttachmentCommandService`, `FileStorageGateway` và repo `FileAttachment`.
- `AbstractReconciliationFileService<T>(ownerType, port, batchesRepo)`: `storeResult(batch, build)` nhận hàm module dựng buffer (A từ `resultLabels`, B từ `buildGarageReconReview`).
- `AbstractReconciliationQueryService<T>`: `require`, `page(qb)` với cột nền, `toItem` (có `hasResultFile`), `actorNames` là abstract method; module cài bằng repo `UsersManagement`.

**Tận dụng:** `engines/xlsx` (`header-locator.helper`, `cell-value.helper`); `FileOwnerPolicyPort`, `FileOwnerRegistry` (`platform/file-attachments`); `AbstractFlow`, `FlowResult`, `issue` (`flows/base`). Mẫu đã chạy: `garage-recon-apply.service.ts` (discard, siblings), `garage-recon-file.service.ts` (storeResult, readResult), `garage-recon-result.helper.ts`. Web: `shared/api/flowResult.ts` (`flowRequest`, `readFlowIssues`), `V2FlowIssues`, core web `src/v2/core/reconciliation` (đã có `discard?`, `downloadResult?`, `hasResultFile?`).

**Migration:** chuyển `wip/20261218100000-standardize-reconciliation-batches{,.spec}.ts.wip` thành `src/migrations/<ts mới hơn 20261221100000>-standardize-reconciliation-batches{,.spec}.ts`, kiểm lại migration cuối lúc làm. Nội dung giữ nguyên (đã có up/down, `IF EXISTS`).

**Bảo mật & đồng thời**
- [x] Giữ `@RequireAnyPermissions` hiện có. Discard của A dùng `any(ErpAction.UPDATE)` như apply, audit `NETOFF_RECONCILIATION_DISCARD`.
- [x] `variant` validate bằng DTO `@IsIn(['original','result'])`.
- [x] `lock` dùng `pessimistic_write` trong transaction của `AbstractFlow.run`.
- [x] Không thêm đường ghi nghiệp vụ mới. Upload giữ `RECON_MAX_FILE_BYTES`.

**Rollback:** code thì revert commit hai repo. DB thì `migration:revert` (đổi lại tên bảng, xóa cột đếm và GIN). Cột đếm là dẫn xuất, không mất dữ liệu nghiệp vụ.

## 📋 Task Breakdown (Plane `[reconciliation-core] X.Y.Z`)

**0. Plane (xong 21/12):** Story KINDU-5193 In Progress. Task mới: 2.1.5 = KINDU-5714, 2.1.6 = KINDU-5715, 2.2.3 = KINDU-5716, 2.3.4 = KINDU-5717, 3.1.4 = KINDU-5718, 4.1.3 = KINDU-5719. Cycle `1822c82c` (20–26/12): 5194, 5197, 5198, 5714, 5715, 5199, 5200, 5716. Cycle `1285ea3b` (28/12–02/01): còn lại.

*Kế hoạch bước 0 ban đầu:*
- KINDU-5194 → In Progress.
- Tạo 6 task mới (2.1.5, 2.1.6, 2.2.3, 2.3.4, 3.1.4, 4.1.3).
- Dời task: Phase 1–2.1 vào cycle hiện tại `1822c82c` (21–26/12); còn lại vào cycle `1285ea3b` (28/12–02/01); QC dư thì cycle `70271246` (12–16/01). Ngày task nằm trong cycle.

**Phase 1 — DB**
- [x] **1.1.1** (KINDU-5194) Migration từ `wip/` vào `src/migrations`, đổi timestamp. DoD: spec pass, `wip/` xóa. Verify: `bunx jest src/migrations/<ts>-standardize-reconciliation-batches.spec.ts`.

**Phase 2 — API**
- [x] **2.1.3** (5197) `[NEW] core/engines/reconciliation/helpers/reconciliation-workbook.helper{,.spec}.ts`:
  - `RECONCILIATION_META_SHEET`, `writeBatchMeta`, `readBatchMeta`;
  - `appendResultColumn(buffer, sheet, headerRow, labels)`, `reconciliationResultFileName`.
  - Verify: `bunx jest src/v2/core/engines/reconciliation/helpers`.
- [x] **2.1.4** (5198) `[NEW] services/abstract-reconciliation-batch.service{,.spec}.ts`, theo hợp đồng ở trên. Verify: `bunx jest src/v2/core/engines/reconciliation/services/abstract-reconciliation-batch`.
- [x] **2.1.5** *(mới)* `[NEW] contracts/reconciliation-attachment.port.ts`, `services/abstract-reconciliation-file.service{,.spec}.ts`, và adapter `[NEW] file-attachments-management/adapters/reconciliation-attachment.adapter.ts` (export ở module). Verify: jest file service và DI spec `file-attachments-management.module.di.spec.ts`.
- [x] **2.1.6** *(mới)* `[NEW] services/abstract-reconciliation-query.service{,.spec}.ts`, `helpers/base-reconciliation-file-owner.policy.ts`, `helpers/reconciliation-audit.helper.ts`; cập nhật barrel. DoD: history không select `changes`. Verify: jest thư mục core, `bunx jest src/v2/v2-layer-boundary.spec.ts`.
- [x] **2.2.1** (5199) B dùng core:
  - `ReconciliationBatchGarage extends BaseReconciliationBatchEntity`;
  - lifecycle, file, query, policy của B kế thừa core; preview ghi `changeCount`;
  - bỏ kiểu `GarageReconBatch*` trùng.
  - Verify: `bunx jest src/v2/modules/cashflow-garage/reconciliation`.
- [x] **2.2.2** (5200) B đổi tên 45 file `garage-recon-*`/`garage-case-reconciliation.*` → `reconciliation-*` bằng `git mv`; class → `ReconciliationGarage*`; module `ReconciliationGarageModule`. Verify: jest thư mục, `bunx tsc --noEmit`.
- [x] **2.2.3** *(mới)* B apply kế thừa `AbstractFlow<DebtFlowEvent>` theo mẫu `ReconciliationApplyService` của A: ghi phiếu qua `recordVoucherWithin` trong context, apply/revert/discard trả `FlowResult`, lỗi tươi (assertFresh) thành `issues`. Verify: `bunx jest …/reconciliation-apply` (integration spec có sẵn).
- [x] **2.3.1** (5201) A dùng core:
  - entity `ReconciliationBatchFinance` trên `reconciliation_batches_finance`, kế thừa base;
  - class `ReconciliationFinance*` (facade `ReconciliationFinanceService`);
  - sửa `netoff-partner.sql.ts:101`.
  - Verify: `bunx jest src/v2/modules/netoff-flow-finance`.
- [x] **2.3.2** (5202) A bỏ lô: upload/áp gọi `discardSiblings`; `POST :batchId/discard`. Verify: spec controller + apply + upload của A.
- [x] **2.3.3** (5203) A file kết quả:
  - `resultLabels` theo `rowNumber` của changes và errors;
  - `storeResult` sau commit (lỗi chỉ ghi log);
  - `GET :batchId/file?variant=result`; policy 2 file.
  - Verify: spec labels, file, controller.
- [x] **2.3.4** *(mới)* A apply/revert trả nguyên `FlowResult` (hiện chỉ trả `data`). Verify: spec apply A.

**Phase 3 — Web**
- [x] **3.1.1** (5204) Garage đổi tên:
  - `caseReconciliationApi` → `reconciliationGarageApi`;
  - `useGarageCaseReconciliationPort` → `useReconciliationGaragePort`;
  - `GarageCaseReconciliationDrawer` → `drawers/reconciliation-garage-drawer/`;
  - locale `v2.reconciliationGarage.*` (7 file dùng key).
  - Verify: `bunx vitest --run src/v2/modules/cases-garage src/v2/app/composition`.
- [x] **3.1.2** (5205) Sao kê đổi tên: `cashflowReconciliationApi` → `reconciliationFinanceApi`; `cashflow-reconciliation-drawer/` → `reconciliation-finance-drawer/`. Verify: vitest `cashflow-vouchers-management`.
- [x] **3.1.3** (5206) Port sao kê thêm `discard`, `downloadResult`, map `appliedCount`/`hasResultFile`. Verify: vitest port và drawer.
- [x] **3.1.4** *(mới)* Hai port gọi apply/revert/discard qua `flowRequest`, hiện lỗi `V2FlowIssues` trong panel. Verify: vitest port và `src/v2/core/reconciliation`.

**Phase 4 — QC & giao hàng**
- [x] **4.1.1** (5207) Trên `erp_demo` (báo `current_database` trước): `migration:run`; smoke `netoff-reconciliation` thêm bỏ lô (tự và tay) và file kết quả; `garage-case-reconciliation` chạy đủ A–H.
- [x] **4.1.2** (5208) E2E `ai-test-*`: `cashflow-netoff-v2` thêm lịch sử "Đã bỏ", "x/y", tải `*-ket-qua.xlsx`, lỗi FlowResult; `garage-case-reconciliation` chạy lại.
- [x] **4.1.3** *(mới)* `HUONG-DAN-DOI-CHIEU-SO-QUY.md`: ảnh từ E2E đã PASS, theo `erp-web/.agents/skills/erp-e2e-playwright/references/user-guide.md`.
- [x] **4.2.1** (5209) Tri thức:
  - `v2-module.md` mục 0c nhắc `engines/reconciliation` và lớp cơ sở;
  - skill module `netoff-flow-finance`, `garage-cashflow` (API), `garage-cases`, `cashflow-vouchers-management` (web), `erp-e2e-*`;
  - `/sync-agents`, `validate-agent-system.sh`;
  - AFFiNE `[ERP] erp-structure-standards`;
  - cập nhật `overview.md` và `implementation_plan.md` trong thư mục plan.
- [x] **4.2.2** (5210) Commit → `pull --rebase` → push `erp-master` erp-api rồi erp-web, theo dõi CI xanh. Không sync downstream. Story → Done.

## Verification tổng
- API: `bunx jest src/v2/core/engines/reconciliation src/v2/modules/netoff-flow-finance src/v2/modules/cashflow-garage src/v2/modules/file-attachments-management src/v2/v2-layer-boundary.spec.ts src/migrations/*standardize-reconciliation*`, tsc, eslint.
- Web: `bunx vitest --run src/v2/core/reconciliation src/v2/modules/cases-garage src/v2/modules/cashflow-vouchers-management src/v2/app/composition`, tsc, eslint.
- Smoke và E2E A+B trên `erp_demo`; CI xanh hai repo.
- Còn sót tên cũ: `/usr/bin/grep -rn "garage-recon\|GarageRecon\|finance_reconciliation_batches\|garageCaseReconciliation" src` chỉ còn trong migration cũ.

Consistency Check: đạt. AC-1…7 đều có task và verification. Core không import `flows` hay module (spec boundary chặn). Service dưới 500 dòng (B apply 347), controller dưới 300. Web theo 180/250 và folder-per-component. Thứ tự DB → API → UI → QC.

## ⏸️ Session Checkpoint (2026-12-21)
- **Active Task**: None. Story xong 2026-12-21: push `33077df8` (api), `2e967311` (web), CI xanh; migration chạy trên `erp_demo`; smoke A+B ALL PASS; E2E sao kê 32/32, garage 18/18; hướng dẫn `erp-web/e2e/.artifacts/doi-chieu-so-quy-guide/` (gitignore); tri thức 4.2.1 xong (skill, v2-module 0c, AFFiNE). Chưa sync greenway/klotus.
- **Tiến độ API (Phase 1–2 xong)**:
  - 1.1.1 migration `20261221120000-standardize-reconciliation-batches`.
  - 2.1.3–2.1.6 core; adapter `reconciliation-attachment.adapter.ts`.
  - 2.2.1–2.2.3 B: kế thừa core, đổi tên `reconciliation-garage-*`/`ReconciliationGarage*`, `AbstractFlow<DebtFlowEvent>`, issue `RECONCILIATION_STALE`. `CashflowGarageModule` export thêm `GarageDebtsFlowEventsService`, `FlowIdempotencyStore`.
  - 2.3.1 A: entity `ReconciliationBatchFinance` (`reconciliation_batches_finance`) kế thừa base; file `reconciliation-finance-*`, class `ReconciliationFinance*`, facade `ReconciliationFinanceService`; `ReconciliationFinanceBatchService`; file/query/policy kế thừa core; `netoff-partner.sql.ts` trỏ bảng mới; xóa `reconciliation-finance.mapper`. Helper kiểu `Recon*` giữ tên.
  - 2.3.2 A: upload và áp gọi `discardSiblings`; `POST :batchId/discard` (`any(UPDATE)`, audit `NETOFF_RECONCILIATION_DISCARD`).
  - 2.3.3 A: `helpers/reconciliation-finance-result.helper.ts` (`reconResultLabels`, `buildReconResultWorkbook`); facade `storeResult` sau áp (lỗi chỉ log); `GET :batchId/file?variant=result` (`FileReconciliationDto` `@IsIn`); policy 2 file.
  - 2.3.4 A: apply/revert/discard trả `FlowResult`; số liệu đổi thành issue `RECONCILIATION_STALE` (400, trước 409).
  - Smoke A (`netoff-reconciliation.smoke.mjs`) thêm F1/F2 bỏ lô, D file kết quả, đọc `FlowResult`; smoke B đọc `FlowResult`. Chưa chạy (4.1.1).
  - Jest core + 2 module + file-attachments + boundary + migrations: 395 suite / 2292 test pass; tsc, eslint sạch.
- **Audit 4.2.0** (KINDU-5722, Done): thêm spec `reconciliation-attachment.adapter`, spec `reconciliation-finance-result.helper`, `ReconciliationGarageDrawer.stories.tsx`. code-review: không có lỗi mức Cao; Thấp: client `flowRequest` tự gửi lại khi 502–504 mà route đối chiếu chưa nhận khóa idempotency, nên lần gửi lại sau khi đã áp sẽ trả 409; migration `RENAME CONSTRAINT` không có `IF EXISTS` (đã kiểm tên trên `erp_demo` khớp).
- **Còn lại**: 4.1.1–4.1.3 sau deploy demo; 4.2.1 tri thức.
- **Git**: commit + push erp-master (erp-api rồi erp-web).
- **Web cần theo** (3.1.x): apply/revert/discard của A và B trả `FlowResult` (`data` bọc trong), lỗi stale là 400 kèm `issues`; A có `discard`, `file?variant=result`, history có `appliedCount`/`hasResultFile`.
- **Web (Phase 3 xong, chưa commit)**:
  - 3.1.1 garage: `api/reconciliationGarageApi.ts`, `hooks/useReconciliationGaragePort.ts`, `drawers/reconciliation-garage-drawer/ReconciliationGarageDrawer.tsx`, `reconciliationGarage.locale.ts`, key `v2.reconciliationGarage.*`.
  - 3.1.2 sao kê: `api/reconciliationFinanceApi.ts`, `drawers/reconciliation-finance-drawer/` (`ReconciliationFinanceDrawer`, `useReconciliationFinancePort`).
  - 3.1.3 port sao kê có `discard`, `downloadResult` (`reconciliationResultFileName`).
  - 3.1.4 apply/revert/discard của hai port gọi `flowRequest`; panel core hiện `V2FlowIssues` qua `ReconciliationPanel.feedback.ts` (hook panel còn 174 dòng).
  - Vitest core/reconciliation + cases-garage + cashflow-vouchers-management + app/composition: 128 file / 507 test pass; tsc, eslint sạch.
- **Resume**: 4.1.1. DB `erp_demo` (đã kiểm `current_database`), bảng cũ `finance_reconciliation_batches` còn, migration `20261221120000` chưa chạy. Chạy migration trước khi push thì app demo đang chạy (code cũ) lỗi phần đối chiếu sao kê và lịch sử cấn trừ dòng tiền tới khi deploy bản mới.
