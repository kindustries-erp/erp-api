# Tài khoản ngân hàng nhận lương của nhân viên: Kế Hoạch Triển Khai (erp-api + erp-web)

## Context
Hồ sơ nhân viên v2 (`employees_management`) chưa lưu tài khoản ngân hàng, nên không chuyển lương hay tạo QR chuyển khoản cho nhân viên được. Anh đã chốt:
- **Mỗi nhân viên 1 tài khoản nhận lương**, lưu thành cột trong bảng nhân viên.
- **Có thêm cột này vào file Excel import.**

Track: N/A · Structure: /erp-api-structure + /erp-ui-structure · Plane: không theo dõi · Consistency Check: đạt

## Dùng lại
- Danh mục ngân hàng `banks_management` (lõi `src/v2/core/banks-core`, module `banks-management`, route `/api/v2/banks-management`): `code`, `short_name`, `name`, `bin`, `logo_url`, `aliases` (jsonb), `is_active`, đồng bộ từ VietQR.
- Web: ô chọn ngân hàng của transfer-qr (`src/v2/core/transfer-qr-core/.../TransferQrRecipientFields.tsx`). Em sẽ đọc kỹ khi làm để dùng lại API và cách hiển thị nhãn ngân hàng.
- Mẫu cột có FK và response có object lồng: giống cách làm `branch` trước đây (`findBranchSummaries` → `findBankSummary`).

## Phase 1: DB (migration `20261201120000-employees-management-bank-account.ts` + spec)
- `up()`, thêm 4 cột:
  - `bank_id uuid NULL`, FK `FK_employees_management_bank_id` → `banks_management(id)` `ON DELETE SET NULL`.
  - `bank_account_number varchar(50) NULL`.
  - `bank_account_name varchar(255) NULL`.
  - `bank_branch varchar(255) NULL`.
- `down()`: bỏ FK rồi bỏ 4 cột.
- Trước khi chạy: `SELECT current_database()` (`.env` = `erp_greenway_staging`, anh đã cho phép chạy migration trên DB này), `migration:show` chỉ có migration này.

## Phase 2: API
- **Entity**: `BaseEmployeeEntity` thêm `bankId`, `bankAccountNumber`, `bankAccountName`, `bankBranch`. Đặt ở lõi vì nhân viên ngành nào cũng cần tài khoản nhận lương.
- **DTO create/update**:
  - `bankId?` (`@IsUUID`).
  - `bankAccountNumber?`: bỏ khoảng trắng; `^[0-9A-Za-z]{4,30}$`.
  - `bankAccountName?` (`MaxLength 255`).
  - `bankBranch?` (`MaxLength 255`).
  - `null` xóa giá trị, giống các cột nullable khác.
- **Quy tắc** (helper thuần `employee-bank.rules.ts` + spec):
  - Có số tài khoản thì phải có ngân hàng, và ngược lại; thiếu một trong hai trả 400.
  - Tên chủ tài khoản: chuẩn hóa viết HOA, bỏ dấu (theo cách ngân hàng hiển thị) khi lưu.
- **Command**: kiểm ngân hàng tồn tại và đang hoạt động bằng SQL lên `banks_management`, nên không phải import chéo module; lỗi FK `23503` cũng dịch sang 400.
- **Response**: thêm `bankId`, `bank { id, code, shortName, name, bin, logoUrl } | null`, `bankAccountNumber`, `bankAccountName`, `bankBranch`. Ngân hàng được nạp bằng một query cho cả trang, giống chi nhánh.
- **Query**:
  - Column filter `bankId` (status) dùng gợi ý từ cột.
  - Tìm kiếm chung **không** gồm số tài khoản.
- **Import**:
  - Thêm cột "Ngân hàng" (alias "Tên ngân hàng", "Mã ngân hàng"), "Số tài khoản" (alias "STK", "Số TK"), "Chủ tài khoản" (alias "Tên chủ tài khoản"), "Chi nhánh ngân hàng".
  - Ngân hàng khớp theo `code`, `short_name`, `name` hoặc `aliases` (không phân biệt hoa thường, bỏ dấu); không khớp thì cảnh báo và để trống, giá trị gốc vào `importRaw`.
  - Số tài khoản sai định dạng thì cảnh báo; có số mà không có ngân hàng hợp lệ thì cảnh báo và để trống cả hai.
  - Template có thêm sheet tra cứu "Ngân hàng" (mã, tên viết tắt, tên).
- **Spec**: migration, rules, mapper, command, query, import (schema, mapper, service), controller.
- **Smoke**: tạo/sửa nhân viên có tài khoản; 400 khi thiếu ngân hàng hoặc ngân hàng không tồn tại; import có cột ngân hàng.

## Phase 3: Web (`src/v2/core/employees`)
- Domain, DTO, payload thêm 4 trường; dirty và map form theo trường mới.
- Form:
  - Section mới **"Tài khoản ngân hàng"** (`EmployeeBankSection` + `EmployeeBankView`): ô chọn ngân hàng (danh sách đang hoạt động, hiện logo và `shortName · name`), số tài khoản, chủ tài khoản (gợi ý điền sẵn họ tên viết HOA không dấu), chi nhánh ngân hàng.
  - Báo lỗi ngay khi có số tài khoản mà chưa chọn ngân hàng.
- Bảng: cột "Ngân hàng" và "Số tài khoản", ẩn trong view mặc định, có trong view "Tất cả cột".
- Import: ô sửa cột ngân hàng là combobox theo mã ngân hàng.
- Locale vi/en, test (form, payload, rules), story section, cập nhật E2E employees-management (nhập tài khoản ngân hàng rồi xem lại).

## Task
- [ ] 1.1 Kiểm DB và migration + spec, chạy migration trên `erp_greenway_staging`
- [ ] 2.1 Entity, DTO, rules + spec · tsc, jest
- [ ] 2.2 Command, query, mapper (bank summary) + spec
- [ ] 2.3 Import: cột ngân hàng, khớp ngân hàng, template sheet + spec
- [ ] 2.4 Smoke employees và import (API port 3000)
- [ ] 3.1 Web domain, API, DTO, rules + test
- [ ] 3.2 Section "Tài khoản ngân hàng" (form và xem) + story + test
- [ ] 3.3 Bảng (cột ẩn), ô sửa ngân hàng trong import, locale
- [ ] 3.4 E2E employees-management + import
- [ ] 3.5 Skill (employees-core API và web), type check, eslint, prettier, kích thước file
- [ ] 4 Commit/push (chỉ khi anh yêu cầu)

## Rủi ro
- Lại là migration trên DB staging đang dùng chung. Lần này chỉ thêm cột nullable nên code cũ trên staging vẫn chạy bình thường.
- Số tài khoản là dữ liệu nhạy cảm vừa phải: không đưa vào tìm kiếm chung, không log; người xem danh sách nhân viên vẫn thấy được (cần cho kế toán chuyển lương).

## Verification
- API: jest employees-management, branches-core, migrations; tsc; smoke employees, employees-import.
- DB: có 4 cột mới và FK sang `banks_management`.
- Web: type check, vitest employees, E2E employees-management và employees-import trên `localhost:5173`.
