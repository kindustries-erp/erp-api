---
name: bank-statement
description: Module tri thức Quản lý Sao kê Ngân hàng & Sổ quỹ Tiền mặt (Bank Statements & Cash Books) trong erp-api (bank-transactions-core). Chứa toàn bộ database schema, entities, DTOs, API endpoints, logic import/parser sao kê BIDV/TCB/Sổ quỹ, đối soát, định khoản và hạch toán kế toán.
---

# 📦 Module Tri Thức: Sao Kê Ngân Hàng & Sổ Quỹ Tiền Mặt (`bank-statement`) - Backend (`erp-api`)

## 1. Tổng quan Nghiệp vụ

Module `bank-statement` (đặt tại `src/bank-transactions-core/`) là trung tâm quản trị toàn bộ dòng tiền vật lý (tiền gửi ngân hàng và tiền mặt tại quỹ) của doanh nghiệp trong ERP.

### 1.1. Các tính năng cốt lõi:
- **Quản lý Master Data Tài khoản & Sổ quỹ**:
  - Quản lý danh mục Tài khoản Ngân hàng (`erp_bank_accounts`) và Sổ Quỹ Tiền mặt (`erp_cash_books`) theo từng Chi nhánh (`branch_id`).
  - Quản lý số dư đầu kỳ (`erp_bank_account_balances`, `erp_cash_book_balances`) theo mốc thời gian (`period_date`).
  - Lưu vết chứng từ file sao kê gốc (`erp_bank_statement_files`).
- **Import & Parser Sao kê Tự động**:
  - Hỗ trợ đa dạng ngân hàng: BIDV (Excel `.xlsx`), Techcombank (CSV / Excel `.xlsx`), Sổ quỹ tiền mặt nội bộ (Excel `.xlsx`).
  - Thuật toán nhận diện trùng lặp thông minh (Deduplication) theo Số tham chiếu (`referenceNumber`) hoặc bộ 4 thông số (`transDate` + `debit` + `credit` + `description`).
  - Hỗ trợ cơ chế Rollback theo lô (`importBatchId`).
- **Quản lý Sổ giao dịch Dòng tiền (`erp_bank_transactions`)**:
  - Phân loại rõ `sourceType`: `'BANK'` hoặc `'CASH'`.
  - Phân loại luồng tiền: `IN` (Tiền vào / `creditAmount`) vs `OUT` (Tiền ra / `debitAmount`).
  - Gắn nhãn phân loại chi phí/thu nhập (`sys_entity_tags`).
- **Đối soát & Định khoản Kế toán Kép (Double-entry Posting & Zero-Accounting UX)**:
  - Hạch toán trực tiếp sang Sổ Nhật ký Chung (`erp_journal_entries` & `erp_journal_entry_lines`).
  - **Tài khoản Treo Mặc định `T0001`**: Mọi giao dịch sao kê ngân hàng / tiền mặt khi chưa có tài khoản đối ứng cụ thể sẽ tự động dùng tài khoản treo `T0001` (hoặc alias `0001`).
  - **Tự động Chuyển Đổi Đối ứng khi Cấn trừ (Smart Net-Off Accounting)**:
    - Khi cấn trừ với Hóa đơn Mua vào (`IN`): Chiều đối ứng `T0001` tự động biến đổi thành `331` (Phải trả NCC).
    - Khi cấn trừ với Hóa đơn Bán ra (`OUT`): Chiều đối ứng `T0001` tự động biến đổi thành `131` (Phải thu KH).
    - Khi tháo gỡ cấn trừ: Chiều đối ứng tự động hoàn nguyên về `T0001`.
    - Phần tiền còn lại (nếu có): Tiếp tục treo ở `T0001`.
  - **Guard An Toàn `ENABLE_LIVE_AUTO_POSTING`**: Hệ thống kiểm tra biến môi trường; nếu chưa bật và giao dịch chưa từng có bút toán trước đó, hệ thống sẽ không tự tiện ghi live vào Nhật ký chung nhằm phục vụ an toàn trong giai đoạn backfill số liệu lịch sử.

---

## 2. Database Schema & Quan hệ Dữ liệu

### 2.1. Sơ đồ Quan hệ Bảng (Data Relations)

```text
erp_branches (Chi nhánh)
  ├── 1:N ── erp_bank_accounts (Tài khoản ngân hàng)
  │            ├── 1:N ── erp_bank_account_balances (Số dư đầu kỳ)
  │            └── 1:N ── erp_bank_transactions (Giao dịch ngân hàng)
  └── 1:N ── erp_cash_books (Sổ quỹ tiền mặt)
               ├── 1:N ── erp_cash_book_balances (Số dư đầu kỳ quỹ)
               └── 1:N ── erp_bank_transactions (Giao dịch tiền mặt)

erp_bank_transactions (Sổ giao dịch dòng tiền)
  ├── N:1 ── erp_chart_of_accounts (Tài khoản kế toán đối ứng)
  ├── 1:N ── erp_invoice_voucher_netoff (Cấn trừ hóa đơn VAT)
  └── 1:N ── sys_entity_tags (Tag phân loại dòng tiền)
```

### 2.2. Chi tiết các Bảng Database:

#### A. Bảng `erp_bank_accounts` (Tài khoản ngân hàng doanh nghiệp)
| Tên Cột | Kiểu Dữ Liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `default: gen_random_uuid()` | Khóa chính |
| `branch_id` | `uuid` | `FK -> erp_branches(id)`, `NOT NULL` | Chi nhánh sở hữu |
| `accounting_account_id` | `uuid` | `FK -> erp_chart_of_accounts(id)`, `NULL` | Tài khoản hạch toán mặc định (vd: 1121) |
| `bank_code` | `varchar(50)` | `NOT NULL` | Mã ngân hàng (vd: `BIDV`, `TCB`, `VCB`) |
| `bank_name` | `varchar(255)` | `NOT NULL` | Tên ngân hàng đầy đủ |
| `account_number`| `varchar(50)` | `NOT NULL` | Số tài khoản ngân hàng |
| `account_name` | `varchar(255)` | `NOT NULL` | Tên chủ tài khoản |
| `currency` | `varchar(10)` | `default: 'VND'` | Loại tiền tệ |
| `is_active` | `boolean` | `default: true` | Trạng thái hoạt động |
| `is_deleted` | `boolean` | `default: false` | Cờ xóa mềm |
| `created_at` / `updated_at` | `timestamp` | `NOT NULL` | Thời gian tạo/cập nhật |

#### B. Bảng `erp_cash_books` (Sổ quỹ tiền mặt)
| Tên Cột | Kiểu Dữ Liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `default: gen_random_uuid()` | Khóa chính |
| `branch_id` | `uuid` | `FK -> erp_branches(id)`, `NOT NULL` | Chi nhánh sở hữu |
| `accounting_account_id` | `uuid` | `FK -> erp_chart_of_accounts(id)`, `NULL` | Tài khoản hạch toán mặc định (vd: 1111) |
| `name` | `varchar(255)` | `NOT NULL` | Tên sổ quỹ tiền mặt (vd: Quỹ tiền mặt VP Chính) |
| `currency` | `varchar(10)` | `default: 'VND'` | Tiền tệ |
| `is_active` | `boolean` | `default: true` | Trạng thái hoạt động |
| `is_deleted` | `boolean` | `default: false` | Cờ xóa mềm |

#### C. Bảng `erp_bank_transactions` (Sổ nhật ký giao dịch Ngân hàng & Tiền mặt)
| Tên Cột | Kiểu Dữ Liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `default: gen_random_uuid()` | Khóa chính |
| `source_type` | `varchar(10)` | `NOT NULL` (`'BANK'` \| `'CASH'`) | Nguồn giao dịch |
| `bank_account_id` | `uuid` | `FK -> erp_bank_accounts(id)`, `NULL` | Khóa ngoại tài khoản ngân hàng |
| `cash_book_id` | `uuid` | `FK -> erp_cash_books(id)`, `NULL` | Khóa ngoại sổ quỹ tiền mặt |
| `branch_id` | `uuid` | `FK -> erp_branches(id)`, `NOT NULL` | Chi nhánh |
| `stt` | `int` | `NULL` | Số thứ tự dòng trên sao kê gốc |
| `trans_date` | `timestamp` | `NOT NULL` | Ngày giờ phát sinh giao dịch |
| `efd_date` | `timestamp` | `NULL` | Ngày hiệu lực (Effective Date) |
| `reference_number` | `varchar(255)` | `NULL` | Số tham chiếu / Mã giao dịch ngân hàng (FT, Ref) |
| `debit_amount` | `numeric(18,4)`| `default: 0` | Số tiền Ghi Nợ (Tiền chi ra khỏi tài khoản) |
| `credit_amount`| `numeric(18,4)`| `default: 0` | Số tiền Ghi Có (Tiền thu vào tài khoản) |
| `balance` | `numeric(18,4)`| `NULL` | Số dư lũy kế tại thời điểm giao dịch |
| `seq_no` | `varchar(255)` | `NULL` | Mã định danh trình tự (Sequence Number) |
| `description` | `text` | `NULL` | Diễn giải ngân hàng (nội dung chuyển khoản gốc từ sao kê). **Chỉ đọc** trên ERP: không cho sửa qua `PATCH /transactions/:id`, không bị ghi đè khi hạch toán |
| `note` | `text` | `NULL` | **Ghi chú ERP** (do người dùng nhập tay, vd. "hoàn ứng"). Sửa qua `PATCH /transactions/:id`; là nguồn diễn giải bút toán (`note \|\| description`) khi refresh bút toán. Thay thế cột `accounting_description` đã bị xóa bởi migration `20261026100000-ReplaceAccountingDescriptionWithNoteOnBankTransactions.ts` |
| `correspondent_account`| `varchar(255)` | `NULL` | Số tài khoản đối ứng (bên gửi/nhận) |
| `correspondent_name` | `varchar(255)` | `NULL` | Tên đối tác / Người thụ hưởng đối ứng |
| `correspondent_bank` | `varchar(255)` | `NULL` | Ngân hàng của đối tác |
| `correspondent_accounting_account_id` | `uuid` | `FK -> erp_chart_of_accounts(id)`, `NULL` | Tài khoản kế toán đối ứng (vd: 331, 131) |
| `category_id` | `uuid` | `FK -> erp_module_categories(id)`, `NULL` | Danh mục phân loại giao dịch (`module_key = 'BANK_TXN'`) |
| `import_batch_id` | `varchar(50)` | `NULL` | Mã UUID của đợt upload file sao kê |
| `is_deleted` | `boolean` | `default: false` | Cờ xóa mềm (hoặc khi rollback batch) |

#### D. Bảng `erp_bank_statement_files` & `erp_bank_account_balances` / `erp_cash_book_balances`
- `erp_bank_statement_files`: Lưu vết file tải lên (`branch_id`, `bank_account_id`, `cash_book_id`, `period_date`, `file_id`, `note`).
- `erp_bank_account_balances` / `erp_cash_book_balances`: Lưu số dư đầu kỳ (`period_date`, `opening_balance`, `currency`, `note`).

---

### 2.x Đối tượng sao kê (`partner_id`)
- Cột `erp_bank_transactions.partner_id` (uuid, NULL, FK → `erp_business_partners.id`, `ON DELETE SET NULL`, index `IDX_erp_bank_txn_partner_id`). Migration `20261027100000-AddPartnerIdToBankTransactions` (đã chạy trên `erp_greenway_production` ngày 2026-10-26). Entity: `partnerId` + `partner` (ManyToOne `ErpBusinessPartner`).
- Ghi qua `PATCH /transactions/:id`: `partnerId` (uuid, `null` để bỏ) hoặc `invoicePartner: { taxCode, name, partnerType }` (backend tìm/tạo đối tác theo MST, không có MST thì theo tên, rồi gán). Lọc/tìm/sắp xếp/column-options khóa `partner` **giữ nguyên là tên đối tác đối ứng** (`correspondentName`); khóa đối tượng mới là `businessPartner` (`bizPartner.name`).
- Hạch toán (`refreshJournalEntriesForBankTransaction`): phần tiền chưa cấn trừ của dòng **có** đối tượng vào 131 (thu) / 331 (chi); không có đối tượng giữ T0001. `correspondentAccountingAccountId` do người dùng chọn vẫn ưu tiên cao nhất.
- Cấn trừ không tự gán đối tượng (chỉ backfill mới làm).
- Backfill (`scripts/backfill-bank-partner-from-netoff.ts [--from --to]`): chỉ gán khi mọi hóa đơn cấn trừ của dòng có cùng MST và đối tác đã tồn tại; bỏ qua HĐ khác MST, HĐ không MST (khách lẻ). Dry-run mặc định, `--apply --confirm=<DB> --backup=<csv>`.
- Đã chạy 2026-10-26 trên `erp_greenway_production`: đồng bộ tạo 343 đối tác (115 khách, 228 NCC); backfill gán 886 dòng; kiểm tra 985 dòng đã gán: 0 lệch MST.
- Bảng sao kê (web v1 và drawer xuất v2): cột `businessPartner` (header filter, dùng `bizPartner.name`) nằm sau Ghi chú, trong nhóm Phân loại & Ghi chú của preset overview/audit/full.
- Excel: cột `Đối tượng` (nhóm Aqua) ngay sau `Ghi chú`, tổng 25 cột. Các cột HĐ cấn trừ dịch sang phải một vị trí: Chi nhánh GD là cột 18, khối HĐ bắt đầu cột 19, cột tổng tiền HĐ là cột 25 (công thức `SUBTOTAL(9, Y…)`). Ô chọn Đối tượng trong drawer nằm trong section Thông tin chung (prop `partnerField`).

### 2.x Thuộc tính Phân loại dòng tiền (độc lập module-config)
- **Dọn ghi chú tạm Q1/2026** (`scripts/cleanup-q1-2026-notes.ts`, logic thuần ở `utils/q1-note-cleanup.ts`): dòng "Bồi thường bảo hiểm" đổi thành mục đích "Khách hàng thanh toán" với ghi chú `Bảo hiểm`; dòng khác đã phân loại có ghi chú tạm thì xoá ghi chú. Dòng đã là `Bảo hiểm` được giữ nguyên (chạy lại an toàn). Dry-run mặc định, `--apply --confirm=<DB>` để ghi, `--backup=<csv>` xuất trạng thái cũ trước khi ghi.
- **Backfill theo kỳ** (`scripts/classify-bank-period.ts --from=YYYY-MM-DD --to=YYYY-MM-DD`, dùng cho Q2/2026 trở đi): chỉ ghi dòng đang NULL cả hai cột. Thứ tự: (1) rule nội dung `utils/cashflow-rule-classifier.ts`; bảo hiểm → `OPERATING/CUSTOMER_PAYMENT` + ghi chú `Bảo hiểm`; (2) nếu rule không khớp thì theo hướng HĐ cấn trừ liên kết (`utils/cashflow-invoice-link-classifier.ts`: HĐ OUT ↔ tiền vào → `CUSTOMER_PAYMENT`, HĐ IN ↔ tiền ra → `SUPPLIER_PAYMENT`, lệch hướng → NULL); (3) còn lại giữ NULL và ghi chú nối thêm `; check lại`. Ghi chú: chỉ bỏ câu hỏi "Thu tiền của đối tượng nào? Hóa đơn số bao nhiêu?" (`utils/temp-note-question.ts`), phần còn lại giữ nguyên. Rule đã thêm: `HOMEBANKING`/`PHI QLTK` → `BANK_FEE`, `DIEN NUOC` → `OPEX`; Q3: `TT POS` (thu → `CUSTOMER_PAYMENT`, chi → `BANK_FEE`, cờ `flagForCheck` nối `check lại`), `CHUYEN TIEN NOI BO` → `INTERNAL_TRANSFER`, `CONG DOAN`/`KPCD` → `SOCIAL_INSURANCE`, chi đúng 110.000 với nội dung chỉ là số TK (886111) → `BANK_FEE`. Dry-run mặc định, `--apply --confirm=erp_greenway_production --backup=<csv>` để ghi.
  - Kết quả Q2/2026 trên `erp_greenway_production` (đã ghi 2026-10-26): 467 dòng gán (302 thu khách hàng, 41 chi NCC, 28 OPEX, 27 vay, 26 chuyển nội bộ, …), 10 dòng NULL có ghi chú `check lại` chờ kế toán duyệt tay.
  - Kết quả Q3/2026 (đã ghi): 429 dòng gán, 8 dòng NULL có ghi chú `check lại`, 10 dòng POS có ghi chú `check lại`; không có dòng nào sai hướng.
- Hai cột cố định trên `erp_bank_transactions` (nullable, không backfill dữ liệu cũ, không FK, không đi qua `erp_module_categories`/EAV):
  - `cashflow_classification` varchar(50) — `OPERATING` | `INVESTING` | `FINANCING` | `OTHER` (không có `INTERNAL_TRANSFER`; mục này nằm ở Mục đích)
  - `cashflow_purpose` varchar(50) — 19 giá trị, **phụ thuộc Phân loại** (cascading, không có migration riêng; ánh xạ nằm trong code):
    - `OPERATING`: `CUSTOMER_PAYMENT`, `SUPPLIER_PAYMENT`, `SALARY`, `TAX`, `SOCIAL_INSURANCE`, `BANK_FEE`, `RENT`, `INSURANCE_CLAIM`, `ADVANCE`, `REFUND`, `OPEX`, `OTHER`
    - `INVESTING`: `ASSET_PURCHASE`, `ASSET_DISPOSAL`, `INVESTMENT`, `INTEREST_INCOME`, `OTHER`
    - `FINANCING`: `LOAN`, `CAPITAL`, `OTHER`
    - `OTHER`: `INTERNAL_TRANSFER`, `OTHER`
  - Backfill sao kê Q1/2026: `src/bank-transactions-core/scripts/classify-q1-2026.ts` (dry-run mặc định; `--apply --confirm=<tên DB>` mới ghi, chỉ UPDATE dòng đang NULL). Rule thuần nằm ở `utils/cashflow-rule-classifier.ts` (vay theo tên, bảo hiểm chỉ tiền vào, chuyển nội bộ theo "chuyển vốn nội bộ"/số TK, lô "CHUYEN TIEN THEO LO EMB" là khách hàng).
  - Quy tắc: Mục đích không thuộc Phân loại đã lưu (hoặc có Mục đích mà Phân loại rỗng) → `400 Mục đích không thuộc Phân loại đã chọn.` Kiểm tra trên giá trị đã gộp khi PATCH. Phía Web khóa ô Mục đích khi chưa chọn Phân loại và tự xóa Mục đích khi đổi sang nhóm không hợp lệ.
  - Nguồn: `constants/cashflow-attributes.constants.ts` (`CASHFLOW_PURPOSES_BY_CLASSIFICATION`, `isPurposeAllowed`); kiểm tra trong `transaction-accounting.service.ts` (`assertCashflowPair`).
- Index: `IDX_erp_bank_txn_cashflow_classification`, `IDX_erp_bank_txn_cashflow_purpose`.
- Migration: `20261022100000-AddCashflowClassificationPurposeToBankTransactions.ts` (up/down, `IF NOT EXISTS`).
- Nguồn option: hằng số trong `src/bank-transactions-core/constants/cashflow-attributes.constants.ts`; DTO `CreateBankTransactionDto` validate `@IsIn` (cho cả create và update qua `PartialType`).
- Lọc/tìm/sắp xếp/gợi ý cột: `transaction-query.service.ts` nhận key `cashflowClassification`, `cashflowPurpose`, `note`.
- Web (`erp-web`): 3 cột `cashflowClassification`, `cashflowPurpose`, `note` nằm trong preset `overview` và `audit` (`BankStatementsTab/utils.ts`), nhóm cấu hình "Phân loại & Ghi chú".
- Không liên quan `category_id` / `attributes` (module-config).

## 3. Cấu trúc Source Code Backend (`erp-api`)

```text
src/bank-transactions-core/
├── dto/
│   ├── bank-transaction-filter.dto.ts      # DTO lọc đa chiều, tìm kiếm cột, phân trang, sort
│   ├── create-bank-account.dto.ts          # DTO tạo/sửa tài khoản ngân hàng
│   ├── create-cash-book.dto.ts             # DTO tạo/sửa sổ quỹ tiền mặt
│   ├── create-bank-transaction.dto.ts      # DTO tạo giao dịch thủ công
│   ├── update-bank-transaction.dto.ts      # DTO cập nhật thông tin giao dịch
│   ├── post-bank-transaction.dto.ts        # DTO hạch toán kế toán (các dòng Nợ/Có)
│   ├── create-bank-account-balance.dto.ts  # DTO số dư tài khoản ngân hàng
│   ├── create-cash-book-balance.dto.ts     # DTO số dư sổ quỹ tiền mặt
│   └── create-bank-statement-file.dto.ts   # DTO lưu vết file sao kê
├── entities/
│   ├── erp_bank_account.entity.ts
│   ├── erp_bank_account_balance.entity.ts
│   ├── erp_cash_book.entity.ts
│   ├── erp_cash_book_balance.entity.ts
│   ├── erp_bank_statement_file.entity.ts
│   └── erp_bank_transaction.entity.ts
├── parsers/
│   ├── bidv.parser.ts                      # Parser file Excel sao kê BIDV
│   ├── tcb.parser.ts                       # Parser file CSV/Excel sao kê Techcombank
│   ├── cash.parser.ts                      # Parser file Excel sổ quỹ tiền mặt
│   └── date-parser.ts                      # Tiện ích chuẩn hoá định dạng ngày
├── services/
│   ├── bank-account-lifecycle.service.ts   # Quản trị vòng đời tài khoản ngân hàng
│   ├── cash-book-lifecycle.service.ts      # Quản trị vòng đời sổ quỹ tiền mặt
│   ├── balance-statement-lifecycle.service.ts # Quản lý số dư đầu kỳ & file sao kê
│   ├── transaction-import.service.ts       # Xử lý upload file, parser, deduplicate & rollback
│   ├── transaction-query.service.ts        # Truy vấn danh sách, chi tiết, filter dropdown options
│   ├── transaction-accounting.service.ts   # Hạch toán kế toán kép, kiểm tra cân đối Nợ/Có
│   └── transaction-analytics.service.ts    # Thống kê báo cáo đối tác & KPI Dashboard
├── bank-transactions-core.controller.ts    # REST API Controller
├── bank-transactions-core.service.ts       # Facade Service điều phối các service chuyên biệt
└── bank-transactions-core.module.ts        # NestJS Module đăng ký providers & entities
```

---

## 4. Danh sách API Endpoints & RBAC Contract

Base Path: `/api/v1/bank-transactions-core`  
Guards: `JwtAuthGuard`, `CoreRbacGuard`

| Phân nhóm | Method | Endpoint | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| **Bank Accounts** | `GET` | `/bank-accounts` | `{ resource: 'bank_statements', action: 'read' }` | Danh sách tài khoản ngân hàng (kèm lọc chi nhánh) |
| | `POST` | `/bank-accounts` | `{ resource: 'bank_statements', action: 'create' }` | Tạo mới tài khoản ngân hàng |
| | `PATCH`| `/bank-accounts/:id` | `{ resource: 'bank_statements', action: 'update' }` | Cập nhật thông tin tài khoản |
| | `DELETE`| `/bank-accounts/:id` | `{ resource: 'bank_statements', action: 'delete' }` | Xóa mềm tài khoản ngân hàng |
| **Cash Books** | `GET` | `/cash-books` | `{ resource: 'cash_statements', action: 'read' }` | Danh sách sổ quỹ tiền mặt |
| | `POST` | `/cash-books` | `{ resource: 'cash_statements', action: 'create' }` | Tạo mới sổ quỹ tiền mặt |
| | `PATCH`| `/cash-books/:id` | `{ resource: 'cash_statements', action: 'update' }` | Cập nhật sổ quỹ |
| | `DELETE`| `/cash-books/:id` | `{ resource: 'cash_statements', action: 'delete' }` | Xóa mềm sổ quỹ |
| **Transactions** | `GET` | `/transactions` | `bank_statements` OR `cash_statements` (`read`) | Danh sách giao dịch (hỗ trợ phân trang, lọc đa cột) |
| | `GET` | `/transactions/:id` | `bank_statements` OR `cash_statements` (`read`) | Chi tiết giao dịch (kèm trạng thái hạch toán & cấn trừ). `description` là diễn giải gốc của ngân hàng (không bị posting ghi đè); mô tả bút toán nằm ở `postingDescription`. |
| | `GET` | `/transactions/:id/traceability-graph` | `bank_statements` OR `cash_statements` (`read`) | Lấy đồ thị mạng lưới chứng từ liên kết đa tầng kèm Zero-Trust RBAC mask. Từ dòng sao kê đi theo: cấn trừ hóa đơn (`erp_invoice_voucher_netoff`), bút toán, và phiếu dịch vụ garage qua `kgara_case_settlements.bank_transaction_id` (kể cả phiếu không có hóa đơn; helper `common/services/document-traceability-garage-case.helper.ts`). Phiếu thu/chi garage (`cashflow_vouchers_garage`) không có node riêng, hiện qua settlement |
| | `GET` | `/transactions/:id/posting` | `bank_statements` OR `cash_statements` (`read`) | Lấy thông tin bút toán kế toán hiện thời |
| | `POST` | `/transactions/:id/net-off-invoices` | `bank_statements` OR `cash_statements` (`update`) | Ghép nối cấn trừ hóa đơn vào giao dịch ngân hàng |
| | `DELETE`| `/transactions/:id/net-off-invoices/:netOffId` | `bank_statements` OR `cash_statements` (`update`) | Gỡ bỏ liên kết cấn trừ hóa đơn |
| | `GET` | `/transactions/column-options` | `bank_statements` OR `cash_statements` (`read`) | Lấy danh sách options duy nhất cho bộ lọc dropdown |
| | `POST` | `/transactions/manual` | `bank_statements` OR `cash_statements` (`create`) | Tạo giao dịch thu/chi thủ công |
| | `PATCH`| `/transactions/:id` | `bank_statements` OR `cash_statements` (`update`) | Cập nhật ghi chú/thông tin đối tác giao dịch |
| | `POST` | `/transactions/:id/post` | `bank_statements` OR `cash_statements` (`update`) | Hạch toán ghi nhận bút toán kế toán |
| | `POST` | `/transactions/:id/unpost` | `bank_statements` OR `cash_statements` (`update`) | Hủy hạch toán bút toán kế toán |
| | `POST` | `/transactions/import` | `bank_statements` OR `cash_statements` (`create`) | Upload file sao kê (Multipart: tối đa 5 file .csv/.xlsx) |
| | `DELETE`| `/transactions/batch/:batchId` | `bank_statements` OR `cash_statements` (`delete`) | Rollback (xóa) toàn bộ giao dịch theo lô import |
| **Balances** | `GET` | `/bank-account-balances` | `{ resource: 'bank_statements', action: 'read' }` | Danh sách số dư đầu kỳ tài khoản ngân hàng. Query `bankAccountId` phải là UUID (`ParseUUIDPipe`): thiếu hoặc sai → 400. Tương tự cho `PATCH/DELETE :id` |
| | `POST` | `/bank-account-balances` | `{ resource: 'bank_statements', action: 'create' }` | Thiết lập số dư đầu kỳ tài khoản ngân hàng |
| | `GET` | `/cash-book-balances` | `{ resource: 'cash_statements', action: 'read' }` | Danh sách số dư đầu kỳ sổ quỹ. Query `cashBookId` phải là UUID (`ParseUUIDPipe`): thiếu hoặc sai → 400. Tương tự cho `PATCH/DELETE :id` |
| | `POST` | `/cash-book-balances` | `{ resource: 'cash_statements', action: 'create' }` | Thiết lập số dư đầu kỳ sổ quỹ |
| **Statement Files** | `GET` | `/statement-files` | `bank_statements` OR `cash_statements` (`read`) | Danh sách file sao kê đã tải lên |
| | `POST` | `/statement-files` | `bank_statements` OR `cash_statements` (`create`) | Ghi nhận metadata file sao kê |
| | `DELETE`| `/statement-files/:id` | `bank_statements` OR `cash_statements` (`delete`) | Xóa file sao kê |

---

## 5. Logic Nghiệp vụ & Thuật toán Trọng tâm

### 5.1. Thuật toán Xử lý Deduplication khi Import Sao kê (`TransactionImportService`)
1. Quét file người dùng upload (`.csv` hoặc `.xlsx`) qua parser tương ứng (BIDV, TCB, hoặc Quỹ tiền mặt).
2. Xác định khung thời gian của các giao dịch trong file: $[\min(\text{transDate}) - 2\text{ ngày}, \max(\text{transDate}) + 2\text{ ngày}]$.
3. Truy vấn các giao dịch hiện có trong DB trong khoảng thời gian hoặc có cùng `referenceNumber`.
4. Sinh khóa định danh giao dịch (Unique Fingerprint Key):
   - Nếu có `referenceNumber`: $\text{Key} = \text{"REF\_"} + \text{referenceNumber}$.
   - Nếu không có: $\text{Key} = \text{transDate (ISO)} + \text{"\_"} + \text{debitAmount} + \text{"\_"} + \text{creditAmount} + \text{"\_"} + \text{description.trim()}$.
5. So sánh từng bản ghi:
   - Nếu chưa có: Thêm vào danh sách tạo mới (`newDtos`).
   - Nếu đã có và có trường dữ liệu thay đổi (số dư, ngày hiệu lực, đối tác): Cập nhật bản ghi (`updateEntities`).
   - Nếu trùng khớp hoàn toàn: Tăng biến đếm bỏ qua (`skippedCount`).
6. Gán `importBatchId = randomUUID()` cho toàn bộ các bản ghi tạo mới để phục vụ tính năng Rollback khi cần.

### 5.2. Nguyên tắc Hạch toán Kế toán Kép (`TransactionAccountingService`)
- Khi người dùng thực hiện `POST /transactions/:id/post`:
  1. Kiểm tra chi nhánh (`branchId`) và tính hợp lệ của từng dòng định khoản.
  2. Bắt buộc mỗi dòng chỉ được có `debit > 0` HOẶC `credit > 0` (không được đồng thời cả 2 hoặc âm).
  3. Kiểm tra tính cân đối tổng thể:
     $$|\sum \text{debit} - \sum \text{credit}| < 0.01$$
  4. Tạo hoặc cập nhật chứng từ `erp_journal_entries` với mã tham chiếu nguồn `sourceId = txn.id`, `sourceType = 'BANK'` hoặc `'CASH'`.

### 5.3. Thuật toán Bộ Lọc Nâng Cao, Sắp Xếp Tự Động & Xử Lý Giá Trị Trống (`TransactionQueryService`)
- **Sắp xếp Tự động Server-Side (Default Server-side Sorting)**:
  - Khi không có tham số sắp xếp từ FE, backend mặc định sắp xếp: `txn.transDate DESC, txn.createdAt DESC`.
  - Hỗ trợ đầy đủ dictionary 14+ cột sort (`transDate`, `thu`, `chi`, `balance`, `netOffAmount`, `remainingAmount`, `account`, `referenceNumber`, `description`, `correspondentName`, `branch`,...) kèm tie-breaker `txn.createdAt DESC`.
- **Lọc Khoảng Ngày Múi Giờ Việt Nam (Timezone-Aware Date Range Filter)**:
  - Do `trans_date` trong database PostgreSQL lưu theo mốc UTC, khi lọc theo khoảng ngày (`startDate` - `endDate`), hệ thống áp dụng chuyển đổi múi giờ chuẩn trong SQL:
    ```sql
    (txn.trans_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= :startDate::date
    AND
    (txn.trans_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= :endDate::date
    ```
  - Đảm bảo các giao dịch diễn ra rạng sáng đầu tháng tiếp theo theo giờ Việt Nam không bị lọt nhầm vào tháng trước do sai lệch múi giờ UTC/GMT+7.
- **Tìm kiếm đa từ khóa & khớp chính xác (`applyMultiKeywordFilter`)**:
  - Dấu chấm phẩy `;`: Tách thành nhiều từ khóa và áp dụng điều kiện `OR` (ví dụ: `BIDV;TCB`).
  - Dấu ngoặc kép `"..."`: Tìm kiếm chính xác từng ký tự (Exact match với `op = '='` hoặc `ILIKE 'text'`), không gắn wildcard `%`.
  - Hỗ trợ tìm kiếm trên các trường số (bỏ qua dấu chấm phẩy phân cách phần nghìn `,` / `.`).
- **Lọc theo giá trị trống `(blank)` (`__BLANK__`)**:
  - Khi `vals` chứa `'__BLANK__'`: Sinh điều kiện `(field IN (:...realVals) OR field IS NULL OR CAST(field AS TEXT) = '')`.
  - Riêng trường Đối tượng HĐ (`invoiceSubject`): Áp dụng `NOT EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff ...)` để tra cứu các giao dịch chưa từng cấn trừ hóa đơn.

### 5.4. Xuất Báo Cáo Excel Ngầm & SSE Realtime Stream (`BankStatementExportBackgroundService`)
- **Kiến trúc Chạy Nền (Non-blocking Background Jobs)**:
  - Xử lý xuất báo cáo Excel sao kê ngân hàng và sổ quỹ tiền mặt dưới nền mà không làm nghẽn Event Loop.
  - Tự động kiểm tra trùng lặp bộ lọc (Deduplication / Reused): Nếu cùng một người dùng yêu cầu xuất cùng bộ lọc trong vòng 24 giờ và file vẫn còn hạn trong bộ nhớ đệm, hệ thống trả về ngay file có sẵn (`reused: true`).
- **Đặt Tên File Thông Minh Theo Số Tài Khoản / Tên Sổ Quỹ**:
  - Khi xuất tài khoản ngân hàng cụ thể: `Sao_ke_[SoTaiKhoan]_[YYYYMMDD_HHmm].xlsx` (vd: `Sao_ke_0391000123456_20260826_1815.xlsx`).
  - Khi xuất tất cả tài khoản ngân hàng: `Sao_ke_tat_ca_tai_khoan_[YYYYMMDD_HHmm].xlsx`.
  - Khi xuất sổ quỹ tiền mặt cụ thể: `So_quy_[TenSoQuy]_[YYYYMMDD_HHmm].xlsx`.
  - Khi xuất tất cả sổ quỹ: `So_quy_tat_ca_[YYYYMMDD_HHmm].xlsx`.
- **Quy Chuẩn Trình Bày Bảng Tính & Bố Cục** (đồng bộ với export Vinfast Parts FIFO):
  - **Tách sheet theo tài khoản**: mỗi tài khoản ngân hàng (hoặc mỗi sổ quỹ) là một sheet riêng, STT đánh lại từ 1, có TỔNG/SUBTOTAL và autofilter riêng. Giao dịch không có tài khoản vào sheet `Khác`. Tên sheet qua `utils/sheet-name.util.ts` (bỏ ký tự cấm `[]:*?/\`, tối đa 31 ký tự, chống trùng bằng hậu tố ` (2)`).
  - **Hàng 1 (TỔNG)**: nhãn `TỔNG` ở cột 1, công thức `SUM(colStart:colEnd)`, nền `FFFFFBEB`, font Calibri 10 Bold `FF78350F`, height `20pt`.
  - **Hàng 2 (SUBTOTAL)**: nhãn `SUBTOTAL (theo bộ lọc)` ở cột 1, công thức `SUBTOTAL(9,colStart:colEnd)`, nền `FFF8FAFC`, font Calibri 10 Italic `FF475569`, height `20pt`. Không có dòng trống dưới cùng.
  - **Border**: thin `FFE2E8F0` cho mọi ô của hàng 1–2 và dữ liệu.
  - **Hàng 3**: dòng phân cách trống (height `10pt`).
  - **Hàng 4 (Header)**: nền `FF334155` (cột ngân hàng), chữ trắng bold 11pt, height `28pt`, căn giữa.
  - **Hàng 5 trở đi**: dữ liệu chi tiết. STT/Mã/Ngày căn giữa, Tên/Diễn giải căn trái, Số tiền căn phải định dạng `#,##0.00`.
  - **Freeze Panes & AutoFilter**: `views = [{ state: 'frozen', ySplit: 4 }]`, autofilter từ hàng 4 đến hàng dữ liệu cuối của từng sheet (không tạo khi sheet không có dữ liệu).
- **API Endpoints Xuất Excel**:
  - `POST /api/v1/bank-transactions-core/export/excel/background`: Khởi tạo tiến trình xuất ngầm.
  - `GET /api/v1/bank-transactions-core/export/excel/background/history`: Lấy danh sách lịch sử các file đã xuất theo phân trang.
  - `GET /api/v1/bank-transactions-core/export/excel/background/:jobId/download`: Tải file `.xlsx` trực tiếp theo jobId.
  - `GET /api/v1/bank-transactions-core/export/excel/progress/stream`: Server-Sent Events (SSE) phát tiến độ `0% -> 100%`, trạng thái `ready` và tên file cho client tự động tải xuống.

---

## 6. Tích hợp Liên Module

- **`accounting-core`**: Đồng bộ định khoản sổ cái kế toán, kế thừa danh mục hệ thống tài khoản (`erp_chart_of_accounts`) và ghi nhận `erp_journal_entries`.
- **`erp-invoices-core`**: Đối soát và ghi nhận thanh toán cấn trừ công nợ hóa đơn (`erp_invoice_voucher_netoff`).
- **`cashflow-dashboard` & `dashboard-core`**: Cung cấp dữ liệu nền tảng cho báo cáo dòng tiền, phân bổ đối tác, dự báo dòng tiền và gợi ý ngân sách tự động.
- **`tags-core`**: Gán tag phân loại doanh thu/chi phí đa chiều (`sys_tags`, `sys_entity_tags`).
- **`module-config`**: Quản lý danh mục phân loại (`category_id`) và các trường thuộc tính tùy chỉnh động (`erp_entity_attribute_values` với `entity_type = 'BANK_TXN'`). Cấu hình qua Action Dropdown trang Sao kê / menu Thiết lập chung và hiển thị/chọn tại cột phải trong Drawer Chi tiết giao dịch.

---

## 7. Quy tắc Kiểm thử & Báo cáo Chất lượng (QC Mandate)

1. **TypeCheck**: Chạy `bun run check:ci` trong thư mục `erp-api/`.
2. **Unit Tests**:
   - `bunx jest src/bank-transactions-core/bank-transactions-core.facade.spec.ts`
   - `bunx jest src/bank-transactions-core/services/transaction-accounting.service.spec.ts`
   - `bunx jest src/bank-transactions-core/services/transaction-query.service.spec.ts`
3. **Database Integrity**: Đảm bảo trường `debit_amount` và `credit_amount` luôn được lưu với kiểu `numeric(18,4)` để tránh sai số làm tròn tiền tệ.

---

## 8. Frontend UI (`erp-web`) — Chuẩn Thiết Kế Mới

> Phân hệ này đã được refactor theo chuẩn **Atomic Module** và tích hợp hai tính năng mới:

### 8.1. Switch nhanh Thu / Chi (`PillTabs` trong `customActionsNode`)
- Component: `BankStatementsTab.tsx` → `customActionsNode` truyền vào `SpreadsheetPageTemplate`.
- Ba trạng thái: **Tất cả** (`activeTransactionType = "ALL"`) / **Thu** (`"IN"`) / **Chi** (`"OUT"`).
- Khi chọn, hook `useBankStatementsTabLogic.tsx` gọi `bankStatementApi.getTransactions({ transactionType: "IN" | "OUT" })` tương ứng với field **`transactionType?: 'IN' | 'OUT'`** trong `BankTransactionFilterDto` (backend).
- Đồng bộ URL param `?txnType=IN|OUT` qua `usePageUrlState`.

### 8.2. Chế độ xem Cột linh hoạt (ViewMode Presets)
- Ba preset chuẩn (không xóa được, có thể Khôi phục mặc định):
  - **`full` — "Đầy đủ"**: Bật toàn bộ cột, gồm 3 cột hóa đơn liên kết `invoiceNo` (Số hóa đơn, có header filter server-side), `invoiceSerial` (Ký hiệu HĐ), `invoiceDate` (Ngày HĐ). Các cột này lấy từ `txn.invoiceNetOffs[].invoice`, khử trùng lặp, nối bằng dấu phẩy.
  - **`overview` — "Tổng quan"**: Cột hiển thị: `index`, `account`, `transDate`, `referenceNumber`, `description`, `thu`, `chi`, `balance`, `branch`.
  - **`audit` — "Kiểm toán / Đối soát"**: Cột hiển thị: `index`, `account`, `transDate`, `referenceNumber`, `correspondentName`, `invoiceSubject`, `invoiceNo`, `invoiceSerial`, `invoiceDate`, `thu`, `chi`, `netOffAmount`, `remainingAmount`, `branch`.
- Người dùng có thể **tạo Custom View** mới (đặt tên, chọn bật/tắt từng cột theo 4 nhóm), lưu vào `core_user_preferences`.

### 8.3. Cấu trúc Module Atomic (`src/modules/bank-statements/`)
```text
src/modules/bank-statements/components/BankStatementsTab/
├── utils.ts                                     # Preset configs, column groups, default visibility
├── useBankStatementsTabLogic.tsx                # Orchestrator Hook (state, query, URL sync, < 170 LoC)
├── BankStatementsTab.tsx                        # Main view coordinator (< 120 LoC)
├── BankStatementSection.tsx                     # Presentational spreadsheet view (< 170 LoC)
├── index.tsx                                    # Re-export entry
├── hooks/
│   └── useBankStatementFilters.ts               # Filter state management (noDefaultPeriod: true)
├── components/
│   ├── BankStatementCellRenderers.tsx           # Atomic cell renderers (< 130 LoC)
│   ├── BankStatementColumns.tsx                 # 15+ column definitions (< 180 LoC)
│   ├── BankStatementViewModeCombobox.tsx         # Dropdown chọn / quản lý View Preset
│   ├── BankStatementViewConfigDrawer.tsx         # Drawer cấu hình cột theo nhóm
│   ├── BankStatementDrawers.tsx                 # Gom cụm 6 drawers chức năng
│   └── bank-statement-export-drawer/            # Drawer xuất Excel 2 chế độ (< 180 LoC, No Blue Mandate)
│       ├── components/
│       │   ├── CustomRadioIndicator.tsx         # [Atom L1] Vòng tròn radio neutral (0% blue)
│       │   ├── FilterConditionBadge.tsx         # [Atom L1] Badge hiển thị điều kiện lọc cột & chi nhánh
│       │   ├── BankStatementExportModeSelector.tsx # [Molecule L2] Chọn 2 chế độ (0% outline khi active)
│       │   ├── BankStatementExportFilterPreview.tsx # [Molecule L2] Tóm tắt filter bảng sao kê & lọc cột
│       │   └── BankStatementExportConditionSection.tsx # [Molecule L2] Right panel điều kiện xuất
│       ├── BankStatementExportDrawer.tsx        # [Organism L3] Container mỏng StandardFormDrawer
│       ├── BankStatementExportDrawer.form.hook.ts # [Hook] State form chọn kỳ, dates, account, txType
│       ├── BankStatementExportDrawer.hook.ts    # [Hook] State exportMode, submit export & download
│       ├── BankStatementExportDrawer.sync.hook.ts # [Hook] SSE background tracking & auto-download
│       ├── BankStatementExportDrawer.columns.tsx # [Hook] Columns bảng lịch sử xuất (amber badge)
│       ├── BankStatementExportDrawer.helper.tsx # Helper formatters ngày, text overflow & getColumnLabel
│       ├── BankStatementExportDrawer.type.ts    # Props, BankStatementColumnFilterItem & FilterSummary types
│       └── BankStatementExportDrawer.test.tsx   # Co-located Vitest tests
└── __tests__/
    ├── BankStatementViewModeCombobox.test.tsx    # Unit tests ViewModeCombobox
    ├── BankStatementsTabSummaryCell.test.tsx    # Unit tests SubtotalSummaryCell
    └── BankStatementsTabUnified.test.tsx        # Unit tests tab coordinator
```

### 8.6. Drawer Xuất Excel Sao Kê Ngân Hàng (`bank-statement-export-drawer`)
- **Hai chế độ xuất dữ liệu linh hoạt (`exportMode`)**:
  - `by-period` (Theo kỳ - Mặc định): Cho phép chọn theo kỳ định sẵn hoặc tùy chỉnh khoảng ngày `dateFrom` - `dateTo`, lọc theo tài khoản ngân hàng / sổ quỹ và loại giao dịch.
  - `by-current-filter` (Theo filter hiện tại): Giữ nguyên toàn bộ các điều kiện lọc và tìm kiếm đang xem trên bảng (`search`, `startDate`, `endDate`, `bankAccountId`, `cashBookId`, `transactionType`, `branchId`, `column_filters`, `column_search`, `sortBy`, `sortOrder`).
- **Trích Xuất Bộ Lọc Cột Tự Động (Header Filter Extraction)**:
  - Tự động quét cả `tableState.columnFilters` (danh sách checkbox chọn) và `tableState.columnSearch` (tìm kiếm từ khóa trên từng cột).
  - Tích hợp `COLUMN_LABEL_MAP` & `getColumnLabel(colKey)` để chuyển mã cột kỹ thuật (ví dụ `description`, `referenceNumber`, `transactionType`, ...) thành nhãn tiếng Việt chuẩn (`Nội dung giao dịch`, `Số tham chiếu`, `Loại giao dịch`, ...).
  - Khi không có ngày bắt đầu / ngày kết thúc, giao diện hiển thị rõ ràng `Tất cả thời gian` thay vì `📅 -`.
- **Triển khai V2 (2026-10)**: drawer chính là `src/v2/modules/bank-statements/drawers/BankStatementExportDrawer.tsx` (dựng trên `V2ExportExcelDrawer`, khung sinh bằng plop `v2-module` với `wire = false`, giữ mẫu của `vinfast-parts`).
  - Hook: `BankStatementExportDrawer.hook.ts` (điều phối), `.form.hook.ts` (cột, tài khoản, loại giao dịch, tóm tắt bộ lọc), `.period.hook.ts`, `.history.hook.ts`, `.autoDownload.hook.ts`.
  - Điều kiện: `BankStatementExportConditions.tsx` bọc `V2ExportConditionSection`, thêm `V2Combobox` cho tài khoản / sổ quỹ và loại giao dịch.
  - Store và SSE riêng của module v2: `stores/useBankStatementExportProgressStore.ts`, `hooks/useBankStatementExportProgress.ts`, process id `bank-statement-xlsx-export`.
  - Cột xuất: `drawers/BankStatementExportDrawer.columns.config.ts`, 24 cột trong 4 nhóm; 3 cột `Phân loại`, `Mục đích`, `Ghi chú` nằm trước `Chi nhánh giao dịch`.
- **V1 chỉ còn wrapper**: `modules/bank-statements/components/BankStatementsTab/components/bank-statement-export-drawer/BankStatementExportDrawer.tsx` giữ hợp đồng props V1 và gọi sang bản V2. Còn lại `.helper.tsx` (`getColumnLabel`) và `.type.ts` vì tab sao kê đang dùng. Các atom/molecule/hook V1 của drawer đã xoá.
- **Tác vụ nền & Auto-Download**: Hỗ trợ Server-Sent Events (SSE) theo dõi tiến độ nền, cơ chế tự động tải file khi sẵn sàng và bảng lịch sử có thể resize cột.
- **Đồng Nhất Bộ Lọc Backend (Unified Query Architecture)**:
  - `BankStatementExportBackgroundService` inject và tái sử dụng trực tiếp `TransactionQueryService.buildTransactionQueryBuilder(query)` thay vì tự viết query riêng.
  - Đảm bảo 100% các điều kiện lọc nâng cao (`column_filters` bao gồm `__ALL_MATCHING__`, `column_search`, `tagIds`, `sorts`) được áp dụng chính xác tuyệt đối vào file Excel xuất ra, đồng nhất hoàn toàn với kết quả hiển thị trên bảng.
  - Cơ chế `buildQueryFingerprint` nhận diện đầy đủ biến thể `column_filters`, `column_search` và `tagIds` để chống cache sai khi điều kiện lọc thay đổi.

### 8.4. Chuẩn Hóa Cột Bảng & Infinite Scroll (`BankStatementColumns.tsx`)
- Toàn bộ cột bảng được xây dựng thông qua **`createColumnHeaderFilter`**:
  - Cột Ngày: `headerFilter.date("transDate", ...)`
  - Cột Số tiền / Số dư: `headerFilter.amount("thu" | "chi" | "balance", ...)`
  - Cột Phân loại Cấn trừ: `headerFilter.client("netOffAmount" | "remainingAmount", ...)`
  - Cột Tra cứu danh mục: `headerFilter("account" | "referenceNumber" | "description" | "branch" ..., { showBlankOption: true })`
- **Hợp đồng Phân trang Vô tận (Infinite Scrolling Contract)**:
  - `fetchOptions` mapping `next: res.page < res.totalPages ? res.page + 1 : null` để `useInfiniteQuery` cuộn tải liên tục mượt mà.
  - Hỗ trợ cú pháp lọc `__ALL_MATCHING__` (Chọn tất cả kết quả tìm kiếm) và `__BLANK__` (Lọc giá trị trống).

### 8.5. Detail Drawer & Kiến Trúc 3 Tầng Chuẩn ERP-Invoice (`BankTransactionDetailDrawer` & `/erp-ui-structure`)
- **Tổ chức 3 Top Tabs Chuẩn Hóa (Đồng bộ 100% với `erp-invoice`)**:
  1. **Top Tab 1: `Chi tiết` (`txn_details`)**:
     - *Sub-tab 1*: **`1. Chi tiết giao dịch`** (`details`): Xem trước chứng từ UNC / GBC / Phiếu thu chi (`BankTransactionVoucherPreview`).
     - *Sub-tab 2*: **`2. Hạch toán kế toán`** (`accounting`): Định khoản nghiệp vụ & Sổ cái kế toán (`BankTransactionAccountingSection`), kèm badge đếm bút toán khi đã hạch toán (`isPosted ? 1 : 0`).
     - *Sub-tab 3*: **`3. Chứng từ liên kết`** (`traceability`): Mạng lưới chứng từ liên kết & Cấn trừ Traceability Graph (`BankTransactionTraceabilitySection`), kèm badge đếm số hóa đơn liên kết (`netOffCount`).
  2. **Top Tab 2: `Chi tiết theo đối tác` (`txn_partner`)**:
     - Hiển thị thông tin đối tác phát sinh giao dịch, kèm badge đếm tổng số giao dịch cùng đối tác (`partnerTotal`).
     - Tích hợp 2 sub-tabs:
       - *Sub-tab 1*: **`1. Bảng kê đối tác`** (`partner`): Bảng kê toàn bộ giao dịch cùng đối tác (`BankTransactionPartnerSubTab`).
       - *Sub-tab 2*: **`2. Biến động & Phân tích`** (`analytics`): Biểu đồ phân tích dòng tiền & xu hướng (`BankTransactionAnalyticsSubTab`).
  3. **Top Tab 3: `Lịch sử & Kiểm duyệt` (`history`)**:
     - Nhật ký kiểm toán thao tác & tạo giao dịch (`DrawerAuditTimeline`), kèm badge đếm số lượng logs (`auditItems.length`).
- **Phân rã Kiến Trúc UI Atomic 5 Tầng (`bank-transaction-detail-drawer/`)**:
  - Mọi file khống chế nghiêm ngặt **< 180 LoC**:
    - `BankTransactionDetailDrawer.hook.ts`: Hook quản lý state, mutations, posting hydration (< 180 LoC).
    - `BankTransactionDetailDrawer.type.ts`: Types, interfaces, props contract (< 80 LoC).
    - `BankTransactionDrawerTabs.tsx`: Tabs builder xây dựng 3 Top Tabs & sub-tab content (< 180 LoC).
    - `BankTransactionDetailTabNav.tsx`: Molecule PillTabs cho 3 sub-tabs trong tab Chi tiết (< 100 LoC).
    - `BankTransactionAccountingSection.tsx`: Sub-organism hạch toán & định khoản kế toán (< 120 LoC).
    - `BankTransactionTraceabilitySection.tsx`: Sub-organism mạng lưới liên kết & cấn trừ (< 120 LoC).
    - `BankTransactionPartnerSection.tsx`: Sub-organism chi tiết đối tác & biến động phân tích (< 120 LoC).
    - `BankTransactionDetailDrawer.tsx`: Organism chính lắp ghép `StandardFormDrawer` (< 120 LoC).
    - `BankTransactionDetailDrawer.tsx` (gốc): Re-export facade bảo đảm 100% backward compatibility.
    - `__tests__/BankTransactionDetailDrawer.test.tsx`: Co-located unit test suite.
  - Tuân thủ No Blue Mandate (`0% blue-*`) và 100% i18n (`t("...")`).
- **Quản lý Cập nhật Giao dịch**:
  - Cho phép chỉnh sửa Chi nhánh (`branchIds` qua `V2MultiCombobox`) và **Ghi chú ERP** (`note` qua `BufferedTextarea`). "Diễn giải ngân hàng" (`description`) hiển thị chỉ đọc.
  - Tự động lưu qua `bankStatementApi.updateTransaction(transactionId, { branchIds?, note, cashflowClassification, cashflowPurpose })`. FE không gửi `description`; backend `updateTransaction` xóa `description` khỏi payload và `UpdateBankTransactionDto` đã omit `description`.
  - Hạch toán (`POST /transactions/:id/post`) không ghi đè Ghi chú ERP: `dto.description` chỉ dùng làm diễn giải bút toán.
- **Cấu trúc Cột Phải (Right Panel) 2 Tầng Chuẩn Hóa**:
  1. **Tầng 1 — `THÔNG TIN CHUNG` (`BankTransactionGeneralInfoSection`)**:
     - View mode: Icon `<Building2>` (Đối tác), `<MapPin>` (Chi nhánh kèm tên tường minh), `<CreditCard>` (Tài khoản nguồn), `<Calendar>` (Ngày GD), `<FileText>` (Diễn giải ngân hàng chỉ đọc + Ghi chú ERP), `<EntityTagSelector>` (Thẻ nhãn) kèm nút Copy.
     - Edit mode: Combobox chọn chi nhánh, BufferedTextarea nhập ghi chú, Thẻ nhãn.
  2. **Tầng 2 — `THUỘC TÍNH TÙY CHỈNH` (`ModuleEntityCustomFieldsSection`)**:
     - Tích hợp `moduleKey="BANK_TXN"` quản lý danh mục và dynamic custom fields.

### 8.6. Chuẩn Hóa SubtotalSummaryCell tại Chân Bảng (`BankStatementsTab.tsx`)
- Hàng tổng cộng (`summaryRow`) tích hợp **`SubtotalSummaryCell`** đa năng:
  - `description`: Nhãn `Tổng cộng:` (variant `label`).
  - `thu`: Hiển thị tổng Tiền vào / Thu (`variantType="amount"`, `text-emerald-600 font-bold`).
  - `chi`: Hiển thị tổng Tiền ra / Chi (`variantType="amount"`, `text-[#ea580c] font-bold`).
  - `netOffAmount`: Hiển thị tổng Đã cấn trừ (`variantType="amount"`, `text-indigo-600 font-bold`, hỗ trợ `cumulativeAmount` và `grandTotalAmount` tính toán từ backend API).
  - `remainingAmount`: Hiển thị tổng Còn lại (`variantType="amount"`, tính toán an toàn `amount - netOff`, hỗ trợ `cumulativeAmount` và `grandTotalAmount` từ API).
- **Quy chuẩn Popover Chi tiết**:
  - **Header**: Tích hợp trực tiếp tên chỉ số (`Tiền vào (Thu)`, `Tiền ra (Chi)`, `Đã cấn trừ`, `Còn lại`) kèm icon tương ứng và badge `Trang X/Y`, loại bỏ các hàng sub-header thừa.
  - **Phân cấp thị giác chuẩn (Visual Hierarchy)**: Toàn bộ 3 cấp số liệu đồng nhất font `text-xs font-mono tabular-nums`. Phát sinh trang hiện tại (`text-foreground/80 font-medium`) $\to$ Lũy kế (`text-primary font-bold` với ký hiệu `↳`) $\to$ Divider ngăn cách $\to$ Tổng toàn bộ (`text-foreground font-bold`).
  - **Căn chỉnh phẳng (Flush Left-Right)**: Mọi thành phần từ Header, số liệu, divider, progress bar đến nhãn tỷ trọng lũy kế đều thẳng mép trái/phải 100%, không bị thụt lề lồng khung.

### 8.7. Chuẩn Hóa Toolbar & Unified ViewMode Combobox Dropdown (`/erp-ui-structure` 5 Tầng)
- **Gom Cụm PillTabs & ViewMode Thành 1 Combobox Đa Nhóm**:
  - Gỡ bỏ `PillTabs` thu/chi nổi và vách ngăn thừa ngoài thanh toolbar của `BankStatementSection`.
  - Nâng cấp shared component `ViewModeCombobox` hỗ trợ prop tùy chọn `filterGroup` để hiển thị 2 nhóm rõ ràng trong 1 Popover:
    - **Nhóm 1 (Trên - Lọc dữ liệu)**: `LOẠI GIAO DỊCH` (`Tất cả`, `Thu (IN)`, `Chi (OUT)`).
    - **Vách ngăn (Giữa)**: Divider nét mờ.
    - **Nhóm 2 (Dưới - Chế độ xem cột)**: `CHẾ ĐỘ XEM` (`Tổng quan`, `Kiểm toán / Đối soát`, `View Kế Toán Quỹ`...), kèm nút `+ Tạo chế độ xem mới`.
  - Nút trigger ngoài hiển thị thông minh: `[ 🎛️ {Tên View Mode} • {Thu/Chi} v ]` (tự ẩn phần loại phát sinh nếu đang ở `Tất cả`).
- **Cấu Trúc Thư Mục Chuẩn Atomic (L2 Molecule)**:
  - Thư mục: `src/modules/bank-statements/components/molecules/bank-statement-view-mode-combobox/`.
  - Đầy đủ các file vệ tinh: `BankStatementViewModeCombobox.tsx`, `.type.ts`, `.test.tsx`, `index.ts`.
### 8.8. Chuẩn Hóa Xuất Excel Sao Kê Ngân Hàng & Hóa Đơn Cấn Trừ (`BankStatementExcelBuilder`)
- **Phân rã Kiến Trúc theo `/erp-api-structure`**:
  - `BankStatementExportBackgroundService`: Quản lý background jobs, SSE progress, fingerprint caching, file streaming (< 500 LoC).
  - `BankStatementExcelBuilder` (đặt tại `services/bank-statement-excel.builder.ts`): Sub-service độc lập phụ trách logic tạo workbook, nhóm theo tài khoản, 24 cột, styles, borders và formulas (< 500 LoC). Định nghĩa cột, bảng màu và căn lề nằm ở `services/bank-statement-excel.layout.ts`; nhãn phân loại dòng tiền ở `constants/cashflow-labels.ts`.
  - Clean DI Constructor: Inject 1 signature duy nhất, không overload, không union type.
- **Chuẩn Hóa Date Serial Number (Pivot Table Date Grouping)**:
  - Cột `Ngày GD` (transDate) được convert từ UTC sang ngày giờ GMT+7 (`Asia/Ho_Chi_Minh`) qua `toVietnamExcelDate` trong `src/common/utils/date.util.ts`.
  - Lưu vào Excel dưới dạng đối tượng `Date` thực tế, kèm `numFmt: 'dd/mm/yyyy hh:mm:ss'`.
  - Excel Pivot Table tự động nhận diện Date field và hỗ trợ gom nhóm (Grouping) theo Năm / Quý / Tháng / Ngày.
- **Cột Phân loại / Mục đích / Ghi chú (nền Aqua)**:
  - `Phân loại` (`cashflowClassification`), `Mục đích` (`cashflowPurpose`), `Ghi chú` (`note`) đứng ngay trước `Chi nhánh GD`.
  - Cả 4 cột (3 cột mới + `Chi nhánh GD`) có nền `FFDAEEF3` (Aqua, Accent 5, Lighter 80%) cho header và dữ liệu, chữ header `FF0F172A`.
  - Giá trị phân loại / mục đích xuất dạng nhãn tiếng Việt, khớp i18n `bankStatement.cashflow*Options` của erp-web.
- **Tích hợp Nhóm Cột Hóa Đơn Cấn Trừ (24 Cột Tổng Cộng)**:
  - Truy vấn `erp_invoice_voucher_netoff` INNER JOIN `erp_invoices` LEFT JOIN `erp_branches`.
  - 7 cột HĐ cấn trừ: `[HĐ] Chi nhánh`, `[HĐ] Ngày HĐ` (`dd/mm/yyyy`), `[HĐ] Số HĐ`, `[HĐ] Ký hiệu HĐ`, `[HĐ] Đối tác HĐ` (Tên + MST), `[HĐ] Nội dung HĐ`, `[HĐ] Tổng tiền HĐ (VND)` (`#,##0.00`).
- **Hệ Thống Phân Biệt Thị Giác (Visual Styling)**:
  - **Khối 1 (Sao kê ngân hàng - Cột 1–17, gồm Aqua Cột 14–17)**: Header màu Slate `FF334155`, body nền trắng; 4 cột Aqua có nền `FFDAEEF3`.
  - **Khối 2 (Hóa đơn cấn trừ - Cột 18–24)**: Header màu Emerald/Teal `FF065F46`, body nền pastel xanh dịu `FFF0FDF4`.
  - **Đường biên phân cách**: Cột 18 có viền trái nét đôi (`double`) màu `FF065F46` giúp người dùng phân biệt tức thì ranh giới giữa 2 phân hệ trên Excel.

### 8.9. Kiến Trúc Tiến Độ Xuất Dữ Liệu Nền Dual-Track Resilience (SSE + Adaptive Polling 2.5s)
- **Chuẩn Hóa Theo Mẫu `erp-invoices-core`**:
  - **SSE 15s Heartbeat Ping**: Endpoint `@Sse('export/excel/progress/stream')` trong `bank-transactions-core.controller.ts` chạy `setInterval` gửi event `{ processId: 'ping' }` mỗi 15s, chống rớt socket ngầm qua Nginx proxy và Cloudflare.
  - **Adaptive Polling Fallback 2.5s**: `historyQuery` trong `BankStatementExportDrawer.hook.ts` tự động bật polling mỗi `2500ms` khi phát hiện có job `RUNNING` hoặc job vừa trigger chưa tải xong. API truy vấn từ RAM (`Map<string, Job>`), zero tải DB PostgreSQL, phản hồi < 2ms.
  - **Two-Way Store Sync**: `useBankStatementExportSync.ts` đồng bộ ngược trạng thái `COMPLETED` từ lịch sử sang `useBankStatementExportProgressStore` (`current: 100`, `ready: true`) để chuyển Badge thành "Sẵn sàng tải" và tự động kích hoạt download ngay lập tức.
  - **Manual Refresh**: Drawer tích hợp nút Refresh lịch sử tại `DrawerSection.titleExtra` cho phép người dùng chủ động tải lại danh sách bất kỳ lúc nào.

## Đa chi nhánh (branch_ids)

- `erp_bank_transactions.branch_ids uuid[] NOT NULL DEFAULT '{}'` (GIN index); `branch_id` NULLABLE và là chi nhánh chính = `branch_ids[1]`. Mảng rỗng = không chi nhánh (vẫn ghi sổ được).
- Lọc list/analytics: `branchIds` (mảng, `__BLANK__` = không chi nhánh) qua `applyBranchIdsFilter` (`src/common/utils/branch-ids-filter.util.ts`); `branchId` đơn vẫn chấp nhận (tương thích).
- Chuẩn hóa cặp cột: `normalizeBranchColumns` / `readBranchIds` (`src/common/utils/branch-ids.util.ts`). Sao kê tạo tay (`createManualTransaction`) đi qua hàm này.
- Validate tồn tại: `TransactionAccountingService.assertBranchesExist` chạy `SELECT id FROM erp_branches WHERE id = ANY($1)` trước khi ghi ở `createManualTransaction` và `updateTransaction`. Id không tồn tại trả **400** `Chi nhánh không tồn tại: <id>` thay vì lỗi FK 500 (`FK_3eb30f321736f5d2da9ca4f10a3`).
- Web (`CreateCashTransactionDrawer`) gửi `branchId` = chi nhánh của sổ quỹ đã chọn (`erp_cash_books.branch_id`), không dùng `currentBranchId` từ localStorage. Layout V2 tự đưa `currentBranchId` stale về chi nhánh đầu qua `useEnsureValidCurrentBranch`.
- Cascading filter và column-options theo chi nhánh liệt kê mọi chi nhánh của dòng (`UNNEST` / join `branch_ids`), không chỉ chi nhánh đầu. Tìm kiếm theo tên gộp mọi chi nhánh.
- Xuất Excel: cột chi nhánh ghi tên mọi chi nhánh (`branchNames`, gắn trong `bank-statement-export-background.service.ts`).
- Dashboard ngân sách (`dashboard-core`) lọc theo `branch_ids`.
- Bút toán: mỗi nhóm × chi nhánh chia bình quân bằng `splitEvenly`; nhập tay (`postTransaction`) cũng chia theo `branchIds` qua `createJournalEntriesForBranches`.
- Export: cột chi nhánh hóa đơn liên kết nối tên bằng `string_agg`.
- Kiểm tra nhất quán (chỉ đọc): `bun src/erp-invoices-core/scripts/audit-branch-consistency.ts <file.env>`.
- Chưa làm: import file sao kê không có chi nhánh (`erp_bank_statement_file.branch_id` vẫn NOT NULL, `controller:327` vẫn bắt buộc `branchId`).

## Thu tiền mặt từ sheet Cash-2026 → sổ quỹ & cấn trừ hóa đơn

- Script: `src/bank-transactions-core/scripts/netoff-cash-sheet-invoices.ts` (dry-run mặc định; `--apply --confirm=<DB>` để ghi; `--rollback=<backup.csv>` để gỡ).
- Util thuần: `utils/cash-sheet-reader.ts` (đọc cột B ngày, C biển số, D tiền thu; bỏ dòng không phải biển như "Số dư đầu kỳ") và `utils/cash-invoice-matcher.ts` (ghép 1-1, cùng biển, hóa đơn xuất từ ngày thu trở đi, |còn lại − tiền thu| < `--tolerance`, mặc định 10.000đ; hạng EXACT / NEAR / WIDE; AMBIGUOUS khi hai ứng viên cùng độ lệch).
- Giao dịch tạo: `source_type='CASH'`, `credit_amount` = tiền thu, `reference_number = CASH2026-R<dòng sheet>` (idempotent), `cashflow_classification='OPERATING'`, `cashflow_purpose='CUSTOMER_PAYMENT'`, `import_batch_id` riêng cho mỗi lần chạy.
- Cấn trừ: hóa đơn có MST và đối tác tồn tại → `InvoiceDebtsNetOffService.allocate`; còn lại → `TransactionAccountingService.linkInvoiceToTransaction` sau khi kiểm tra lại số dư.
- Đã chạy 2026-10-28 trên `erp_greenway_production`: 177 giao dịch CASH, tổng 131.246.000đ; 177 dòng cấn trừ, tổng 131.183.792đ (phần 62.208đ chênh lệch nằm trên giao dịch). Không có giao dịch/hóa đơn nào do lần này gây âm số dư.
- Quy ước thống nhất: **thu tiền mặt = `credit_amount`, chi = `debit_amount`** (cho mọi nguồn, kể cả import Excel và form web).
- Parser sổ quỹ `parsers/cash.parser.ts`: header chứa "thu", "phát sinh nợ", "ghi nợ" → `creditAmount`; header chứa "chi", "phát sinh có", "ghi có" → `debitAmount`. Khóa nội bộ `receipt`/`payment`.
- Hạn chế đã biết: so khớp header theo chuỗi con nên tiêu đề có chứa "chi" (ví dụ "Chi nhánh") có thể bị nhận nhầm là cột Chi. Chưa siết (ngoài phạm vi).
- Form web đã sửa cùng quy ước (`receiptAmount` → `creditAmount`, `paymentAmount` → `debitAmount`).

## Job nền xuất Excel trên lõi V2 `export-jobs-core`
- Mặc định (cờ `EXPORT_JOBS_V2` bật) BankStatementExportBackgroundService chạy trên module `export-jobs-bank-statements` (lõi `src/v2/core/export-jobs-core`, `AbstractExportJobService` + `ExportJobRunner`). Tắt cờ (`false/0/off/no`) và restart thì quay về cơ chế cũ nằm dưới nhánh delegation trong service nền.
- V2 chỉ quản lý job, tiến độ, tải file; producer, tên file và fingerprint do service cũ truyền vào nên **nội dung xlsx và tên file không đổi**. URL, quyền, SSE, bộ field `ExportProgressEvent` giữ nguyên.
- Khác biệt chủ ý: chuỗi thông báo thống nhất theo runner, job FAILED bị dọn sau TTL, `reused` thống nhất theo runner.
- Spec bảo toàn file: `bank-statement-export-background.v2.spec.ts`.

## Bản V2 (2026-12-10)
- Sao kê/sổ quỹ V2: `api/v2/cashflow-vouchers-management` (skill `cashflow-vouchers-management`), bảng `cashflow_vouchers_management` cùng UUID với `erp_bank_transactions`. Lệnh ghi V2 mirror sang bảng V1 trong cùng transaction; lệnh ghi V1 (`bank-transactions-core.service.ts`, `transaction-import.service.ts`) gọi projector V1 → V2 sau commit (tắt bằng `CASHFLOW_V2_PROJECTOR_ENABLED=false`). Hành vi endpoint V1 không đổi.
- Link dòng tiền ↔ HĐ không cấn trừ: `cashflow-links-flow-finance` (bảng `cashflow_invoice_links`). Cấn trừ vẫn chỉ ở V1 (`erp_invoice_voucher_netoff`).
