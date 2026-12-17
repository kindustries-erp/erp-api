# V2 tách hẳn khỏi V1: hóa đơn và sao kê dùng bảng `finance_*` riêng (erp-api)

Track: T2 (V2 có sẵn, tách bảng và code khỏi V1)
Structure: /erp-api-structure (Phần A nếu file vượt ngưỡng khi chuyển code)
Consistency Check: đạt (bảng truy vết cuối file). Không còn mục chờ anh quyết, các giả định ghi ở "Open Questions".
Plane: đang tạo (anh đã OK plan 2026-12-15)

## Context
Anh muốn V2 là hệ chuẩn riêng, không dùng bảng hay code của V1; V1 chỉ còn là nguồn để kiểm tra và migrate dần sau. Đợt trước đã tách cấn trừ, sao kê (bảng giao dịch `cashflow_vouchers_management`) và hạch toán dòng tiền. Còn lại hai mảng V2 vẫn dùng chung bảng V1: hóa đơn và các bảng tham chiếu của sao kê (ngân hàng, sổ quỹ, số dư đầu kỳ, file sao kê). Anh xác nhận chỉ tài khoản `admin-*` thấy V2, nên bảng V2 được phép bắt đầu trống; không cần giữ dữ liệu liên tục cho người dùng thường, không deploy staging, bỏ Klotus.

## 🔎 Tiền lệ trên Plane
- KINDU-4823 (`[cashflow-vouchers] 5. V2 làm chủ cấn trừ + sao kê + hạch toán`), 26/27 task Done: đợt này là phần tiếp theo, tạo Story mới liên kết tới nó. Task 3.0.2 còn Todo (chỉ còn staging, anh không cần) sẽ được đóng cùng Story.
- Tiền lệ "tách bảng hóa đơn" (`finance_invoices`) đã nằm trong mục Hoãn của plan đợt trước. Hôm nay anh quyết bỏ hoãn.

## Hiện trạng đo được (erp_demo, chỉ đọc)
| Bảng V1 | Dòng | File V2 chạm (không tính spec) |
| :-- | --: | --: |
| `erp_invoices` | 4.940 | 25 |
| `erp_invoice_items` | 25.458 | 1 (entity) |
| `erp_invoice_adjustment_netoff` | 27 | 4 |
| `erp_invoice_attachments` | 4.129 | 1 (script backfill) |
| `erp_bank_accounts` / `erp_cash_books` | 3 / 3 | 11 / 11 |
| `erp_bank_account_balances` / `erp_cash_book_balances` | 3 / 0 | 1 |
| `erp_bank_statement_files` | 9 | 1 |

- Entity V2 `FinanceInvoice`/`FinanceInvoiceItem` đã kế thừa `BaseInvoiceEntity`/`BaseInvoiceItemEntity` trong `src/v2/core/invoices-core`; chỉ khác tên bảng. Các entity ngân hàng/sổ quỹ V2 đang **re-export entity V1** (`cashflow-vouchers-management/legacy/legacy-cashflow-masters.ts`).
- FK từ bảng V2 sang bảng V1: `cashflow_vouchers_management.bank_account_id → erp_bank_accounts`, `cash_book_id → erp_cash_books`, `cashflow_invoice_links.invoice_id → erp_invoices` (34 dòng). Sổ cấn trừ `finance_netoff_allocations` (7.519 dòng) trỏ id hóa đơn không có FK.
- V2 còn import code V1 ở phạm vi này: `@/erp-invoices-core` (tax-status helper, `InvoiceBranchService`, debts-unallocated helper, `ErpInvoicesCoreModule`) và `@/bank-transactions-core` (3 parser TCB/BIDV/Cash, bank-statement-excel.builder, constants, 5 entity + 5 DTO, `BankTransactionsCoreModule`), khoảng 13 file V2.
- Ngoài phạm vi đợt này, đã đo để biết: `kgara-api-core` (39 file V2, garage), `module-config` (8 file, `cases-garage`), `erp_business_partners`, `erp_chart_of_accounts`, `erp_journal_entries`, `erp_attachments`, `erp_users`.

## 📝 Spec
- **Mục tiêu**: toàn bộ module V2 về hóa đơn và sao kê chỉ đọc/ghi bảng `finance_*` riêng và không import code V1; phần dữ liệu cũ chuyển sang V2 bằng script migrate làm sau.
- **Phạm vi**: bảng `finance_invoices`, `finance_invoice_items`, `finance_invoice_adjustments`, `finance_bank_accounts`, `finance_cash_books`, `finance_bank_account_balances`, `finance_cash_book_balances`, `finance_statement_files`; mọi SQL và entity V2 chạm các bảng đó; copy code helper/parser V1 mà V2 đang import sang V2; spec biên.
- **Ngoài phạm vi (đợt sau)**: `cases-garage/legacy-source` và `kgara-api-core` (garage), `module-config`, đối tác, danh mục tài khoản, bút toán, `erp_attachments`/`erp_invoice_attachments` (file đính kèm hóa đơn của V2 chạy qua `file-attachments-management`, xem Task 2.3.2), script migrate V1 → V2 (Phase 4, chỉ lập khung ở đợt sau).
- **Không đụng V1**: bảng `erp_*` và code V1 giữ nguyên, V1 vẫn nhập hóa đơn và xem như cũ. Code V1 được copy sang V2, không di chuyển (đúng quy tắc không tách file V1).

### Tiêu chí chấp nhận
- `AC-1`: 8 bảng `finance_*` tồn tại, cấu trúc cột trùng entity V2, migration có `down()`.
- `AC-2`: ngân hàng, sổ quỹ, số dư, file sao kê có đủ dòng (copy từ V1, giữ id) để `cashflow_vouchers_management` còn nguyên và FK trỏ sang bảng `finance_*`.
- `AC-3`: V2 không còn tên bảng `erp_invoices`, `erp_invoice_items`, `erp_invoice_adjustment_netoff`, `erp_invoice_attachments`, `erp_bank_accounts`, `erp_cash_books`, `erp_bank_account_balances`, `erp_cash_book_balances`, `erp_bank_statement_files` (trừ `cases-garage/legacy-source`, ghi danh sách cho phép trong spec).
- `AC-4`: V2 (trừ `cases-garage/legacy-source`) không import `@/erp-invoices-core` hay `@/bank-transactions-core`.
- `AC-5`: V2 tạo, sửa, xóa hóa đơn và cấn trừ được trên bảng trống; danh sách hóa đơn trống không lỗi.
- `AC-6`: id giữ nguyên khi copy, nên sau này migrate hóa đơn thì `cashflow_invoice_links` (34 dòng) và sổ cấn trừ (7.519 dòng) tự nối lại, không phải sửa.
- `AC-7`: smoke V2 trên demo PASS: tài khoản ngân hàng/sổ quỹ liệt kê được, nhập sao kê, tạo hóa đơn mới rồi cấn trừ rồi đảo.

## ⚠️ User Review Required
- **Breaking có chủ ý**: sau khi deploy, V2 thấy 0 hóa đơn cho tới khi có script migrate; liên kết dòng tiền cũ (34) và 7.519 cặp cấn trỏ vào hóa đơn chưa có nên không hiện. Dữ liệu V1 không bị xóa hay sửa. Chỉ `admin-*` thấy V2 nên chấp nhận (anh đã xác nhận).
- **Hóa đơn mới nhập ở V1 không xuất hiện ở V2** cho tới khi migrate. Đây là hệ quả của "V2 độc lập", không phải lỗi.
- **Copy code**: ~1.100 dòng parser/excel/constants V1 nhân đôi sang V2 cho tới khi tắt V1.
- **Ngân hàng, sổ quỹ copy một lần trong migration** (khoảng 15 dòng, giữ id) vì sao kê V2 đã trỏ FK vào chúng; không để trống được. V1 sửa danh mục này sau đó sẽ không tự sang V2.

## ❓ Open Questions (giả định đã chọn, anh sửa nếu khác)
- [ ] `[CẦN LÀM RÕ]` `erp_invoice_attachments` (4.129 dòng): giả định V2 dựa vào `file-attachments-management` (bảng V2 riêng), nên chỉ xóa script `backfill-invoice-files.*` đang đọc `erp_invoice_attachments` và `erp_invoices`; việc nạp lại thuộc script migrate sau.
- [ ] `[CẦN LÀM RÕ]` `cases-garage/legacy-source` còn đọc `erp_invoices` và `erp_bank_accounts`: giả định để nguyên (garage làm đợt sau, đã nằm ngoài phạm vi) và cho vào danh sách cho phép của spec; khi hóa đơn V2 trống, khung hóa đơn hồ sơ garage (đọc V1) vẫn chạy bằng bảng V1 như cũ.
- [x] Staging và Klotus: bỏ (anh xác nhận). Chỉ demo và production; production deploy khi anh yêu cầu.

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart LR
  V1[(erp_* V1 giữ nguyên)] -. một lần: copy 15 dòng danh mục, giữ id .-> M[finance_bank_accounts, cash_books, balances, statement_files]
  V1 -. sau này: script migrate, giữ id .-> I[finance_invoices, items, adjustments]
  M --> C[cashflow_vouchers_management FK]
  I --> L[cashflow_invoice_links FK NOT VALID]
  I --> N[finance_netoff_allocations không FK]
  C --> N
```

### Database
- `finance_invoices`, `finance_invoice_items`, `finance_invoice_adjustments`: `CREATE TABLE ... (LIKE <bảng V1> INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES)` rồi đổi tên constraint/index theo `finance_*` và thêm FK nội bộ (`items.invoice_id → finance_invoices ON DELETE CASCADE`, `adjustments.original_invoice_id/adjusting_invoice_id`). Bắt đầu trống.
- Danh mục: `finance_bank_accounts`, `finance_cash_books`, `finance_bank_account_balances`, `finance_cash_book_balances`, `finance_statement_files`: cùng cách tạo rồi `INSERT ... SELECT` từ bảng V1, giữ id, `ON CONFLICT (id) DO NOTHING`.
- Đổi FK: `cashflow_vouchers_management.bank_account_id/cash_book_id` trỏ `finance_bank_accounts/finance_cash_books`; `cashflow_invoice_links.invoice_id` trỏ `finance_invoices` bằng `ADD CONSTRAINT ... NOT VALID` (cho phép 34 dòng cũ tới khi migrate, ép dòng mới); `VALIDATE CONSTRAINT` ở bước migrate sau.
- Một migration, `down()` đưa FK về bảng V1 rồi `DROP` bảng `finance_*` (an toàn vì V1 không bị sửa).
- Đối chiếu cột thật qua `information_schema` trước khi viết (DB-First); không đoán cột.

### Code
- Entity: `FinanceInvoice`, `FinanceInvoiceItem` đổi tên bảng; tạo entity V2 mới (copy từ V1) cho 5 danh mục ở `cashflow-vouchers-management/entities/`, thay `legacy/legacy-cashflow-masters.ts`.
- SQL: thay tên bảng ở 25 file hóa đơn và 11 file danh mục (danh sách ở Phase 2); logic không đổi.
- Code V1 đang import: copy sang V2 theo mẫu
  - `invoice-tax-status.helper` → `v2/core/invoices-core/helpers/`
  - `invoice-debts-unallocated.helper` → `netoff-flow-finance/helpers/`
  - `InvoiceBranchService` → dùng `invoices-finance/helpers/invoice-branch.helper.ts` (V2 đã có), hoặc service V2 nhỏ
  - 3 parser + `bank-statement-excel.builder` + `cashflow-attributes.constants` → `cashflow-vouchers-management/parsers|helpers`
- Bỏ `ErpInvoicesCoreModule`, `BankTransactionsCoreModule` khỏi `netoff-flow-finance.module.ts`; kiểm provider nào module thật sự cần khi bỏ.

### Rollback
Revert commit code và chạy `down()` migration. V1 không bị đụng nên không mất dữ liệu.

## 📋 Task Breakdown

### Phase 1: Database
- [ ] **1.1.1** Đọc `.env`, `SELECT current_database();` báo tên DB; đo cột thật của 8 bảng V1 và đối chiếu với `BaseInvoiceEntity`/`BaseInvoiceItemEntity` và 5 entity danh mục. DoD: bảng khác biệt cột (nếu có) ghi vào plan. Verification: truy vấn `information_schema` (chỉ đọc).
- [ ] **1.2.1** [NEW] `src/migrations/20261216100000-create-finance-invoice-tables.ts` (+spec): 3 bảng hóa đơn trống kèm FK nội bộ và index. Verification: `bunx jest src/migrations/20261216100000-create-finance-invoice-tables.spec.ts`.
- [ ] **1.2.2** [NEW] `src/migrations/20261216101000-create-finance-cashflow-masters.ts` (+spec): 5 bảng danh mục, copy dữ liệu, đổi FK của `cashflow_vouchers_management` và `cashflow_invoice_links` (`NOT VALID`). Verification: `bunx jest` spec tương ứng.
- [ ] **1.2.3** Chạy migration trên `erp_demo` (sau `OK` riêng khi tới bước này, báo tên DB). Verification: `bun run migration:run`, đếm dòng các bảng danh mục khớp V1, `finance_invoices` = 0.

### Phase 2: API
**2.1 Entity và danh mục**
- [ ] **2.1.1** [MODIFY] `invoices-finance/entities/finance-invoice.entity.ts`, `finance-invoice-item.entity.ts`: đổi tên bảng. Verification: `bunx tsc --noEmit`.
- [ ] **2.1.2** [NEW] 5 entity + 5 DTO danh mục ở `cashflow-vouchers-management/{entities,dto}/`; [DELETE] `legacy/legacy-cashflow-masters.ts`; sửa import ở các service dùng nó. Verification: `bunx jest src/v2/modules/cashflow-vouchers-management`.

**2.2 SQL hóa đơn → `finance_*`** (mỗi task: DoD `grep` tên bảng V1 rỗng ở file; Verification `bunx jest <thư mục>`)
- [ ] **2.2.1** `netoff-flow-finance/helpers/{netoff-flow,netoff-target,netoff-partner,reconciliation}.sql.ts` (gồm `erp_invoice_adjustment_netoff` → `finance_invoice_adjustments`).
- [ ] **2.2.2** `cashflow-links-flow-finance/{helpers/finance-invoice-link.sql.ts,adapters/finance-invoice-link.adapter.ts}`; `cashflow-vouchers-management/helpers/{cashflow-management-links,cashflow-management-export}.sql.ts`.
- [ ] **2.2.3** `posting-flow-finance/adapters/{invoice-posting-source,cashflow-posting-source}.adapter.ts`; `posting-rules-finance/services/posting-rule-coverage.service.ts`; `invoices-finance/helpers/invoice-netoff.helper.ts`.
- [ ] **2.2.4** `core/business-partners-core/services/erp-business-partner-invoice-sync.service.ts`; `file-attachments-management/services/{file-attachment-query,file-key-reference.sources,legacy-file-registrar}.service|.ts`; [DELETE] `file-attachments-management/scripts/backfill-invoice-files.{ts,sql.ts}`; sửa comment `base-file-attachment.entity.ts`.

**2.3 SQL danh mục sao kê → `finance_*`**
- [ ] **2.3.1** `cashflow-vouchers-management/services/{cashflow-master-balance,cashflow-import,cashflow-management-query,cashflow-management-export,cashflow-management-command}.service.ts`, `helpers/{cashflow-master.sql,cashflow-management-export.sql,cashflow-management-columns}.ts`.
- [ ] **2.3.2** `posting-flow-finance/adapters/cashflow-posting-source.adapter.ts` (phần bank/cash), `branches-management/services/branch-reference.service.ts` (+spec 9 truy vấn).

**2.4 Gỡ import code V1**
- [ ] **2.4.1** Copy `invoice-tax-status.helper`, `invoice-debts-unallocated.helper`, branch helper sang V2 (+spec của nó); sửa 7 file V2 đang import `@/erp-invoices-core` và bỏ `ErpInvoicesCoreModule` khỏi `netoff-flow-finance.module.ts`. Verification: `bunx jest src/v2/modules/netoff-flow-finance src/v2/modules/posting-flow-finance`.
- [ ] **2.4.2** Copy 3 parser, `bank-statement-excel.builder`, `cashflow-attributes.constants` sang `cashflow-vouchers-management`; sửa `legacy/legacy-statement-*.ts`, `reconciliation-workbook.helper.ts`; bỏ `BankTransactionsCoreModule`. [DELETE] `legacy/` còn lại sau khi chuyển. Verification: `bunx jest src/v2/modules/cashflow-vouchers-management src/v2/modules/netoff-flow-finance`.

**2.5 Chặn tái phạm**
- [ ] **2.5.1** [MODIFY] `netoff-flow-finance/v2-legacy-tables-boundary.spec.ts`: mở rộng danh sách tên cấm (9 tên ở AC-3), thêm kiểm import `@/erp-invoices-core` và `@/bank-transactions-core`, danh sách cho phép chỉ gồm `cases-garage/legacy-source/`. Verification: `bunx jest src/v2/modules/netoff-flow-finance/v2-legacy-tables-boundary.spec.ts`.

### Phase 3: QC
- [ ] **3.1.1** `bunx tsc --noEmit`, rồi `bunx jest` các thư mục: invoices-finance, netoff-flow-finance, cashflow-*, posting-*, file-attachments-management, branches-management, business-partners-core.
- [ ] **3.1.2** Smoke trên API chạy riêng (cổng trống, `E2E_API_URL` đúng IP, tài khoản `ai-test-*`, DB demo đã báo tên): `test/smoke/` các file cashflow, netoff, hóa đơn; thêm mục tạo hóa đơn V2 → cấn trừ → đảo. Dừng API do em mở.
- [ ] **3.2.1** Skill module: `invoices-finance`, `netoff-flow-finance`, `cashflow-vouchers-management`, `cashflow-links-flow-finance`, `posting-flow-finance`, `file-attachments-management`; `/sync-agents`; kiểm AFFiNE (đã tìm: không có note module này, ghi trong báo cáo).
- [ ] **3.2.2** Final Gate: commit → `git pull --rebase github-industries erp-master` → push → CI xanh. Production: chỉ khi anh yêu cầu, và chạy migration theo thứ tự riêng.

### Phase 4 (không làm ở đợt này): script migrate V1 → V2
Khung `scripts/migrate-v1-invoices-to-finance.ts` (dry-run mặc định, giữ id, `ON CONFLICT DO NOTHING`, rồi `VALIDATE CONSTRAINT`). Lập plan riêng.

## Truy vết AC → Task → Verification
| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 1.1.1, 1.2.1, 1.2.2 | jest spec migration; đối chiếu cột |
| AC-2 | 1.2.2, 1.2.3 | đếm dòng demo khớp V1; FK mới |
| AC-3 | 2.1.1–2.3.2, 2.5.1 | spec biên + `grep` tên bảng rỗng |
| AC-4 | 2.4.1, 2.4.2, 2.5.1 | spec biên (import) |
| AC-5 | 2.2.x, 3.1.2 | jest + smoke bảng trống |
| AC-6 | 1.2.2 | spec migration (id giữ, FK `NOT VALID`) |
| AC-7 | 3.1.2 | smoke demo |

## Rủi ro
- **Migration FK trên bảng đang dùng**: đổi FK của `cashflow_vouchers_management` cần khóa ngắn; chạy ngoài giờ cao điểm trên production.
- **`LIKE ... INCLUDING INDEXES`** tạo tên index tự sinh: migration đổi tên rõ ràng để `down()` và migration sau không va chạm.
- **Bỏ `ErpInvoicesCoreModule`/`BankTransactionsCoreModule`** có thể làm mất provider mà module V2 vô tình dựa vào: phát hiện bằng `tsc` và jest ở 2.4.x.
- **Copy parser 1.100 dòng**: có thể vượt ngưỡng file V2 (Service 500, Engine 800); nếu có thì tách theo `/erp-api-structure` ngay trong task chuyển.
- **Production**: chưa chạy gì; mọi ghi DB cần `OK` riêng và báo `SELECT current_database();`.

## ⏸️ Session Checkpoint
- **Active Task**: 3.2.2 (commit, push, CI)
- **Tiến độ**: Done 1.1.1 → 3.2.1. Migration đã chạy trên `erp_demo` (8 bảng `finance_*`; hóa đơn 0 dòng, danh mục khớp V1; FK `cashflow_invoice_links` NOT VALID). Jest `src/v2` 687 suite pass; smoke cấn trừ ALL PASS, smoke sao kê 21/24 (3 FAIL là do liên kết cũ trỏ hóa đơn V1 chưa migrate, đúng thiết kế).
- **Chưa làm**: commit/push, CI, deploy production (chỉ khi anh yêu cầu), Phase 4 script migrate V1 → V2.
- **Còn dùng V1**: `cases-garage/legacy-source`, helper QR garage `kgara-api-core`, `ErpChartOfAccount`.
