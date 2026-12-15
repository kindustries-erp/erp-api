# V2 làm chủ cấn trừ + sao kê + hạch toán: đóng băng V1 rồi gỡ cầu (erp-api)

Track: T2 (V2 đã có, chỉ gỡ phụ thuộc V1)
Structure: /erp-api-structure (Phần A nếu có file vượt ngưỡng)
Consistency Check: đạt (bảng truy vết cuối file). Còn 2 mục cần anh chốt ở "Open Questions".
Plane: KINDU-4823 (Story), Task con KINDU-4824…4850, module `cashflow-vouchers`, cycle "Cycle 2026-12-15 (15/12–19/12)".

## Context
Plan `netoff-flow-v2` trước đây chốt "sổ riêng + soi hai chiều với V1 + migrate dần". Anh muốn V2 độc lập hẳn V1. Em đề xuất và anh đã chọn hướng **đóng băng V1 rồi gỡ cầu**, thay vì chạy song song:
- Mỗi nghiệp vụ chỉ một bên được ghi. V1 vẫn xem được, nhưng đường ghi cấn trừ và nhập sao kê trả 409 (cùng cách đã chặn bút toán V1 ngày 2026-12-14, `accounting-core/helpers/legacy-posting.helper.ts`).
- Chốt số liệu **một lần** bằng script có sẵn `scripts/reconcile-netoff-ledger.ts` để V2 không mất cặp cấn nào, rồi mới xóa cầu.
- Hóa đơn giữ chung bảng `erp_invoices`; garage-KGara chưa xóa code. Hai việc đó hoãn (mục "Hoãn").

Hiện trạng đo được: 10 file SQL V2 đọc `erp_invoice_voucher_netoff`; cầu `legacy-netoff-bridge.adapter.ts` hai chiều; nguồn cấn trừ chặn nếu dòng tiền "chưa đồng bộ sang sổ giao dịch cũ"; hạch toán dòng tiền đọc cấn trừ từ bảng V1; mirror V2→V1 và projector V1→V2 ở `cashflow-vouchers-management/legacy/`; phiếu garage còn hai cột id V1.

## So với ý tưởng "đọc hết dữ liệu rồi mới tính"
Cơ chế hiện tại đã có đúng hình dạng đó (khóa → nạp → hàm thuần `evaluateNetoff` → ghi → trả kết quả). Cổng nạp snapshot một lần chỉ là refactor cho gọn, không cần để tách V1, nên **hoãn** sang đợt sau. Không nên đọc trước rồi mới khóa, vì giữa hai bước có người cấn chen vào thì số dư sai; phải đọc sau khi khóa như hiện tại.

## Hoãn (không làm đợt này, có điều kiện quay lại)
- **Tách bảng hóa đơn** (`finance_invoices`): không làm. Hóa đơn là dữ liệu gốc từ thuế; phần cần độc lập là trạng thái cấn, đã nằm ở sổ V2. Tách bảng cần 31 file, đường nhập mới, sao dữ liệu mà không thêm độc lập thật. Khi tắt V1 hẳn, bảng tự thuộc về V2. `erp_invoice_adjustment_netoff` (bù điều chỉnh) vẫn là bảng dùng chung.
- **Cắt KGara khỏi garage V2** (`cases-garage/legacy-source`, ~100 file): không xóa code. Đợt này chỉ đổi hai JOIN sang bảng V2 (Task 2.4.5). Việc tắt job sync và xóa `legacy-source` lập plan riêng khi V2 đã tạo được hồ sơ garage. Chốt 2026-12-03 ("V1 chỉ sync KGara → V2") sẽ cập nhật khi đó.
- **Snapshot một lần nạp** (`NetoffContextPort`): hoãn như trên.

## Spec
- **Mục tiêu**: lõi cấn trừ, hạch toán và dòng tiền V2 chỉ đọc/ghi bảng V2; V1 không còn ghi cấn trừ hay nhập sao kê; trong code V2 không còn tên `erp_invoice_voucher_netoff`, `erp_bank_transactions`, `erp_bank_transaction_id`, `erp_cash_voucher_id`.
- **Phạm vi**: `core/netoff-flow-core`, `modules/netoff-flow-finance`, `cashflow-links-flow-finance` (SQL), `cashflow-vouchers-management` (SQL, mirror, projector, import), `posting-flow-finance`, `invoices-finance` (helper cấn trừ), `cashflow-garage` (id V1), `cases-garage/legacy-source/legacy-case.reader.ts`, chặn ghi ở các route V1 liệt kê dưới đây, spec chặn tái phạm, skill module.
- **Ngoài phạm vi**: các mục "Hoãn"; web (đã grep `erp-web/src`, không dùng `legacySynced`).
- **Hệ quả đã chấp nhận**: V1 chỉ xem; dòng sao kê mới nhập sau mốc đóng băng chỉ có ở V2; khung chi tiết hồ sơ garage hiện trống phần ngân hàng cho sao kê chỉ có ở V1.

### Tiêu chí chấp nhận
- `AC-1`: không còn `NetoffBridgePort`, `legacy-netoff-bridge.adapter.ts`, `legacySynced`; lệnh cấn trừ không chạm bảng V1.
- `AC-2`: mọi SQL V2 về "đã cấn/còn phải cấn" dùng `finance_netoff_allocations` (dòng còn hiệu lực).
- `AC-3`: nguồn cấn trừ không còn điều kiện "phải có bản sao V1".
- `AC-4`: bút toán dòng tiền lấy `settlements` từ sổ V2; đổi cấn trừ vẫn dựng lại bút toán chờ duyệt, bút toán đã ghi sổ chỉ đánh dấu `isStale`.
- `AC-5`: các route ghi V1 trong bảng "Đóng băng" trả 409; route đọc và trang V1 vẫn chạy.
- `AC-6`: không còn mirror V2→V1, projector V1→V2; ghi dòng tiền V2 không chạm `erp_bank_transactions`.
- `AC-7`: spec biên chặn code V2 (trừ `scripts/`) tham chiếu 4 tên V1 ở trên.
- `AC-8`: liên kết `cashflow_invoice_links` là ngữ cảnh gợi ý, không tính vào số dư (giữ nguyên hành vi, có spec).
- `AC-9`: phiếu garage chỉ gắn dòng tiền qua `cashflow_management_id`; hai cột V1 được backfill rồi xóa; không phiếu nào mất liên kết.
- `AC-10`: chống trùng ở DB: nhập cùng file hai lần hoặc hai import song song không sinh dòng trùng; hai dòng thật sự giống nhau trong cùng một file vẫn được giữ.
- `AC-11`: số cấn V1 được chốt vào sổ V2 bằng `reconcile-netoff-ledger` ở từng DB trước khi gỡ cầu; báo cáo `V1_ONLY`/`AMOUNT_DIFF` còn lại bằng 0.

## ⚠️ User Review Required
- Đổi hướng so với plan `netoff-flow-v2` (bỏ cầu, bỏ soi hai chiều). Đã được anh chốt.
- **Trình tự phát hành bắt buộc**, mỗi môi trường (demo → staging → production): (1) phát hành bước đóng băng V1; (2) chạy `reconcile-netoff-ledger` `--apply --confirm=<tên DB>`; (3) phát hành bước gỡ cầu. Bước (2) là **ghi DB, em chỉ chạy khi anh `OK` riêng từng DB** và sau khi báo `SELECT current_database();`. Anh từng nói không cần migrate; em đưa bước này vì script có sẵn và nó giữ số dư hóa đơn đúng. Nếu anh vẫn muốn bỏ, em bỏ AC-11 và Task 3.0.2.
- **Breaking** (chủ ý): xem "Hệ quả đã chấp nhận". Dòng nhập ở V1 sau đóng băng bị từ chối với thông báo trỏ sang V2.

## ❓ Open Questions
- [ ] `[CẦN LÀM RÕ]` Danh sách route V1 cần đóng băng (bảng dưới) đã đủ chưa? Em chưa đọc nội dung từng route. Đặc biệt `smart-net-off-suggestions` (có vẻ chỉ gợi ý, nên giữ) và các route sửa/xóa/tạo tay sao kê V1 ngoài `transactions/import` (giả định: chỉ chặn nhập và cấn trừ, các sửa tay khác giữ vì dữ liệu V1 giờ chỉ còn ở V1).
- [ ] `[CẦN LÀM RÕ]` KGara: route `cases/:id/settlements` (POST/PATCH/DELETE) ghi cả cấn trừ V1 (`kgara-case-financial.controller.ts:591`). Giả định: chỉ chặn phần cập nhật `erp_invoice_voucher_netoff`, còn thu chi hồ sơ KGara giữ nguyên. Nếu anh muốn chặn cả route thì đây là một thay đổi nghiệp vụ garage.
- [x] Import sao kê V2 đã có khử trùng ở tầng ứng dụng (`findExisting`, `statementKey`), không đọc bảng V1; DB chỉ có unique trên `voucher_code` nên cần khóa DB (Task 1.1.3).
- [x] `legacy-case.reader.ts` đọc trực tiếp khi mở chi tiết hồ sơ garage từ `kgara_case_settlements` JOIN `erp_bank_transactions` (hiện tham chiếu, ngân hàng, sổ quỹ) và cộng `erp_invoice_voucher_netoff`. Đợt này chỉ đổi JOIN (Task 2.4.5); tổng tiền hồ sơ không đổi vì `summarizeSettlements` dùng cột của `kgara_case_settlements`.
- [x] `branch-reference.service.ts`: bỏ `erp_bank_transactions` khỏi danh sách chặn xóa chi nhánh, thêm `cashflow_vouchers_management` nếu chưa có.

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart TD
  A[Bước 1: đóng băng V1 - 409 ở route ghi] --> B[Bước 2: reconcile-netoff-ledger --apply, mỗi DB một lần]
  B --> C[Bước 3: gỡ cầu, SQL V2 đọc sổ V2, hạch toán đọc sổ V2]
  C --> D[Bước 4: migration dedupe_key + gỡ cột garage V1]
  C --> E[Bước 5: gỡ mirror/projector]
```

### Đóng băng V1 (Task 2.0.x)
Một hàm `rejectLegacyNetoff()` mẫu `rejectLegacyPosting()`: ném `ConflictException('Cấn trừ và nhập sao kê đã chuyển sang V2. Trang V1 chỉ còn để xem.')`.

| Route V1 | File | Việc |
| :-- | :-- | :-- |
| `POST :id/net-off-vouchers`, `DELETE :id/net-off-vouchers/:voucherId` | `erp-invoices-core.controller.ts:470,482` | 409 |
| `POST bulk-net-offs` | `erp-invoices-core.controller.ts:343` | 409 |
| `POST :taxCode/net-off` | `controllers/invoice-debts.controller.ts:198` | 409 |
| `POST transactions/:id/net-off-invoices`, `DELETE …/:netOffId` | `bank-transactions-core.controller.ts:274,286` | 409 |
| `POST transactions/import` | `bank-transactions-core.controller.ts:295` | 409 |
| UPDATE netoff trong settlements KGara | `kgara-case-financial.controller.ts:591` | bỏ lệnh ghi bảng cấn trừ (Open Question 2) |
| `invoice-lifecycle.service.ts` | ghi `ErpInvoiceVoucherNetOff` | kiểm khi hủy/thay thế hóa đơn, quyết định ở Task 2.0.2 |
| `POST adjustment-netoff`, `smart-net-off-suggestions` | `erp-invoices-core.controller.ts:72,353` | **giữ** (hóa đơn điều chỉnh dùng chung; gợi ý chỉ đọc), xác minh ở Task 2.0.2 |

### Lõi và adapter
- `netoff-flow-core`: bỏ `NetoffBridgePort`, `relatedTargetIds/syncBeforeWrite/mirror`, trường `legacySynced`. `executeWithin` giữ nguyên thứ tự khóa nguồn → đích theo id tăng dần. `evaluateNetoff` không đổi.
- Hóa đơn cần khóa khi đảo: lấy từ các phân bổ còn hiệu lực của nguồn trong sổ V2 (thay `RELATED_INVOICE_IDS_SQL`).
- `CashflowNetoffSourceAdapter`: bỏ `LOCK_LEGACY_TRANSACTIONS_SQL` và lý do chặn "chưa đồng bộ sang sổ giao dịch cũ"; kiểm `assertNotBankLoanTransaction` có đọc bảng V1 không, nếu có thì chuyển sang `cashflow_vouchers_management`.
- Xóa `legacy/legacy-netoff-bridge.adapter.ts` và `scripts/reconcile-netoff-ledger.ts` **sau khi xong mọi DB** (Task 3.0.3).

### SQL dùng chung
Hằng số `ACTIVE_NETOFF_SQL` (`reversed_at IS NULL AND reversal_of_id IS NULL`, `source_type='CASHFLOW'`, `target_type='INVOICE'`) đặt cạnh `netoff-flow.sql.ts`; các SQL khác import từ đó.

### Hạch toán
`CashflowPostingSourceAdapter.SETTLEMENTS_SQL` đọc sổ V2. Fingerprint không đổi nên PENDING/POSTED/`isStale` giữ nguyên.

### Chống trùng DB (`cashflow_vouchers_management`)
Thêm cột `dedupe_key varchar(512) NULL`, unique index từng phần `(coalesce(bank_account_id, cash_book_id), dedupe_key) WHERE is_deleted = false AND dedupe_key IS NOT NULL`. Khóa: số tham chiếu nếu có, nếu không thì thời điểm + ghi + có + diễn giải (`statementKey`), cộng hậu tố `#n` theo thứ tự xuất hiện trong file để hai dòng giống hệt trong một file vẫn được giữ và nhập lại cùng file ra cùng khóa. `findExisting` (±2 ngày) giữ làm lớp đầu; khóa DB là lớp chặn cuối cho import song song. Dòng tạo tay để `dedupe_key` null. Sổ cấn trừ đã có `idempotency_key` unique.

### Rollback
- Đóng băng: revert commit, V1 ghi lại được.
- Gỡ cầu: revert commit; sổ V2 giữ nguyên, V1 không bị đụng.
- Migration có `down()`. Dữ liệu V1 không bị xóa ở bất kỳ bước nào.

## Phase

### Phase 0: Đóng băng V1 và chốt số liệu (phát hành đầu tiên)
- [ ] **Task 2.0.1** [NEW] `accounting-core/helpers/legacy-netoff.helper.ts` (`rejectLegacyNetoff`) + spec. Verification: `bunx jest src/accounting-core`.
- [ ] **Task 2.0.2** [MODIFY] các controller/service V1 trong bảng "Đóng băng": gọi `rejectLegacyNetoff()`; đọc `invoice-lifecycle.service.ts` để quyết định phần ghi netoff; xác minh `adjustment-netoff` và `smart-net-off-suggestions` giữ. Không tách file V1. Verification: spec boundary mới `legacy-netoff-boundary.spec.ts` (mẫu `legacy-posting-boundary.spec.ts`): quét code V1 chỉ cho phép ghi `erp_invoice_voucher_netoff` ở danh sách đã duyệt.
- [ ] **Task 3.0.1** Phát hành bước đóng băng (commit, pull --rebase, push, CI xanh).
- [ ] **Task 3.0.2** (Gate riêng, cần `OK` từng DB) `bun scripts/reconcile-netoff-ledger.ts` dry-run, xem báo cáo, rồi `--apply --confirm=<tên DB>` ở demo, staging, production; ghi kết quả. DoD: `V1_ONLY`, `AMOUNT_DIFF`, hóa đơn cấn vượt báo cáo lại bằng 0 hoặc được anh duyệt từng dòng.

### Phase 1: Database
- [ ] **Task 1.1.1** Đọc `.env`, `SELECT current_database();` báo anh trước khi ghi; kiểm index `finance_netoff_allocations (source_id, target_id)` và `(target_id)`; thiếu thì thêm migration có `down()`.
- [ ] **Task 1.1.2** Đo tác động (chỉ đọc): số phiếu garage có `erp_bank_transaction_id`/`erp_cash_voucher_id` mà `cashflow_management_id` null; số nhóm trùng trong `cashflow_vouchers_management` theo `statementKey`.
- [ ] **Task 1.1.3** Migration `dedupe_key`: thêm cột, backfill có `#n` bằng `row_number()` theo `created_at, id` trong cùng tài khoản và khóa, kiểm số nhóm trùng bằng 0, rồi tạo unique index. Verification: spec migration (mẫu `20261210101000-create-cashflow-vouchers-management.spec.ts`).
- [ ] **Task 1.1.4** Migration gỡ cột garage: `up()` backfill `cashflow_management_id = coalesce(erp_bank_transaction_id, erp_cash_voucher_id)` khi null và dòng V2 tồn tại; báo số phiếu còn lại không tìm được dòng V2 và **không xóa cột** nếu khác 0 mà chưa được anh duyệt; rồi `DROP COLUMN`. `down()` thêm lại cột, nạp từ `cashflow_management_id` theo `source_type`. Chỉ chạy sau khi code Task 2.4.3 đã ngừng dùng hai cột.

### Phase 2: API (phát hành sau Task 3.0.2)
**2.1 Lõi**
- [ ] **Task 2.1.1** [MODIFY] `netoff-flow-core/contracts/netoff-flow-core.contract.ts`, `services/abstract-netoff-flow.service.ts`: bỏ cầu và `legacySynced`.
- [ ] **Task 2.1.2** [MODIFY] `abstract-netoff-flow.service.spec.ts`: bỏ giả lập cầu. Verification: `bunx jest src/v2/core/netoff-flow-core`.

**2.2 Adapter**
- [ ] **Task 2.2.1** [MODIFY] `cashflow-netoff-source.adapter.ts` (+ kiểm `common/utils/bank-loan-counterparty`).
- [ ] **Task 2.2.2** [MODIFY] `netoff-flow-command.service.ts`, `netoff-flow-finance.module.ts`; lấy hóa đơn liên quan từ sổ V2. Chưa xóa file cầu (xóa ở 3.0.3).

**2.3 SQL V1 → sổ V2**
- [ ] **Task 2.3.1** `netoff-flow-finance/helpers/netoff-flow.sql.ts`, `netoff-target.sql.ts` (cả `EXISTS erp_bank_transactions`), `netoff-partner.sql.ts`, `reconciliation.sql.ts`, `netoff-flow-query.service.ts`, `netoff-flow.mapper.ts`.
- [ ] **Task 2.3.2** `cashflow-vouchers-management/helpers/cashflow-management-links.sql.ts`, `cashflow-management-export.sql.ts`.
- [ ] **Task 2.3.3** `cashflow-links-flow-finance/helpers/finance-invoice-link.sql.ts`; `invoices-finance/helpers/invoice-netoff.helper.ts`.
- [ ] **Task 2.3.4** `posting-flow-finance/adapters/cashflow-posting-source.adapter.ts` + spec. Verification: `bunx jest src/v2/modules/posting-flow-finance`.
  - Mỗi task 2.3.x: DoD `/usr/bin/grep -n erp_invoice_voucher_netoff <file>` rỗng; Verification `bunx jest <thư mục module>`.

**2.4 Mirror, projector, garage**
- [ ] **Task 2.4.1** `cashflow-import.service.ts`, `cashflow-posting.service.ts`, `cashflow-management-command.service.ts`: gỡ `mirror.mirror(...)`; import tính `dedupe_key` và `ON CONFLICT`; `helpers/statement-import.helper.ts` thêm hàm khóa có `#n`. Verification: `bunx jest src/v2/modules/cashflow-vouchers-management`.
- [ ] **Task 2.4.2** [DELETE] `legacy-bank-transaction-mirror.service.ts`, `legacy-bank-transaction-projector.service.ts`, `MIRROR_V2_TO_V1_SQL`, `PROJECT_V1_TO_V2_SQL`; sửa `cashflow-vouchers-management.module.ts`; ba file V1 chỉ để bỏ lời gọi projector: `bank-transactions-core.service.ts`, `bank-transactions-core/services/transaction-import.service.ts`, `module-config/services/module-entity-value.service.ts`. Giữ các parser nhập sao kê (`legacy-statement-parsers`, `legacy-statement-excel`, `legacy-cashflow-*`); xác nhận từng file trước khi xóa.
- [ ] **Task 2.4.3** Garage thôi dùng id V1: `cashflow-garage/entities/cashflow-voucher-garage.entity.ts`, `helpers/garage-bank-link-invariants.sql.ts`, `garage-bank-link.plan.ts`, `garage-unlink-management.plan.ts`, `services/garage-voucher-management-link.service.ts`, `legacy/legacy-kgara-mirror.service.ts`, `legacy-projector.service.ts`, `legacy-voucher.mapper.ts`, `testing/in-memory-ledger.testing.ts`. Kiểm `kgara_*` có FK tới `erp_bank_transactions` hay không trước khi đổi giá trị mirror. Verification: `bunx jest src/v2/modules/cashflow-garage`.
- [ ] **Task 2.4.4** `branches-management/services/branch-reference.service.ts`; `cashflow-vouchers-management/legacy/legacy-statement-excel.ts` (bỏ import kiểu `ErpBankTransaction` V1); comment ở `cashflow-voucher-management.entity.ts`.
- [ ] **Task 2.4.5** `cases-garage/legacy-source/legacy-case.reader.ts` (+ spec): JOIN `erp_bank_transactions` → `cashflow_vouchers_management`; tiền cấn hóa đơn liên kết đọc sổ V2. Verification: `bunx jest src/v2/modules/cases-garage/legacy-source`.

**2.5 Chặn tái phạm**
- [ ] **Task 2.5.1** `netoff-write-boundary.spec.ts` hoặc spec mới: quét `src/v2`, cấm tham chiếu `erp_invoice_voucher_netoff`, `erp_bank_transactions`, `erp_bank_transaction_id`, `erp_cash_voucher_id`; allowlist chỉ thư mục `scripts/`.

### Phase 3: QC
- [ ] **Task 3.1.1** `bunx jest netoff reconciliation posting cashflow-vouchers cashflow-links cashflow-garage`, rồi `bunx tsc --noEmit`.
- [ ] **Task 3.1.2** Smoke trên API chạy (đọc `PORT` trong `.env`, `E2E_PASSWORD` từ `.env`, tài khoản `ai-test-*`), chỉ trên DB dev/demo đã báo tên: `test/smoke/netoff-flow-finance.smoke.mjs`, `netoff-reconciliation.smoke.mjs` với `NETOFF_SMOKE_WRITE=1`. Kiểm: cấn → bút toán chờ duyệt dựng lại → đảo; ghi dòng tiền không sinh dòng V1; route V1 trong bảng đóng băng trả 409; import cùng file hai lần không sinh dòng trùng.
- [ ] **Task 3.0.3** Sau khi mọi DB đã chốt số liệu: [DELETE] `legacy-netoff-bridge.adapter.ts`, `scripts/reconcile-netoff-ledger.ts`.
- [ ] **Task 3.2.1** Cập nhật skill `netoff-flow-finance`, `posting-flow-finance`, `cashflow-vouchers-management`, `cashflow-links-flow-finance`, `cashflow-garage`; chạy `/sync-agents`; ghi note AFFiNE tương ứng nếu có (không có thì báo).
- [ ] **Task 3.2.2** Final Gate: `erp-api` trên `erp-master` → commit → `git pull --rebase github-industries erp-master` → push → CI xanh.

## Truy vết AC → Task → Verification
| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 2.1.1, 2.1.2, 3.0.3 | `bunx jest src/v2/core/netoff-flow-core`; grep `legacySynced` rỗng |
| AC-2 | 2.3.1–2.3.3 | grep tên bảng V1 rỗng; jest từng module |
| AC-3 | 2.2.1 | spec adapter nguồn |
| AC-4 | 2.3.4, 3.1.2 | spec posting + smoke |
| AC-5 | 2.0.1, 2.0.2, 3.1.2 | `legacy-netoff-boundary.spec.ts`; smoke 409 |
| AC-6 | 2.4.1, 2.4.2 | jest `cashflow-vouchers-management`; smoke |
| AC-7 | 2.5.1 | spec biên |
| AC-8 | 2.3.3 | spec link có sẵn, số dư không đổi |
| AC-9 | 1.1.2, 1.1.4, 2.4.3 | số phiếu mất liên kết = 0; `bunx jest src/v2/modules/cashflow-garage` |
| AC-10 | 1.1.3, 2.4.1 | spec migration + integration import lặp, song song, trùng trong file |
| AC-11 | 3.0.2 | báo cáo reconcile bằng 0 từng DB |

## Rủi ro
- Chốt số liệu (3.0.2) là bước ghi DB, đặc biệt production: dry-run trước, `--confirm=<tên DB>`, từng DB một.
- Giữa đóng băng và gỡ cầu, cầu vẫn chạy nên V1 và V2 vẫn khớp; thời gian giữa hai bước nên ngắn.
- Garage: phụ thuộc id V1 là điểm dễ vỡ nhất (Task 2.4.3, 1.1.4).
- Khóa bi quan: giữ thứ tự khóa nguồn → đích theo id tăng dần; bỏ khóa `erp_bank_transactions` không đổi thứ tự còn lại.
- File vượt ngưỡng: `abstract-netoff-flow.service.ts` hiện 375 dòng, đủ chỗ.

## ⏸️ Session Checkpoint
- **Active Task**: 3.1.2 chờ `OK` của anh (smoke trên `erp_demo` cần chạy migration trước).
- **Đã xong (cục bộ, chưa commit/push, chưa chạm DB ghi)**: 2.0.1, 2.0.2 (đóng băng 6 route V1; `bulk-net-offs` và `smart-net-off-suggestions` chỉ đọc nên giữ; settlements KGara chỉ bỏ lệnh UPDATE bảng cấn trừ V1), 1.1.1, 1.1.2 (`erp_demo`: 104 phiếu garage còn id V1, cả 104 đã có `cashflow_management_id`; 9 nhóm sao kê trùng), 1.1.3 (`20261215100000`), 1.1.4 (`20261215101000`), 2.1.x, 2.2.x, 2.3.x, 2.4.x, 2.5.1, 3.1.1 (tsc sạch; jest toàn repo chỉ còn 1 lỗi có sẵn ở `cases-garage/legacy-boundary.spec.ts`), 3.2.1 (skill module).
- **Cầu V1 đã dời** sang `src/accounting-core/legacy-netoff-bridge/` (chỉ `scripts/reconcile-netoff-ledger.ts` dùng) để code V2 không còn tên bảng V1; xóa ở 3.0.3 sau khi chốt mọi DB.
- **Còn lại**: 3.0.1 (phát hành đóng băng), 3.0.2 (reconcile từng DB, mỗi DB một `OK`), 3.1.2 (smoke trên demo sau khi chạy hai migration), 3.0.3, 3.2.2 (Final Gate), cập nhật AFFiNE nếu có note, memory.
- **Thứ tự phát hành**: vì code mới đã gỡ cầu, phát hành theo thứ tự đóng băng → reconcile từng DB → gỡ cầu (hai commit tách nhau), không gộp một lần.
- **Lưu ý**: script một lần trong `cashflow-garage/scripts/` (fix-*, rescale-*, link-garage-*, note-*) còn SQL cũ nhắc cột id V1 đã gỡ; chỉ `cancel-duplicate`, `unlink`, `link-garage-receipts` đã sửa. Các script còn lại sẽ lỗi nếu chạy lại sau migration.
