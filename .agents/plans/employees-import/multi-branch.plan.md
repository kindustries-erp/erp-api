# Nhân viên làm nhiều chi nhánh (bỏ branch_id, chỉ giữ branch_ids): Kế Hoạch Triển Khai (erp-api + erp-web)

## Context
Hiện mỗi nhân viên chỉ gắn 1 chi nhánh (`employees_management.branch_id`, FK sang `branches_management`). File nhân sự BHXH Greenway có 6 người làm ở cả hai nơi (`LVL/ĐT`). Anh chốt **bỏ hẳn `branch_id`, chỉ dùng `branch_ids` (nhiều chi nhánh)**, không có khái niệm "chi nhánh chính".

Track: N/A · Structure: /erp-api-structure + /erp-ui-structure · Plane: không theo dõi (phiên không có công cụ Plane) · Consistency Check: đạt

**Breaking change cho API**: response bỏ `branchId` và `branch`, thay bằng `branchIds` và `branches[]`; request đổi `branchId` thành `branchIds`. Web được sửa trong cùng task. Ngoài họ `core/employees`, không có module web nào đọc chi nhánh nhân viên (đã khảo sát).

## Tiền lệ dùng lại
- Cột `uuid[] NOT NULL DEFAULT '{}'` kèm GIN index, backfill `ARRAY[branch_id]`: migration `20261023100000-AddBranchIdsAndNullableBranchForInvoicesAndBankTxns.ts`, entity `src/v2/core/invoices-core/entities/base-invoice.entity.ts:16-25`.
- Validator DTO `@IsArray() @ArrayUnique() @IsUUID('all', { each: true })`: `base-create-invoice.dto.ts:58-66`.
- Lọc theo chi nhánh: `applyBranchIdsFilter` trong `src/common/utils/branch-ids-filter.util.ts` (toán tử overlap `&&`, `__BLANK__` = chưa gán chi nhánh).
- Kiểm tra chi nhánh tồn tại: giống `findExistingBranchIds`/`assertBranchesExist` của invoices-finance. Em đưa thành helper dùng chung `assertBranchIdsExist(manager, ids)` trong `src/v2/core/branches-core/helpers/branch-scope.helper.ts`, cạnh `assertErpBranchExists`. Lý do: cột mảng không có FK nên phải tự kiểm.
- Web:
  - `V2MultiCombobox`: mẫu dùng ở `bank-statements/.../BankGeneralInfo.tsx:115`.
  - `isSameBranchIds` trong `src/v2/shared/utils/branchIds.ts`.
  - Hiển thị nhiều chi nhánh trong một ô: nối nhãn bằng ", ", giống hóa đơn.

## Phase 1: DB (migration `20261201100000-employees-management-branch-ids.ts` + spec)
- `up()`, theo thứ tự:
  1. `ADD COLUMN IF NOT EXISTS branch_ids uuid[] NOT NULL DEFAULT '{}'`.
  2. `UPDATE ... SET branch_ids = ARRAY[branch_id] WHERE branch_id IS NOT NULL`.
  3. `CREATE INDEX IDX_employees_management_branch_ids USING GIN`.
  4. `DROP CONSTRAINT IF EXISTS FK_employees_management_branch_id`.
  5. `DROP COLUMN branch_id`.
- `down()`:
  1. Thêm lại `branch_id uuid`.
  2. Backfill `branch_ids[1]` (chi nhánh đầu tiên).
  3. Tạo lại FK sang `branches_management`.
  4. Drop index và cột `branch_ids`.
- Trước khi chạy: `SELECT current_database()`, kiểm view, trigger và constraint đang tham chiếu `employees_management.branch_id`, đếm số dòng có `branch_id`. Chạy migration trên DB của `.env` (**`erp_greenway_staging`**, hiện 0 nhân viên). DB khác (master, production) đi theo pipeline deploy, migration đã có bước backfill.

## Phase 2: API
- **Entity**:
  - `BaseEmployeeEntity`: bỏ `branchId`, thêm `@Column({ type: 'uuid', array: true, name: 'branch_ids', default: () => "'{}'" }) branchIds: string[]`.
  - `EmployeeManagement`: bỏ `@ManyToOne branch` và import `BranchRef`.
  - Thêm `@Index` GIN qua migration; không khai báo trên entity, giống invoices.
- **DTO**:
  - Create: `branchIds?: string[]` (`@IsArray @ArrayUnique @ArrayMaxSize(20) @IsUUID each`). Update kế thừa từ Create.
  - Query: `branchId` (một id) nghĩa là "làm tại chi nhánh này", lọc bằng `:id = ANY(e.branch_ids)`.
  - Response: `branchIds: string[]` và `branches: EmployeeBranchDto[]`; bỏ `branchId` và `branch`.
- **Service**:
  - Mapper ghi `branchIds` (đã khử trùng lặp).
  - Command: create và update gọi `assertBranchIdsExist` (chi nhánh không tồn tại hoặc đã xóa trả 400). Bỏ nhánh dịch lỗi FK `23503` và dòng `entity.branch = undefined`.
  - Query:
    - Bỏ `leftJoinAndSelect('e.branch')`.
    - Nạp chi nhánh bằng một query `WHERE id = ANY(...)` cho cả trang, rồi map ra `branches`.
    - Column filter `branchIds` (giữ alias `branchId` để web cũ không hỏng) xử lý riêng bằng `applyBranchIdsFilter(qb, vals, 'branchIds', 'e.branchIds')`, bỏ khỏi `TABLE_COLUMNS`. Không sort theo chi nhánh.
- **Import**:
  - Cột "Nơi làm việc" nhận **nhiều mã**, ngăn bởi `/`, `,` hoặc `;` (ví dụ `LVL/ĐT` thành 2 chi nhánh).
  - Mã không khớp thì cảnh báo, bỏ riêng mã đó và vẫn giữ các mã khớp. Text gốc lưu vào `importRaw.branchCode`.
  - Template ghi chú "Nhiều nơi: ngăn bằng /".
  - Preview vẫn trả `branchCode` dạng text.
- **Ngoài module**:
  - `branches-management/services/branch-reference.service.ts`: riêng `employees_management` dùng `$1 = ANY(branch_ids)`.
  - `cases-garage/services/case-workshop-workers.service.ts`: `(:branchId = ANY(e.branch_ids) OR cardinality(e.branch_ids) = 0)`.
  - `case-progress-command.service.ts:46-48` và `case-progress-log-command.service.ts:202`: thợ hợp lệ khi `branchIds` rỗng hoặc chứa chi nhánh của vụ việc.
- **Spec cần sửa**: employees-management (controller, mapper, command, query, import mapper/service/schema), branch-reference, 2 spec progress của cases-garage, spec migration.
- **Smoke**:
  - `employees-management.smoke.mjs`: `branchIds` sai trả 400; tạo nhân viên 2 chi nhánh; lọc theo từng chi nhánh đều ra người đó.
  - `employees-import.smoke.mjs`: `a.branches[0].code`; dòng `LVL/ĐT` ra 2 chi nhánh.
  - `branches-management.smoke.mjs:131-150`: xóa chi nhánh còn nhân viên vẫn trả 409.
  - Smoke cases-garage nếu có bước thợ theo chi nhánh.

## Phase 3: Web (`src/v2/core/employees`)
- Domain:
  - `EmployeeRecord.branchIds/branches`, `EmployeeFormValue.branchIds: string[]`, `emptyEmployeeForm`.
  - `employeeRules` map record sang form; dirty dùng `isSameBranchIds`.
- API: `toEmployeePayload` gửi `branchIds` (khi sửa gửi `[]` để xóa hết chi nhánh); DTO cập nhật.
- Form:
  - `EmployeeWorkSection` đổi sang `V2MultiCombobox`.
  - `EmployeeWorkView` nối nhãn chi nhánh.
  - `EmployeeForm.type` thay `branchFallbackLabel` bằng `branchFallbackLabels`.
  - `EmployeeDrawer.hook` lấy nhãn từ `branches`.
- Bảng: cột `branchIds` (filter option = danh sách chi nhánh, key server `branchIds`), ô hiển thị tên chi nhánh nối ", "; cập nhật `EmployeeTable.views.ts`.
- Import drawer: ô sửa "Nơi làm việc" đổi sang `V2MultiCombobox`, giá trị nối bằng `/` khi gửi bản vá.
- Test: `employeesApi.test`, `employeeRules.test`, `EmployeeForm.view.test`, test import (edit cell), integration trang.
- E2E: `employees-management.e2e.mjs` thêm bước chọn 2 chi nhánh rồi thấy cả hai trong bảng. `employees-import.e2e.mjs` vẫn PASS, thêm kiểm tra dòng `LVL/ĐT` ra 2 chi nhánh.

## Task Breakdown
- [ ] 1.1.1 Kiểm DB (`current_database`, phụ thuộc vào `branch_id`) · SQL chỉ đọc
- [ ] 1.2.1 Migration + spec · `bunx jest src/migrations/20261201100000*`, `bun run migration:run` (DB `.env`)
- [ ] 2.1.1 Entity + DTO (create/query/response) · `bunx tsc --noEmit`
- [ ] 2.2.1 Helper `assertBranchIdsExist` + spec · jest branches-core
- [ ] 2.2.2 Mapper/command/query (`branches`, filter) + spec · jest employees-management
- [ ] 2.2.3 Import nhiều mã + spec · jest import/
- [ ] 2.3.1 branch-reference + cases-garage (workers, 2 chỗ kiểm cùng chi nhánh) + spec · jest các file liên quan
- [ ] 2.4.1 Smoke employees, import, branches (API chạy lại port 3000) · `bun run test:smoke:*`
- [ ] 3.1.1 Web domain/API/DTO + test · vitest employees
- [ ] 3.2.1 Form multi-combobox, view, drawer hook + test · vitest
- [ ] 3.2.2 Bảng: cột và filter `branchIds` · vitest
- [ ] 3.2.3 Import edit cell nhiều chi nhánh · vitest import
- [ ] 3.3.1 E2E employees-management + import · `bun run e2e:*`
- [ ] 3.4.1 Skill (employees-core API/web, cases-garage, branches), type check, eslint, scan kích thước file
- [ ] 4.1 Commit/push (chỉ khi anh yêu cầu)

## Rủi ro
- DB khác `.env` (master, production) phải chạy migration này trước khi deploy code mới; code cũ đọc `branch_id` sẽ lỗi sau migration. Deploy API, migration và Web cùng lúc theo pipeline.
- Cột mảng không có FK: khi chi nhánh bị xóa mềm thì chi nhánh đó chỉ bị ẩn khi hiển thị (nạp `branches` lọc `is_deleted = false`). Chặn xóa chi nhánh đang có nhân viên vẫn giữ qua branch-reference.

## Verification
- API: jest employees-management, xlsx-core, branches, cases-garage, migrations; tsc; smoke employees, employees-import, branches-management.
- DB: sau migration `\d employees_management` có `branch_ids uuid[]` và không còn `branch_id`.
- Web: type check, vitest employees, E2E employees-management và employees-import trên `localhost:5173`.
- Dry-run file BHXH thật: 6 dòng `LVL/ĐT` không còn cảnh báo chi nhánh, mỗi dòng ra 2 chi nhánh.
