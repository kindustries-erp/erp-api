---
name: settings-accounts
description: Module tri thức Quản lý Hệ thống Tài khoản Kế toán (Settings Accounts / Chart of Accounts) trong erp-api (accounting-core). Chứa toàn bộ database schema (erp_chart_of_accounts), entity, quan hệ cây phân cấp parent-child, DTOs/parameters, API endpoints, logic kiểm tra tính duy nhất, chặn self-parenting, infinite scroll column options và tích hợp hạch toán liên module.
---

# 📚 Module Tri Thức: Hệ Thống Tài Khoản Kế Toán (Settings Accounts / Chart of Accounts) - Backend (`erp-api`)

## 0. Trạng thái V2 (2026-12-13)

Nơi ghi danh mục tài khoản là module `src/v2/modules/chart-of-accounts-management/` (bảng `chart_of_accounts_management`, route `/api/v2/chart-of-accounts-management`, quyền `ACCOUNTING_CONFIGS`). Lõi base: `src/v2/core/data/chart-of-accounts/`.

- Mỗi lệnh ghi soi một chiều sang `erp_chart_of_accounts` (cùng `id`) trong một transaction, qua `legacy/legacy-chart-of-account-mirror.service.ts`. 7 FK V1 vẫn trỏ bảng V1.
- Ba hàm ghi COA trong `AccountingCoreService` ủy quyền sang V2; hợp đồng HTTP `/api/v1/accounting-core/chart-of-accounts` giữ nguyên (trùng mã vẫn 400). Không ghi thẳng bảng V1.
- `account_code` unique toàn phần, kể cả dòng đã xóa mềm. Không xóa được tài khoản còn con, còn quy tắc phân loại, hoặc đang gắn tài khoản ngân hàng, sổ quỹ (409 kèm tên và chi nhánh; V1 delete đi cùng đường).
- Ba lệnh ghi tài khoản lấy `pg_advisory_xact_lock(hashtext('chart_of_accounts_management'))` đầu transaction. Lệnh ghi quy tắc, tài khoản ngân hàng, sổ quỹ khóa `pessimistic_read` dòng tài khoản được gán.
- Tài khoản ngân hàng, sổ quỹ đọc qua module lá `cashflow-masters-lookup.module.ts` (import thẳng file, không qua module dòng tiền để tránh vòng DI).
- Bảng `account_classification_rules`: mỗi `(scope, direction, classification_code)` một quy tắc (`scope` = `INVOICE` | `CASHFLOW`). API nằm ở module nghiệp vụ: `/api/v2/invoices/account-mappings`, `/api/v2/cashflow-vouchers-management/account-mappings`; ghi cần `ACCOUNTING_CONFIGS`.
- `suggestedAccounting` tính lúc đọc, không ghi DB, không sinh bút toán. Autopost V1 vẫn dùng map cứng và cấu hình cũ, nên gợi ý có thể lệch bút toán.
- `scripts/seed-chart-of-accounts-*.ts` còn ghi thẳng bảng V1: không chạy trên DB đã có migration `20261213120000`.

- `GET /api/v2/chart-of-accounts-management/options` (`?isActive=`): toàn bộ tài khoản, không phân trang, cho ô chọn. Quyền đọc một trong `ACCOUNTING_CONFIGS`, `INVOICES`, `BANK_STATEMENTS`, `CASH_STATEMENTS`. Mọi dropdown tài khoản trên web gọi endpoint này.
- Controller `/api/v1/accounting-core` có `JwtAuthGuard` (chỉ xác thực, không kiểm quyền).
- Web: trang `/settings-accounts` là `erp-web/src/v2/modules/chart-of-accounts-management/`, lõi `src/v2/core/chart-of-accounts/`. Trang V1 đã xóa.

Các mục dưới đây mô tả API và logic V1.

## 1. Tổng quan Nghiệp vụ

Module `settings-accounts` (thuộc phân hệ `accounting-core`) quản lý toàn bộ Hệ thống Tài khoản Kế toán (Chart of Accounts - COA) của doanh nghiệp trên hệ sinh thái ERP.

Các chức năng nghiệp vụ trọng tâm:
- **Cấu trúc Cây Phân cấp Tài khoản (Parent-Child Account Hierarchy)**: Quản lý các tài khoản kế toán cấp 1, cấp 2, cấp 3... thông qua quan hệ tự tham chiếu (`parent_id`). Hỗ trợ hiển thị phân cấp thụt lề trực quan (`↳`) trên giao diện người dùng.
- **6 Nhóm Tài khoản Kế toán Chuẩn**:
  - `ASSET`: Tài sản (Đầu 1, 2)
  - `LIABILITY`: Nợ phải trả (Đầu 3)
  - `EQUITY`: Vốn chủ sở hữu (Đầu 4)
  - `REVENUE`: Doanh thu (Đầu 5, 7)
  - `EXPENSE`: Chi phí (Đầu 6, 8, 9)
  - `OTHER`: Tài khoản ngoài bảng / Khác
- **Ràng buộc Toàn vẹn Dữ liệu Nghiêm ngặt**:
  - Mã tài khoản (`account_code`) là duy nhất trên toàn hệ thống (không trùng lặp giữa các bản ghi active).
  - Chặn tài khoản tự làm mẹ của chính mình (`parentId !== id`).
- **Tra cứu, Tìm kiếm Đa Chiều & Infinite Scroll Options**:
  - Tìm kiếm tổng hợp qua `search` (mã & tên).
  - Tìm kiếm riêng biệt từng cột (`accountCodeSearch`, `accountNameSearch`, `parentAccountSearch`).
  - Lọc theo danh sách checkbox từng cột, hỗ trợ giá trị `__BLANK__` cho các tài khoản cấp 1 không có tài khoản mẹ.
  - Phân trang infinite scroll options nạp ngầm từ server (`/chart-of-accounts/column-options`).
  - Sắp xếp mặc định tự nhiên ở Backend theo mã tài khoản tăng dần (`coa.accountCode ASC`).
- **Xóa Mềm (Soft Delete)**: Đánh dấu `isDeleted: true` để bảo toàn lịch sử định khoản của các chứng từ, hóa đơn và sổ nhật ký chung đã hạch toán trước đó.

---

## 2. Database Schema & Quan hệ Dữ liệu

### Bảng `erp_chart_of_accounts` (Hệ Thống Tài Khoản Kế Toán)

| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả / Ràng buộc |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `account_code` | `varchar(50)` | NO | — | Mã tài khoản kế toán (vd: `111`, `1111`, `112`, `331`, `511`, `642`), `UNIQUE INDEX` |
| `account_name` | `varchar(255)` | NO | — | Tên đầy đủ của tài khoản (vd: `Tiền mặt`, `Tiền Việt Nam`, `Phải trả người bán`) |
| `account_type` | `varchar(50)` | NO | `'ASSET'` | Loại tài khoản (`ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE`, `OTHER`) |
| `parent_id` | `uuid` | YES | `NULL` | Khóa ngoại tham chiếu chính `erp_chart_of_accounts(id)` |
| `is_active` | `boolean` | NO | `true` | Trạng thái hoạt động (`true` = Đang hoạt động, `false` = Ngừng hoạt động) |
| `is_deleted` | `boolean` | NO | `false` | Cờ xóa mềm (`true` = Đã xóa) |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo bản ghi |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật bản ghi |

### Sơ đồ Quan hệ Entity (TypeORM):
```text
ErpChartOfAccount (1) ──< (n) ErpChartOfAccount (children, via parent_id)
ErpChartOfAccount (1) ──< (n) ErpJournalEntryLine (lines, via account_id)
```

---

## 3. Cấu trúc Source Code Backend

```text
src/accounting-core/
├── entities/
│   ├── erp_chart_of_account.entity.ts     # TypeORM Entity định nghĩa bảng erp_chart_of_accounts
│   ├── erp_journal_entry.entity.ts        # Entity Sổ nhật ký chung
│   └── erp_journal_entry_line.entity.ts   # Entity Chi tiết dòng định khoản Nợ/Có
├── controllers/
│   └── accounting-core.controller.ts      # Controller định nghĩa các routes CRUD & column-options
├── services/
│   └── accounting-core.service.ts         # Service xử lý query, filter, validation, uniqueness check & soft delete
└── accounting-core.module.ts              # NestJS Module đăng ký TypeOrmModule, Controllers, Services
```

---

## 4. Danh sách API Endpoints & RBAC Contract

Controller Base Route: `/api/v1/accounting-core`

| Method | Endpoint | Tham số / Body | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/accounting-core/chart-of-accounts` | Query: `page`, `pageSize`, `search`, `accountCodeSearch`, `accountNameSearch`, `parentAccountSearch`, `accountCode`, `accountName`, `parentAccount`, `accountType`, `isActive`, `sort` | Lấy danh sách tài khoản phân trang, hỗ trợ đa lọc, tìm kiếm và dynamic sorting (default `coa.accountCode ASC`) |
| `GET` | `/api/v1/accounting-core/chart-of-accounts/column-options` | Query: `column`, `search`, `page`, `pageSize`, `filters` | Lấy danh sách distinct options phân trang infinite scroll theo từng cột (`accountCode`, `accountName`, `parentAccount`, `accountType`) |
| `GET` | `/api/v1/accounting-core/chart-of-accounts/:id` | Param: `id` (UUID) | Lấy chi tiết một tài khoản kế toán kèm thông tin tài khoản mẹ (`parent`) |
| `POST` | `/api/v1/accounting-core/chart-of-accounts` | Body: `{ accountCode, accountName, accountType, parentId, isActive }` | Tạo mới tài khoản kế toán (kiểm tra bắt buộc và tính duy nhất của mã) |
| `PATCH` | `/api/v1/accounting-core/chart-of-accounts/:id` | Param: `id`, Body: `{ accountCode?, accountName?, accountType?, parentId?, isActive? }` | Cập nhật thông tin tài khoản (chặn trùng mã và chặn `parentId === id`) |
| `DELETE` | `/api/v1/accounting-core/chart-of-accounts/:id` | Param: `id` (UUID) | Xóa mềm tài khoản kế toán (`isDeleted = true`) |
| `GET` | `/api/v1/accounting-core/journal-entries` | Query: `page`, `pageSize`, `search`, `sourceType`, `sourceModule`, `fromDate`, `toDate`, `entryNumber`, `documentNumber`, `description`, `debitAccount`, `creditAccount`, `sorts` | Lấy danh sách sổ nhật ký chung kèm dòng hạch toán Nợ/Có, hỗ trợ đa lọc, tìm kiếm đa từ khóa, tabs (ALL/CASHFLOW/INVOICE/OTHER) và dynamic sorting (default `date DESC, createdAt DESC`) |
| `GET` | `/api/v1/accounting-core/journal-entries/column-options` | Query: `column`, `search`, `page`, `pageSize`, `filters` | Lấy danh sách distinct options phân trang infinite scroll theo từng cột (`entryNumber`, `sourceType`, `documentNumber`, `description`, `debitAccount`, `creditAccount`) |
| `GET` | `/api/v1/accounting-core/journal-entries/:id` | Param: `id` (UUID) | Lấy chi tiết một bút toán nhật ký chung kèm các dòng định khoản Nợ/Có |

---

## 5. Logic Nghiệp vụ Trọng tâm

### 5.1. Validation & Uniqueness Check
- Khi tạo mới:
  - Bắt buộc phải có `accountCode` và `accountName` (cắt bỏ khoảng trắng thừa `.trim()`).
  - Kiểm tra trong DB: `findOne({ where: { accountCode: code, isDeleted: false } })`. Nếu tồn tại $\to$ ném lỗi `BadRequestException("Mã tài khoản đã tồn tại...")`.
- Khi cập nhật:
  - Nếu đổi `accountCode` sang mã mới $\to$ kiểm tra mã mới không được trùng với bất kỳ tài khoản nào khác (`existing.id !== id`).
  - Chặn tài khoản tự chọn chính mình làm tài khoản mẹ: `newParentId === id` $\to$ ném lỗi `BadRequestException("Tài khoản không thể tự làm tài khoản mẹ của chính mình")`.

### 5.2. Query & Server-Side Filtering Đa Chiều
Service hỗ trợ kết hợp đồng thời nhiều tầng lọc:
1. **Tìm kiếm tổng thể (`search`)**:
   `coa.accountCode ILIKE :search OR coa.accountName ILIKE :search`
2. **Tìm kiếm theo từng cột**:
   - `accountCodeSearch`: `coa.accountCode ILIKE :codeSearch`
   - `accountNameSearch`: `coa.accountName ILIKE :nameSearch`
   - `parentAccountSearch`: `parent.accountCode ILIKE :parentSearch OR parent.accountName ILIKE :parentSearch`
3. **Lọc theo danh mục Checkbox Options**:
   - `accountCode`: `coa.accountCode IN (:...accountCodes)`
   - `accountName`: `coa.accountName IN (:...accountNames)`
   - `parentAccount`: Xử lý giá trị `__BLANK__` (các tài khoản cấp 1 có `parentId IS NULL`) kết hợp danh sách mã/ID tài khoản mẹ đã chọn.
   - `accountType`: `coa.accountType IN (:...accountTypes)`
   - `isActive`: `coa.isActive = :isActive`

### 5.3. Sắp xếp Mặc định ở Backend (Backend Default Sort)
- Khi Frontend không truyền tham số `sort` (hoặc truyền rỗng), Backend luôn tự động sắp xếp theo mã tài khoản tăng dần:
  ```typescript
  qb.orderBy('coa.accountCode', 'ASC');
  ```
- Giúp dữ liệu luôn hiển thị ngăn nắp theo hệ thống tài khoản kế toán mà không làm hiển thị biểu tượng sort cưỡng chế trên giao diện Frontend.

---

## 6. Tích hợp Liên Module & Quy Ước Cây Tài Khoản

- **Sổ cái & Nhật ký chung (`general-journal` / `erp_journal_entries`)**: Mỗi dòng bút toán (`erp_journal_entry_lines`) liên kết khóa ngoại tới `erp_chart_of_accounts(id)`.
- **Sao kê Ngân hàng & Sổ quỹ (`bank-statement` / `erp_bank_accounts`)**:
  - Bảng `erp_bank_accounts` liên kết trực tiếp tới tài khoản kế toán chi tiết tương ứng qua cột `accounting_account_id`.
  - TK `1121` (Tiền Việt Nam) phân cấp tài khoản chi tiết theo từng số tài khoản ngân hàng thực tế:
    - `11211` – `Techcombank - 111886`
    - `11212` – `Techcombank - 886111`
    - `11213` – `BIDV - 8680073168`
  - Khi hạch toán giao dịch ngân hàng, hệ thống tự động ưu tiên lấy `accounting_account_id` từ tài khoản ngân hàng (`erp_bank_accounts`), nếu chưa gán thì fallback về `1121`.
- **Tài khoản Trung gian Chờ xử lý (`000` - Loại `OTHER`)**:
  - `000`: Tài khoản trung gian chờ xử lý (Cấp 1)
  - `0001`: Bút toán chờ xử lý - Ngân hàng (Cấp 2)
  - `0002`: Bút toán chờ xử lý - Hóa đơn (Cấp 2)
  - `0003`: Bút toán chờ xử lý - Khác (Cấp 2)
- **Chi phí Bán hàng (`641`) & Quản lý Doanh nghiệp (`642`) chuẩn TT200**:
  - `6411` (Nhân viên), `6412` (Vật liệu, bao bì), `6413` (Dụng cụ), `6414` (Khấu hao), `6415` (Bảo hành), `6417` (Dịch vụ mua ngoài), `6418` (Bằng tiền khác).
  - `6421` (Nhân viên QL), `6422` (Vật liệu QL), `6423` (Đồ dùng VP), `6424` (Khấu hao), `6425` (Thuế, phí, lệ phí), `6426` (Dự phòng), `6427` (Dịch vụ mua ngoài), `6428` (Bằng tiền khác).
- **Hóa đơn Điện tử & Thuế (`erp-invoice`)**: Hạch toán thuế GTGT đầu vào/ra (TK 133, TK 3331), doanh thu bán hàng (TK 511), chi phí giá vốn (TK 632).

---

## 7. Quy tắc Kiểm thử & Báo cáo Chất lượng

Khi sửa đổi module `settings-accounts`:
- **Backend Build & TypeCheck**:
  ```bash
  cd ./erp-api
  bun run build
  ```
- **Backend Unit Tests**:
  ```bash
  bunx jest --forceExit
  ```
- **Frontend**:
  ```bash
  cd ./erp-web
  bunx vitest --run src/v2/core/chart-of-accounts src/v2/modules/chart-of-accounts-management
  bun run e2e:chart-of-accounts
  ```

## Tách tài khoản theo chi nhánh và hóa đơn (2026-12-20, KINDU-5375/5376)

- Tài khoản con mang mã `<mã gốc><XX><Y>`: `XX` = `branches_management.branch_no`, `Y` = 1 có hóa đơn, 0 không hóa đơn. Chiều dữ liệu là nguồn chuẩn, mã do hệ thống sinh. Cột trên `chart_of_accounts_management`: `is_split`, `is_postable`, `base_account_id`, `branch_id`, `invoice_flag`; unique partial `(base_account_id, branch_id, invoice_flag)`.
- `PATCH :id { isSplit: true }` chỉ đặt cờ. `POST :id/generate-children { branchIds? }` sinh con cho mọi lá bên dưới × chi nhánh × [0, 1], đóng lá gốc (`isPostable=false`), bật lại con cũ đúng mã, trả `{ items, extraData: { created, skippedExisting } }`. Không truyền `branchIds` thì lấy mọi chi nhánh đang hoạt động; chi nhánh nào thiếu `branchNo` thì trả 400 kèm mã chi nhánh.
- Tắt tách chỉ khi con chưa có bút toán `POSTED`: con chuyển `isActive=false`, lá gốc mở lại. Con không sửa tay mã, loại, mẹ, chiều; chỉ xóa được sau khi gốc tắt tách. Không đặt mẹ là tài khoản con hoặc lá đã tách.
- `GET /options?postableOnly=true` bỏ tài khoản `isPostable=false`. Response có thêm `isSplit`, `isPostable`, `baseAccountId`, `branchId`, `invoiceFlag`.
- File: `core/data/chart-of-accounts/helpers/account-dimension.helper.ts`, `services/chart-of-account-dimension.service.ts` (khóa `CHART_OF_ACCOUNTS_LOCK_KEY`). Migration `20261220100000-account-dimensions`.
- Smoke: `DIMENSION_SMOKE_WRITE=1 bun run test:smoke:account-dimensions` (ghi DB dev/demo, dữ liệu tạm tiền tố `SMK`, tự dọn; không bật tách trên tài khoản thật, không kiểm chặng hạch toán).
