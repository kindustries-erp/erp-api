# V2 garage tách hẳn khỏi V1: cắt cầu ghi ngược, bỏ bảng và helper V1 (erp-api)

Track: T2 (V2 có sẵn, cắt phụ thuộc V1)
Structure: /erp-api-structure (Phần A nếu file vượt ngưỡng khi chuyển code)
Consistency Check: đạt (bảng truy vết cuối file)
Plane: KINDU-4905 (Story), task 4906–4934; Module `v2-standalone-garage`; Cycle 22/12–26/12 và 29/12–02/01

## Context
Đợt trước đã tách hóa đơn, sao kê, cấn trừ khỏi V1 (KINDU-4885). Garage là phần còn dính V1 nhiều nhất. Anh chốt hôm nay:
1. **Cắt hẳn, V1 chỉ còn sync KGara** (giữ đúng quyết định 2026-12-03: không viết lại sync KGara trong V2, không gỡ bảng `kgara_*` nguồn).
2. **V1 giữ nguyên chạy riêng**: ai nhập thu chi ở V1 chỉ tác động V1, V2 chỉ tác động V2. Không ẩn màn hình V1. Hiện chưa ai nhập thu chi trên V2; V2 sẽ sạch trước khi migrate từ V1 sau.
3. **Làm garage trước Phase 4**: hóa đơn V2 trống hoàn toàn nên không có gì để migrate liên kết hóa đơn garage.

## 🔎 Tiền lệ trên Plane
- KINDU-4842 (Done): garage thôi dùng id bank/cash V1, chuyển sang `cashflow_management_id`. Đợt này là phần tiếp theo.
- KINDU-4829 (Done): đo tác động phiếu garage id V1.
- Không có item mở trùng việc (tìm "mirror kgara V1 garage", "tách garage khỏi V1"). Quyết định: tạo Story mới, liên kết tới KINDU-4842.

## Hiện trạng đo được (erp_demo, chỉ đọc)
| Bảng | Dòng |
| :-- | --: |
| `kgara_cases` / `kgara_case_settlements` / `kgara_case_linked_invoice` | 771 / 384 / 159 |
| `kgara_cashflow_vouchers` / `kgara_operating_expenses` / `kgara_gross_profit` | 847 / 143 / 557 |
| V2: `cases_garage` / `cashflow_vouchers_garage` / `debts_garage` / `debt_allocations_garage` / `operating_expenses_garage` | 781 / 850 / 549 / 514 / 167 |

- 159/159 liên kết hóa đơn garage trỏ id hóa đơn V1; V2 chưa có bảng liên kết vụ việc ↔ hóa đơn (đang ghi vào `kgara_case_linked_invoice`).
- Code V2 import `@/kgara-api-core`: 114 dòng, ~39 file (cases-garage 15, cashflow-garage 21, operating-expenses-garage 3). Theo loại: entity 22 file, hub (cổng chiếu) 9, helper thuần 15, utils 4, services 2 (`KgaraBulkSyncService`, `GarageOpexService`), `KgaraSyncService`, `GarageHubService`.
- Ba cổng chiếu của V1: `GARAGE_CASE_PROJECTOR` (vụ việc KGara → V2), `GARAGE_LEDGER_PROJECTOR` (phiếu V1 → sổ nợ V2), `GARAGE_OPEX_PROJECTOR` (chi phí V1 → V2). Chiều ngược: `LegacyKgaraMirrorService` ghi phiếu, settlement, opex, vụ việc V2 sang `kgara_*` cho 21 file V1 còn đọc.
- Còn đọc `erp_invoices`, `erp_bank_accounts`, `erp_cash_books` trong 5 file `cases-garage/legacy-source` và helper QR `kgara-api-core/helpers/garage-cashflow-qr-account.helper.ts` (import `ErpBankAccount`).

## 📝 Spec
- **Mục tiêu**: V2 garage chỉ phụ thuộc V1 ở một biên duy nhất là sync KGara (vụ việc nguồn); mọi thu chi, nợ, chi phí, hóa đơn, ngân hàng của V2 nằm ở bảng V2.
- **Phạm vi**: (a) bảng liên kết vụ việc ↔ hóa đơn V2; (b) thay đọc `erp_invoices`/`erp_bank_*` bằng `finance_*` và bảng V2; (c) cắt mirror V2 → V1; (d) cắt cổng chiếu phiếu và chi phí V1 → V2; (e) copy helper/utils/enum/DTO thuần V1 sang V2; (f) bỏ import `KgaraApiCoreModule` khỏi `cashflow-garage`; (g) spec biên mới.
- **Ngoài phạm vi**: sync KGara (`KgaraSyncService`, `KgaraBulkSyncService`, `GARAGE_CASE_PROJECTOR`, bảng `kgara_cases`, `kgara_case_service`, `kgara_branch`, `kgara_gross_profit` nguồn); toàn bộ code và màn hình V1; danh mục tài khoản kế toán, đối tác, bút toán; script migrate V1 → V2 (Phase 4, sau).
- **Breaking có chủ ý**: V2 không còn thấy phiếu thu chi và chi phí nhập ở V1; V1 không còn thấy phiếu nhập ở V2. Thông tin hóa đơn của vụ việc garage trên V2 trống (159 liên kết cũ chỉ còn ở V1). Anh đã xác nhận.

### Tiêu chí chấp nhận
- `AC-1`: bảng `case_invoice_links_garage` (tên chốt ở 1.1.1) có migration và `down()`; V2 tạo, xóa liên kết hóa đơn của vụ việc qua bảng này, không ghi `kgara_case_linked_invoice`.
- `AC-2`: code V2 garage không chứa `erp_invoices`, `erp_invoice_items`, `erp_bank_accounts`, `erp_cash_books`, và không import `ErpBankAccount`.
- `AC-3`: V2 không ghi vào `kgara_cashflow_vouchers`, `kgara_case_settlements`, `kgara_operating_expenses`, `kgara_cases` (không còn mirror); `LegacyKgaraMirrorService` bị xóa.
- `AC-4`: phiếu và chi phí V1 không chiếu sang V2: V1 không gọi `GARAGE_LEDGER_PROJECTOR`/`GARAGE_OPEX_PROJECTOR`, V2 không đăng ký hai cổng này.
- `AC-5`: V2 chỉ import từ `@/kgara-api-core` các mục thuộc biên sync (entity nguồn, `KgaraSyncService`, `KgaraBulkSyncService`, `GARAGE_CASE_PROJECTOR`); mọi helper/utils/enum/DTO khác đã có bản V2.
- `AC-6`: thu chi, công nợ, báo cáo kỳ, chi phí, xuất Excel của V2 chỉ đọc bảng V2 (`cashflow_vouchers_garage`, `debts_garage`, `debt_allocations_garage`, `operating_expenses_garage`, `cases_garage`) cộng bảng nguồn KGara; kết quả hợp lý trên dữ liệu rỗng.
- `AC-7`: V1 chạy như cũ: smoke V1 garage PASS, tạo phiếu ở V1 không sinh dòng ở V2.
- `AC-8`: smoke V2 garage PASS trên demo: tạo phiếu thu, chia vụ việc, gắn sao kê, cấn công nợ, liên kết hóa đơn V2.

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart LR
  KG[KGara API] -->|sync V1, giữ nguyên| K[(kgara_cases, case_service, branch, gross_profit)]
  K -->|GARAGE_CASE_PROJECTOR giữ| V2C[cases_garage]
  V2C --> V2L[debts_garage, allocations]
  V2P[phiếu và chi phí V2] --> V2L
  V1P[(phiếu và chi phí V1)] -. cắt: không chiếu sang V2 .-x V2L
  V2P -. cắt: không mirror sang V1 .-x V1P
```

### Quyết định kỹ thuật
- **Biên duy nhất với V1**: thư mục `cases-garage/legacy-source/` giữ đúng phần đọc nguồn KGara và gọi sync. Mọi thứ khác dời ra khỏi đó hoặc xóa.
- **Liên kết vụ việc ↔ hóa đơn**: bảng V2 mới (cột: `id`, `case_id` → `cases_garage`, `invoice_id` → `finance_invoices`, người tạo, `is_deleted`), bắt đầu trống. `case-linked-invoice-command.service.ts` ghi bảng này thay vì `legacy-case-linked-invoice.writer.ts`; `legacy-case-invoice-info.reader.ts` và `legacy-case.reader.ts` đọc từ đây join `finance_invoices`.
- **Phiếu thu chi và settlement**: reader V2 hiện lấy settlement từ `kgara_case_settlements` và tài khoản từ `erp_bank_accounts`. Chuyển sang `debt_allocations_garage`/`cashflow_vouchers_garage` và `finance_bank_accounts` (đã có).
- **Chi phí**: `GarageOpexService` (V1) dùng trong `legacy-opex-summary.port.ts`; thay bằng truy vấn trên `operating_expenses_garage` (V2 đã có entity và service).
- **Helper thuần** (copy, không đổi logic, kèm spec): 15 helper, 4 utils, 1 enum, 1 DTO (danh sách ở Phase 2.5). `garage-debts-export.helper` (2.004 dòng) vượt ngưỡng 500: không copy nguyên khối, tách theo `/erp-api-structure` khi chuyển.
- **Script một lần** trong `cashflow-garage/scripts/` dùng entity V1 (`fix-garage-commission-reclassify.ts`, backfill, resync): đã chạy xong theo các plan cũ; xóa script không còn dùng, phần còn lại đọc bảng V2.
- **Spec biên**: mở rộng `legacy-boundary.spec.ts` thành whitelist theo mục (entity nguồn, sync service, cổng case) thay cho danh sách file; mở rộng `v2-legacy-tables-boundary.spec.ts` bỏ ngoại lệ `cases-garage/legacy-source` cho 4 bảng `erp_*`.

### Rollback
Revert commit và chạy `down()` migration (chỉ một bảng mới, trống). V1 không bị sửa nên không mất dữ liệu. Mirror và cổng chiếu bị xóa nằm trong git; khôi phục bằng revert.

## 📋 Task Breakdown

### Phase 1: Database
- [ ] **1.1.1** Đọc `.env`, `SELECT current_database();` báo tên DB; đo cột `kgara_case_linked_invoice`, FK và index; chốt tên bảng và cột bảng liên kết V2 (DB-First). DoD: bảng cột và quy ước đặt tên ghi vào plan. Verification: truy vấn `information_schema` (chỉ đọc).
- [ ] **1.2.1** [NEW] migration tạo bảng liên kết vụ việc ↔ hóa đơn V2 (+spec), FK `cases_garage`, `finance_invoices`, unique `(case_id, invoice_id)` chưa xóa mềm. Verification: `bunx jest src/migrations/<tên>.spec.ts`.
- [x] **1.2.2** Chạy migration trên `erp_demo` (cần `OK` riêng, báo tên DB). Verification: `bun run migration:run`, bảng tồn tại và trống.

### Phase 2: API
**2.1 Liên kết hóa đơn vụ việc**
- [ ] **2.1.1** [NEW] entity `CaseInvoiceLinkGarage` và đăng ký trong `cases-garage.module.ts`, `src/db/data-source.ts`. Verification: `bunx tsc --noEmit`.
- [ ] **2.1.2** [MODIFY] `case-linked-invoice-command.service.ts` ghi bảng mới; [DELETE] `legacy-case-linked-invoice.writer.ts` (+spec). Verification: `bunx jest src/v2/modules/cases-garage/services/case-linked-invoice-command.service.spec.ts`.
- [ ] **2.1.3** [MODIFY] `legacy-case-invoice-info.reader.ts` và phần hóa đơn của `legacy-case.reader.ts`: join `finance_invoices` qua bảng mới; đổi tên file ra khỏi `legacy-source/`. Verification: `bunx jest src/v2/modules/cases-garage/legacy-source` rồi `src/v2/modules/cases-garage/services`.

**2.2 Thay đọc bảng V1 bằng bảng V2** (mỗi task: DoD không còn `erp_*`/`kgara_cashflow_vouchers`/`kgara_case_settlements` trong file)
- [ ] **2.2.1** `legacy-case.reader.ts`: tài khoản và sổ quỹ qua `finance_bank_accounts`/`finance_cash_books`; settlement qua `debt_allocations_garage`.
- [ ] **2.2.2** `legacy-case-export.reader.ts`, `legacy-case.sql.ts`, `legacy-case-commission.sql.ts` (cũng được `cashflow-garage/helpers/garage-debt-sql.helper.ts` dùng): bỏ join `erp_invoices`/settlement V1.
- [ ] **2.2.3** `legacy-period-vouchers.reader.ts` và `legacy-period-workbook.port.ts`: đọc `cashflow_vouchers_garage`.
- [ ] **2.2.4** `legacy-opex-summary.port.ts` và `legacy-opex.reader.ts`: đọc `operating_expenses_garage`, bỏ `GarageOpexService`.
- [ ] **2.2.5** `legacy-case-cost.ts` và `legacy-gross-profit.reader.ts`: kiểm nguồn; giữ `kgara_gross_profit` nguồn (ngoài phạm vi), bỏ phần đọc phiếu/settlement V1.
- [ ] **2.2.6** [MODIFY] `kgara-api-core/helpers/garage-cashflow-qr-account.helper.ts` được `garage-debts-flow.service.ts` dùng: copy sang V2, đổi `ErpBankAccount` sang `FinanceBankAccount`; V1 giữ bản gốc. Verification: `bunx jest src/v2/modules/cashflow-garage/services/garage-debts-flow.integration.spec.ts`.

- [x] **2.2.7** (KINDU-4935, thêm 2026-12-16) [MODIFY] `erp-web` `v2/modules/cashflow-vouchers-garage/api/garageCashflowAccountsApi.ts`: lấy tài khoản QR từ `/api/v2/cashflow-vouchers-management/bank-accounts` (kiểm dạng response và `branchId` trước). DoD: web V2 garage không gọi `bank-transactions-core`. Verification: `bunx vitest run src/v2/modules/cashflow-vouchers-garage`, `bun run type:check`.

**2.3 Cắt cầu ghi ngược V2 → V1**
- [x] **2.3.1** [DELETE] `cashflow-garage/legacy/legacy-kgara-mirror.service.ts` (+spec), `legacy-voucher.mapper.ts`; bỏ các lời gọi `mirrorVoucher`, `mirrorManualAllocation`, `unmirrorManualAllocation` trong `garage-debts-flow.service.ts`, `garage-voucher-management-link.service.ts`, `garage-debt-allocation-flow.service.ts`. Verification: `bunx jest src/v2/modules/cashflow-garage`.
- [x] **2.3.2** [DELETE] `legacy-case-config.mirror.ts` (+spec) và bỏ lời gọi trong `case-config-command.service.ts`, `case-linked-invoice-command.service.ts`. Verification: `bunx jest src/v2/modules/cases-garage/services`.
- [x] **2.3.3** Bỏ `GarageHubService` khỏi `garage-debts-flow-events.service.ts` và khỏi `cashflow-garage.module.ts`; bỏ import `KgaraApiCoreModule`. Verification: `bunx jest src/v2/modules/cashflow-garage` và `bunx tsc --noEmit`.
- [x] **2.3.4** (KINDU-4936) Tính lại đã thu, còn thu trên `cases_garage` ngay khi lưu, đổi trạng thái hoặc hủy phiếu thu chi V2. Verification: `bunx jest src/v2/modules/cashflow-garage src/v2/modules/cases-garage`.

**2.4 Cắt cổng chiếu phiếu và chi phí V1 → V2**
- [x] **2.4.1** [DELETE] `legacy-projector.service.ts`, `legacy-allocation-sync.service.ts`, `legacy-allocation-plan.helper.ts`, `legacy-commission-plan.helper.ts`, `legacy-commission.reader.ts`, `legacy-supplier-payment.planner.ts` (+spec); bỏ provider `GARAGE_LEDGER_PROJECTOR` trong `cashflow-garage.module.ts`. Trước khi xóa, đối chiếu từng file với mục 2.2.x để chắc không còn nơi gọi.
- [x] **2.4.2** [DELETE] `operating-expense-garage-projector.service.ts`, bỏ provider `GARAGE_OPEX_PROJECTOR` trong `operating-expenses-garage.module.ts`.
- [x] **2.4.3** [MODIFY] V1 `kgara-api-core`: bỏ lời gọi `notifyLedgerProjector`/opex projector ở đường ghi phiếu và chi phí (V1 chỉ ghi bảng V1). Giữ nguyên `GARAGE_CASE_PROJECTOR` và job sync. Verification: `bunx jest src/kgara-api-core`.
- [x] **2.4.4** Rà `cashflow-garage/scripts/` và `testing/in-memory-ledger.testing.ts`: xóa script một lần dùng entity V1, sửa phần còn dùng. Verification: `bunx tsc --noEmit`.

**2.5 Copy helper thuần sang V2**
- [x] **2.5.1** Copy nhóm tính tiền và quy tắc: `kgara-commission.util`, `kgara-commission.cases`, `kgara-supplier-excess.cases`, `kgara-oj-debt-rule.helper`, `garage-cashflow-payment-rules`, `garage-cashflow-voucher-rules`, `garage-payable-settlement.helper`, `garage-commission-voucher.guard`, `kgara-case-remaining.helper`, `kgara-parser.util`, `kgara-account.enum` (+spec).
- [x] **2.5.2** Copy nhóm báo cáo kỳ: `garage-period-report.helper`, `.types`, `garage-period-pnl.builder`, `garage-pnl-month.helper`, `garage-pnl-period.helper`, `garage-period-dashboard.builder`, `garage-period-bucket.helper`, `garage-ledger-classifier`.
- [x] **2.5.3** Copy nhóm thu chi: `garage-cashflow-catalog`, `garage-cashflow-partner`, `garage-cashflow-overdue.helper`, `garage-cashflow-opex-sync.helper` (chỉ nếu còn dùng sau 2.4), `garage-cashflow-qr.dto`.
- [x] **2.5.4** Copy nhóm Excel: `kgara-excel-style.helper`, `kgara-excel-column-styles.helper`; tách `garage-debts-export.helper` (2.004 dòng) theo `/erp-api-structure` thành các file dưới 500 dòng.
- [x] **2.5.5** Sửa toàn bộ import trong `src/v2` sang bản V2; mỗi nhóm một lượt `bunx tsc --noEmit` và jest thư mục liên quan.

**2.6 Chặn tái phạm**
- [x] **2.6.1** [MODIFY] `cases-garage/legacy-source/legacy-boundary.spec.ts` và `v2-legacy-tables-boundary.spec.ts`: whitelist theo mục; bỏ ngoại lệ `legacy-source` cho 4 bảng `erp_*`; thêm kiểm `@/kgara-api-core` chỉ cho mục thuộc biên sync trên cả ba module garage. Verification: `bunx jest src/v2/modules/cases-garage/legacy-source/legacy-boundary.spec.ts src/v2/modules/netoff-flow-finance/v2-legacy-tables-boundary.spec.ts`.

### Phase 3: QC
- [x] **3.1.1** `bunx tsc --noEmit`, `bunx eslint` file đổi, rồi `bunx jest src/v2 src/kgara-api-core` (V1 không hỏng khi bỏ lời gọi cổng chiếu).
- [x] **3.1.2** Smoke trên API riêng cổng trống, tài khoản `ai-test-*`, DB demo đã báo tên: `garage-cashflow-v2`, `garage-debts-v2`, `garage-cashflow-rules`, `garage-cashflow-qr`, `cases-garage-v2`, `garage-dashboard-v1-v2`; thêm mục liên kết hóa đơn V2 và mục "phiếu V1 không sinh dòng V2, phiếu V2 không sinh dòng V1". Smoke dùng V1 mirror hay so V1 với V2 phải sửa theo hành vi mới.
- [x] **3.2.1** Skill module: `cases-garage`, `garage-cases`, `garage-cashflow`, `cashflow-vouchers-garage`, `debts-flow-garage`, `operating-expenses-garage`, `garage-opex`; chạy `/sync-agents`; kiểm AFFiNE (lần trước không có note).
- [x] **3.2.2** Final Gate: commit → `git pull --rebase github-industries erp-master` → push → CI xanh. Production chỉ khi anh yêu cầu.

## Truy vết AC → Task → Verification
| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 1.1.1, 1.2.1, 1.2.2, 2.1.1, 2.1.2 | jest migration và service; bảng trống trên demo |
| AC-2 | 2.1.3, 2.2.1, 2.2.2, 2.2.6, 2.6.1 | spec biên (tên bảng, import) |
| AC-3 | 2.3.1, 2.3.2, 2.3.3, 2.6.1 | jest cashflow-garage, cases-garage; smoke "không mirror" |
| AC-4 | 2.4.1, 2.4.2, 2.4.3 | jest `src/kgara-api-core`; smoke "không chiếu" |
| AC-5 | 2.5.1–2.5.5, 2.6.1 | spec biên import |
| AC-6 | 2.2.3, 2.2.4, 2.2.5, 3.1.2 | jest, smoke dữ liệu rỗng |
| AC-7 | 2.4.3, 3.1.1, 3.1.2 | jest V1, smoke V1 |
| AC-8 | 3.1.2 | smoke demo |

## Rủi ro
- **Hai chiều cùng lúc đổi**: cắt mirror và cổng chiếu làm báo cáo V2 thay đổi số. Chấp nhận (V2 sạch trước khi migrate), ghi vào báo cáo cuối.
- **Xóa nhầm code còn dùng**: nhóm `legacy/*` ghép nhau qua DI. Mỗi lần xóa chạy `tsc` và jest ngay; làm 2.2 xong rồi mới 2.4.
- **`garage-debts-export.helper` 2.004 dòng**: tách lớn, dễ lệch kết quả Excel. Chuyển theo Facade giữ đầu ra, so sánh file xuất trước và sau trên cùng dữ liệu.
- **V1 phụ thuộc cổng chiếu**: bỏ lời gọi ở V1 phải giữ nguyên hành vi ghi V1; cần spec V1 đã có (`src/kgara-api-core`) pass.
- **Dữ liệu demo đã có phiếu V2 (850) và nợ V2 (549)**: giữ nguyên. Không xóa dữ liệu; chỉ ngừng đồng bộ hai chiều từ nay.
- **Production**: chưa chạy gì; mọi ghi DB cần `OK` riêng và báo `SELECT current_database();`.

## Open Questions (giả định đã chọn)
- [ ] `[CẦN LÀM RÕ]` `kgara_gross_profit` giữ như nguồn KGara (ngoài phạm vi). Nếu anh muốn V2 tự tính lợi nhuận gộp thì tách thành đợt riêng.
- [ ] `[CẦN LÀM RÕ]` Phiếu và chi phí đã chiếu sang V2 từ trước (850 phiếu, 167 chi phí trên demo) giữ nguyên trong V2, không xóa.

## Kết quả Task 1.1.1 (2026-12-15, DB `erp_demo`, chỉ đọc)
Bảng nguồn `kgara_case_linked_invoice`: `id uuid`, `caseDbId uuid → kgara_cases ON DELETE CASCADE`, `gross_profit_id uuid → kgara_gross_profit` (V2 không dùng), `invoiceId uuid` (không FK), `linkType varchar(10) default 'IN'` (V2 mặc định `OUT`), `note varchar`, `createdAt`, `updatedAt`; index theo `caseDbId` và `invoiceId`. `cases_garage.id` dùng chung id với `kgara_cases.id`.

Bảng V2 chốt: **`case_invoice_links_garage`**
| Cột | Kiểu | Ghi chú |
| :-- | :-- | :-- |
| `id` | uuid PK | `uuid_generate_v4()` |
| `case_id` | uuid NOT NULL | FK `cases_garage(id)` ON DELETE CASCADE |
| `invoice_id` | uuid NOT NULL | FK `finance_invoices(id)` |
| `link_type` | varchar(10) NOT NULL default `'OUT'` | CHECK `IN`/`OUT` |
| `note` | varchar NULL | |
| `created_by` | uuid NULL | |
| `created_at`, `updated_at` | timestamptz default now() | |
Unique `(case_id, invoice_id)`; index `case_id`, `invoice_id`. Xóa cứng khi gỡ liên kết (giống V1), nên không có `is_deleted`.

### Điều chỉnh task sau khi đọc code (không đổi phạm vi đã duyệt)
- **2.1.2**: `case-linked-invoice-command.service.ts` còn gọi `refreshOjDebtFlag` (V1, đọc `kgara_case_linked_invoice` JOIN `erp_invoices`, ghi `kgara_cases.exclude_from_debt`) và `refreshCaseDebts` (đi qua cổng `GARAGE_LEDGER_PROJECTOR` của V1). Cần bản V2 của luật OJ đọc `case_invoice_links_garage` JOIN `finance_invoices` và ghi `cases_garage`; `refreshCaseDebts` gọi thẳng service V2. Luật OJ này cũng được 2 chỗ khác của V2 dùng (kéo `kgara-oj-debt-rule.helper` từ 2.5.1 lên làm trong 2.1.2).
- **2.4.1 là task rủi ro nhất**: `LegacyAllocationSyncService.syncCase` được lõi V2 (`garage-debts-flow.service.ts`) gọi, và dựng phân bổ từ `kgara_case_settlements`. Không xóa thẳng: giữ phần dựng nợ gốc theo vụ việc, viết lại phần phân bổ chỉ đọc `cashflow_vouchers_garage` và `debt_allocations_garage`; chỉ xóa `projectVoucher`/`removeVoucher` (phiếu V1 → V2). Có thể tách thành 2.4.1a, 2.4.1b khi làm.
- `kgara_case_settlements` do V1 ghi khi người dùng thu chi (đồng bộ KGara chỉ đọc nó để kiểm hủy), nên không thuộc biên sync.

## Kết quả 2.2.1 và 2.2.2 (đổi nguồn so với plan)

- Đã thu, đã chi của vụ việc đọc từ `cashflow_vouchers_garage` (PAID, kèm dòng chia), không từ `debt_allocations_garage`: sổ nợ chỉ có dòng cho phiếu hoàn thành từ mốc baseline (thiếu 65/222 vụ có thu trên `erp_demo`). Một cửa: `cases-garage/helpers/case-voucher-lines.sql.ts`.
- Phiếu chi HHBH, hoa hồng, vật tư tiêu hao, chi ngoài phiếu không trừ công nợ (như V1).
- `erp_demo`: tổng chi 699.067.753 bằng V1; 53/53 ca parity hoa hồng pass. Cảnh báo nghi thu trùng: 11 vụ (V1: 6) vì phiếu chưa gắn dòng tiền tính là nhập tay.

## ⏸️ Session Checkpoint
- **Active Task**: None (2.3.4, 2.4.2, 2.4.3 xong; tiếp theo 2.4.4)
- **Tiến độ chi tiết**: xong 1.1.1, 1.2.1, 2.1.1–2.1.3, 2.2.1–2.2.4 (`period-workbook.port` không đọc bảng, chuyển ở 2.5.2; `legacy-opex.reader` chỉ projector dùng, xóa ở 2.4.2); 2.2.5 không cần đổi (chỉ đọc nguồn KGara). `legacy-case-backfill.source.ts` chỉ còn spec dùng, xóa ở 2.4.4. 2.2.6 xong. 2.2.7 (KINDU-4935) xong ở `erp-web` (vitest module, type:check pass; chưa kiểm trên trình duyệt, chưa commit). tsc, eslint, jest `src/v2` pass. Chưa commit. Migration 1.2.2 chưa chạy (cần `OK` riêng).
- **Kết quả 2.3.1**: mirror và mapper đã xóa. Phiếu chi V2 tự sinh chi phí (`operating-expenses-garage/helpers/voucher-opex.sync.ts`). Làm sớm một phần 2.4.1: phân bổ NCC/hoa hồng đọc phiếu V2 (`cashflow-garage/helpers/case-settlement-lines.reader.ts`), khóa dòng nguồn đổi từ id settlement V1 sang id phiếu/dòng chia nên vụ việc cũ sẽ đảo và áp lại phân bổ một lần khi bị tính lại (số dư không đổi). `LegacyProjectorService` còn giữ tới 2.4.1. `jest src/v2` 4145 pass.
- **Kết quả 2.3.2**: mirror cấu hình đã xóa. Field ERP (`CASE_ERP_FIELD_KEYS`) do V2 sở hữu: projector chỉ chép khi tạo mới. `GarageDebtLedgerProjector` lấy cờ loại trừ từ `cases_garage`. Tính lại nợ qua cổng V2 `CASE_DEBTS_REFRESHER`. SQL resync/reconcile trong script còn đọc cờ ở `kgara_cases`, xử lý ở 2.4.4. `jest src/v2` 4145 pass, tsc, eslint sạch.
- **Kết quả 2.3.3**: `cashflow-garage` không còn import `KgaraApiCoreModule`; cổng sự kiện sau commit là no-op. V2 không còn đặt lại/hủy dự thu của V1 (tự sinh dự thu đã tắt từ 2026-12-07). DI mới kiểm tĩnh, boot thật ở 3.1.2. Phát hiện: tiền đã thu/còn thu lưu trên `cases_garage` chưa tính lại khi lưu phiếu V2 (chỉ khi sync hoặc sửa vụ việc), chờ anh quyết.
- **Kết quả 2.4.1**: xóa `LegacyProjectorService`, script `backfill-cashflow-vouchers-garage.ts` (chưa từng `--apply`; lấy lại từ git khi làm migrate), cổng `ledger-projector.port` và mọi lời gọi ở V1 (phần sổ nợ của 2.4.3). Sync KGara cập nhật sổ nợ qua `CaseProjectorService.projectCase` → `CASE_DEBTS_REFRESHER`. GIỮ (khác plan) allocation sync, plan helper, commission reader/plan, supplier planner vì V2 đang dùng; còn nằm trong `legacy/`, đổi chỗ ở 2.4.4. Full jest 6881 pass, tsc, eslint sạch. Skill `debts-flow-garage` còn mô tả cũ (3.2.1).
- **Kết quả 2.4.2 + 2.4.3**: xóa opex projector, `legacy-opex.reader`, endpoint `POST sync` + DTO, script `backfill-operating-expenses-garage.ts`, cổng `opex-projector.port` và mọi lời gọi ở V1. Sửa câu chữ web (dòng `KGARA_V1` không còn đồng bộ). Hoa hồng Sale/DV trong báo cáo kỳ V2 do `period-pnl.helper` tự tính. Full jest api 6864 pass; web module 52 test, type:check pass. Skill `operating-expenses-garage` còn mô tả backfill (3.2.1).
- **Kết quả 2.3.4**: `cases-garage/helpers/case-collection.sync.ts` cập nhật `paid_amount`, `outstanding_amount` trong transaction ghi, sửa, đổi trạng thái phiếu V2 (khóa dòng vụ việc, giữ cột sửa đè). Vụ việc đã lệch số từ trước chỉ đúng lại khi có phiếu mới hoặc sync. `jest src/v2` 4126 pass, tsc, eslint sạch.
- **2.4.4 (làm một phần)**: xóa ba helper đọc công nợ cũ từ `kgara_*` và `erp-branch-case.sql`; bỏ thư mục `cashflow-garage/legacy/` (`GarageAllocationSyncService`, các helper `case-*`); `LEDGER_TARGET_SQL` đọc cờ loại trừ từ `cases_garage` (chưa chạy trên DB: script Node báo lỗi chứng chỉ tự ký). `legacy-case-backfill.source.ts` GIỮ vì hai script trong `scripts/` dùng. `jest src/v2` 4113 pass, tsc, eslint sạch. CHỜ anh quyết: chuỗi `fix-garage-commission*` và `reconcile-garage-debts-ledger.ts` còn đọc bảng V1; chuỗi hoa hồng chưa chạy production.
- **2.4.4 xong**: anh đồng ý xóa chuỗi `fix-garage-commission*`, script đối soát, helper `legacy-commission-*`, `garage-debts-reconcile.*`. `jest src/v2` 4045 pass.
- **2.5.1 xong**: quy tắc thu chi V2 ở `cashflow-garage/rules/` (payment, voucher, catalog, commission guard, stored net payable) kèm spec, import trong `src/v2` đã đổi. Không chép `commission.cases`, `supplier-excess.cases`, `oj-debt-rule`, `payable-settlement`, `case-remaining` (V2 không gọi); hoa hồng dùng `case-commission.rules` (thêm `readCaseCommissions`). GIỮ import `KgaraAccountKey` ở `legacy-case-sync.port` (tham số của `KgaraSyncService`, thuộc biên sync; 2.6.1 whitelist). `case-commission.rules.spec` còn so hằng số với util V1. `jest src/v2` 4118 pass.
- **2.5.2 xong**: bộ dựng sheet Tổng quan, Lợi nhuận, Thu chi ở `cases-garage/export/period-report/`; `period-workbook.port` thành `period-workbook.adapter.ts`. Chỉ chép `buildCashflowSheet` của `garage-period-report.helper` (phần còn lại V2 không gọi, kể cả sheet nợ quá hạn riêng của V1). Còn import V1: `garage-debts-export.helper`, `kgara-excel-style`, `kgara-excel-column-styles` (2.5.4; danh sách tạm trong `legacy-boundary.spec.ts`). `jest src/v2` pass, tsc, eslint sạch.
- **2.5.3 xong**: `cashflow-garage/rules/` thêm `cashflow-partner.rules` (chỉ tên đối tác mặc định), `cashflow-overdue.filter`; DTO `dto/cashflow-qr-fields.dto.ts`. Không chép `opex-sync.helper` (V2 dùng `voucher-opex.sync`). Import V1 còn lại trong `src/v2`: entity nguồn, sync service, case projector port, enum tài khoản, ba helper Excel/xuất nợ (2.5.4). `jest src/v2` pass.
- **2.5.4 xong (khác plan)**: không tách `garage-debts-export.helper` vì V2 chỉ dùng kiểu và ba hàm định dạng; chép vào `period-report/debt-export.types.ts`, `debt-format.helper.ts`. Style Excel ở `cases-garage/export/excel/`. So file xuất với bản HEAD (bộ fixture của builder spec, 3 tổ hợp mục): mọi entry trong xlsx trùng khớp trừ `docProps`. `legacy-boundary.spec` bỏ ngoại lệ export.
- **2.5.5 xong**: import đã đổi theo từng nhóm; `src/v2` chỉ còn import entity nguồn, sync service, cổng case và enum tài khoản từ V1.
- **2.6.1 xong**: `legacy-boundary.spec.ts` quét toàn bộ `src/v2` (whitelist import theo mục, cấm 4 bảng nghiệp vụ V1, một ngoại lệ `legacy-case-backfill.source.ts`); `v2-legacy-tables-boundary.spec.ts` bỏ ngoại lệ `legacy-source`. Full jest 6979 pass, 59 skip; tsc sạch.
- **1.2.2 xong (2026-12-16)**: anh OK; `current_database()` = `erp_demo`, chạy `migration:run` (Applied 1), bảng `case_invoice_links_garage` có, 0 dòng, pending 0.
- **3.1.1 xong**: prettier, eslint `--max-warnings=0` trên 166 file đổi, `type:check` sạch; file vượt 500 dòng chỉ là file V1 có sẵn (đều ngắn đi), không tách theo quy ước.
- **3.1.2 xong (2026-12-16, `erp_demo`, API riêng cổng 10093, `ai-test-admin`)**: API boot không lỗi DI. So với API chạy HEAD (cổng 10094) trên cùng smoke: 4 smoke (`garage-debts-v2`, `garage-cashflow-qr`, `cases-garage-v2`, `garage-dashboard-v1-v2`) và bước A2 của `garage-cashflow-v2` lỗi giống hệt HEAD (có từ trước, không thuộc đợt này). Sửa kỳ vọng theo hành vi mới: `garage-cashflow-v2` (B6, E4: V1 không thấy phiếu V2), `garage-cashflow-rules` (phiếu V1 không có ở V2 và ngược lại; dọn phiếu V2 bằng hủy V2), `operating-expenses-garage` (opex V1 không sang V2, phiếu chi V2 sinh opex chỉ đọc, hủy phiếu V2 thì opex mất, `POST /sync` 404; bỏ bước lặp tháng V1). Kết quả: 27/28 (A2 có từ trước), 23/23, 22/22. Smoke mới `garage-v2-standalone` (`bun run test:smoke:garage-v2-standalone`): đã thu, còn thu đổi ngay khi ghi và hủy phiếu thu V2 PASS; phần liên kết hóa đơn SKIP vì `erp_demo` chưa có hóa đơn V2. Endpoint tài khoản QR web dùng trả 200, 3 tài khoản. Dọn: hủy 2 phiếu V2 thử sót ở lần chạy đầu (smoke cũ xóa phiếu V2 qua API V1). Còn 6 dòng hoa hồng tự tính V1 năm 2098, số tiền 0, do lệnh đọc danh sách opex V1 tự ghi khi smoke chạy thử; chưa xóa, chờ anh.
- **Gộp với remote 2026-12-16** (7 commit mới trên `erp-master`, trong đó `e0148d04` công nợ phiếu NATIVE): giữ xóa mirror; projector giữ rẽ nhánh NATIVE/KGara, nhánh KGara lấy cờ loại trừ từ `cases_garage`; `legacy-case.reader` phiếu KGara đọc phiếu thu chi V2 (loại NATIVE, thêm `payerType`), phiếu NATIVE đọc sổ nợ V2; `legacyPayerReceiptSumSql` mới đổi sang phiếu thu chi V2; `case-collection.sync` chỉ cho phiếu KGara. Full jest 7070 pass, tsc, eslint sạch.
- **3.2.2 xong**: erp-api `083f0a23`, erp-web `6b5b25fc` trên `erp-master`, CI erp-master xanh cả hai (đã deploy demo). Story KINDU-4905 Done. Production chưa sync, chưa migration.
- **Hành động tiếp theo khi Resume**: không còn task trong plan. Việc sau: sync downstream và migration staging/production khi anh yêu cầu; plan migrate dữ liệu V1 → V2.
