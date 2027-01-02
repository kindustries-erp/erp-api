---
name: branches-core
description: Contract hiện hành của chi nhánh ERP trong kiến trúc API v2 core + management module.
---

# Chi nhánh ERP

## Vị trí và phụ thuộc

- Lõi `src/v2/core/platform/branches/` **chỉ là base** (style `v2-core`, `module: null`): `BaseBranchEntity`, `BaseBranchExternalLinkEntity` (không `@Entity`), `AbstractBranchQueryService`, `AbstractBranchCommandService`, contract `BranchRef`/`BranchInput`/`BranchReferencePort`. Không có Nest module, controller hay bảng.
- Module `src/v2/modules/branches-management/` là điểm bắt đầu của DB và API: `BranchManagement` (`@Entity('branches_management')`), `BranchManagementExternalLink` (`@Entity('branches_management_external_links')`), `BranchManagementQueryService`/`CommandService` (kế thừa lõi), `BranchReferenceService` (cài `BranchReferencePort`, biết các bảng tham chiếu; thêm bảng mới ở đây), `BranchExternalLinkService`, `BranchesManagementService` (facade), controller `BranchController`, script `scripts/seed-kgara-branches.ts`.
- `src/app.module.ts` chỉ đăng ký `BranchesManagementModule`. Entity consumers (ngân hàng, cash book, accounting, operating expenses, invoice, `src/db/data-source.ts`) import `BranchManagement` từ `@/v2/modules/branches-management/entities/branch-management.entity`. Lõi `employees-core` không import module: dùng quan hệ chuỗi `@ManyToOne('BranchManagement')` và kiểu `BranchRef` của lõi.

## Database

`branches_management` (đổi tên từ `erp_branches` ở migration `20261118100000`, giữ nguyên id/dữ liệu): `id uuid`, `extra_data jsonb`, `created_at`/`updated_at` **timestamptz**, `is_deleted boolean DEFAULT false` (index), `code varchar(100)`, `name varchar(255)`, `address text NULL`, `is_active boolean DEFAULT true`. `code` duy nhất một phần: `UQ_branches_management_code_active WHERE is_deleted = false`.

- FK trỏ vào bảng (`NO ACTION`): `erp_bank_accounts`, `erp_bank_transactions`, `erp_cash_books`, `erp_journal_entries`, `erp_operating_expenses`, `employees_management`; từ migration `20261118100100` thêm `branch_id` nullable ở `debts_garage`, `debt_allocations_garage`, `cashflow_vouchers_garage` (chưa dùng để lọc, `branch_external_id` giữ nguyên).
- View tương thích `erp_branches` (đọc/ghi được, chỉ dòng chưa xóa mềm) giữ cho bản code cũ trong lúc deploy; code mới không dùng. Xóa view bằng migration riêng ở release sau.
- `branches_management_external_links`: `branch_id` FK, `source` (ví dụ `KGARA`), `external_id`, `account_key` (mặc định `''`), `is_deleted`; unique một phần `(source, external_id, account_key) WHERE is_deleted = false`. GR/MAIN và GN(CN2)/OJ dùng chung `external_id` Kgara nên phân biệt bằng `account_key`.

## HTTP contract (route `/api/v2/branches`)

Toàn bộ dưới `/api/v2/branches`, guard `JwtAuthGuard` duy nhất và Swagger tag `branches_management`:

| Method | Path | Response |
| --- | --- | --- |
| GET | `/` | `{items,pagination}` (xem mục phân trang); `PaginationDto` mặc định page 1, pageSize 20; tìm code/name bằng ILIKE, sort whitelist `createdAt,code,name` (alias `created_at`), mặc định createdAt DESC; chỉ bản ghi chưa xóa mềm, không lọc inactive |
| GET | `/:id/external-links` | `{items:[{source,externalId,accountKey}]}` từ `branches_management_external_links` (chưa xóa mềm); web dùng để đổi id chi nhánh ERP sang external id KGara cho header `x-kgara-branch-id` (không phân quyền thêm, id lạ trả `items:[]`) |
| POST | `/` | HTTP 201 `{data: BranchResponseDto,message:'Branch created successfully'}` |
| PATCH | `/:id` | HTTP 200 `{data: BranchResponseDto \| null,message:'Branch updated successfully'}`; ID không có hoặc đã xóa mềm trả `data:null`, không ghi |
| DELETE | `/:id` | HTTP 200 `{message:'Branch deleted successfully'}`; **xóa mềm** (`is_deleted=true`, `is_active=false`). 404 khi không có hoặc đã xóa mềm; **409** `{message, references:[{table,count}]}` khi còn bản ghi tham chiếu (6 bảng ở trên cộng 3 bảng garage v2; nhân viên/phiếu/công nợ đã xóa mềm không chặn) |

Response entity JSON giữ `id`, `code`, `name`, `address` (giữ `null`), `isActive` (camelCase), `createdAt`, `updatedAt` (ISO qua JSON). POST/PATCH chỉ ghi `code`, `name`, `is_active` (map sang `isActive`).

Client `erp-web` (`src/modules/branches/api/branchApi.ts`, `normalizeBranch`) đọc `isActive` trước, fallback `is_active` nếu phản hồi cũ; thiếu cả hai thì coi là active. Đừng đổi response sang `is_active` để "khớp" UI.

**Body POST/PATCH (đã siết, follow-up `branches-core-v2-followup`)**: validate qua `ParseBranchBodyPipe(CreateBranchDto | UpdateBranchDto)` gắn ở tham số `@Body()`, không dùng `ValidationPipe` toàn cục trên body.
- POST: `code` và `name` là chuỗi không rỗng (tối đa 100 và 255); `is_active` tùy chọn nhưng phải là boolean.
- PATCH: mọi field tùy chọn; field có mặt thì phải hợp lệ, kể cả `null` đều bị 400.
- Field thừa (ví dụ `address`, `foo`) bị bỏ, không trả 400.
- Input sai trả 400 (trước đây là 500 do lỗi DB). Chuỗi `is_active` như `"true"` cũng trả 400 vì không còn ép kiểu. UI gửi boolean thật (`BranchFormDrawer`, `BranchTab`).
- Đây là thay đổi hành vi có chủ đích với input sai; payload hợp lệ của UI không đổi.

Quyền (2027-01-02, KINDU-7232): mọi `GET` chỉ cần đăng nhập; `POST`, `PATCH`, `DELETE` và `PUT` cần `ACCOUNTING_CONFIGS` UPDATE, thiếu thì 403. Không thêm `ParseUUIDPipe`, endpoint chi tiết, column-options, `summaries` hoặc đổi route `/api/v2/branches` khi chưa có yêu cầu contract riêng. Body không siết `ValidationPipe` vẫn là ngoại lệ legacy, không áp dụng cho module mới.

## Kiểm chứng

`src/v2/modules/branches-management/branches-management.contract.spec.ts` khóa HTTP contract (dùng mock repository, không ghi DB). Spec co-located ở lõi và module phủ query, command, reference, external link, mapper, facade, controller, DI, route và script seed; migration có spec riêng (`src/migrations/20261118*.spec.ts`). Chạy Jest theo phạm vi trên, `bun run type:check`, scanner `--strict` cho hai thư mục, lint/format, `bun run build`. DB runtime xác nhận qua `.env` và `SELECT current_database()` trước bất kỳ thao tác DB.

## Seed Kgara -> chi nhánh hệ thống

`bun src/v2/modules/branches-management/scripts/seed-kgara-branches.ts .env.<tenant>-<stage> [--apply --confirm=<tên DB>]`: tạo chi nhánh `GR` (GREENWAY AUTO, MAIN) và `GN` (GREENWAY AUTO - CN2, OJ) cho các cặp `(external_id, account_key)` thật sự có vụ việc trong `kgara_cases`, kèm liên kết `KGARA`. Mặc định dry-run (rollback), idempotent. Đã chạy trên staging 2026-11-18. Chưa đổi logic lọc/ghi garage sang `branch_id`.

## extraData (JSON tùy biến, 2026-11-08)

- **DB**: cột `extra_data jsonb NOT NULL DEFAULT '{}'` (CHECK: object) trên: `branches_management`. Migration `20261108120000-add-extra-data-to-v2-tables.ts`. Dữ liệu cũ là `{}`.
- **DTO**: field `extraData?: Record<string, unknown>` (`@ExtraDataField()`, base-core). Không gửi thì không đổi.
- **Ghi**: tạo mặc định `{}`. Sửa header merge cấp 1 (`null` xóa key). Dòng chứng từ ghi theo payload, không merge.
- **Giới hạn**: 16 KB, sâu 5 cấp, key ≤ 64 ký tự, cấm `__proto__`/`constructor`/`prototype` (400 qua `RejectUnsafeExtraDataPipe` và service).
- **Response**: luôn có `extraData` (object).

## Hợp đồng phân trang chuẩn v2 (pagination)

- List trả `{ items, pagination, summaries? }`; `pagination` = `{ page, pageSize, total, totalPages, next, previous }` (`next`/`previous` là số trang hoặc `null`). Không còn key phẳng `total`/`page`/`totalPages` ở cấp gốc.
- Column-options trả `{ items: { label, value }[], pagination }`. Dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage` (`src/common/utils/table-query`).
- Builder: `buildPagination` / `toPagedList` / `toPaginatedResult` (`src/common/utils/paginated-result.ts`). DTO Swagger: `PaginationMetaDto`, `ColumnOptionsResponseDto`.
- Web phải đọc `res.pagination.*`. Xem web `src/v2/shared/utils/v2FetchOptionsAdapter.ts`.

## Mã số chi nhánh `branchNo` (2026-12-20, KINDU-5375/5376)

- `branches_management.branch_no varchar(2)`, nullable, unique khi chưa xóa. DTO nhận `branchNo` gồm đúng 2 chữ số hoặc `null`; trùng trả 409.
- Từ 2026-12-22 (KINDU-5964, migration `20261222231000-require-branch-no`): bắt buộc với chi nhánh còn sống, CHECK `CHK_branches_management_branch_no_required` (`is_deleted = true OR (branch_no IS NOT NULL AND branch_no ~ '^[0-9]{2}$')`). Cần `IS NOT NULL` vì `NULL ~ ...` cho NULL và CHECK coi là đạt. Từ 2026-12-23 (KINDU-5989) CHECK tạo `NOT VALID`: chi nhánh cũ thiếu số không chặn deploy, chỉ ghi log mã; ghi mới hoặc sửa chi nhánh vẫn phải có số; đủ số thì migration tự `VALIDATE`. Sau khi điền đủ số trên DB đích, chạy `ALTER TABLE branches_management VALIDATE CONSTRAINT CHK_branches_management_branch_no_required`. Create DTO bắt buộc `branchNo`; update từ chối `null`/`''`. Web form V1 khóa Lưu khi trống.
- Chi nhánh đã có tài khoản con (`chart_of_accounts_management.branch_id`) thì khóa đổi `branchNo` (409) và không xóa được (`BranchReferenceService`).
- Route thực tế: `/api/v2/branches`.

## Chi nhánh mặc định của garage (2026-12-20, module Plane `garage-stock-accounting`, KINDU-5558..5561)

- `helpers/garage-branch.helper.ts`: `resolveGarageBranch(manager, branchId?)` giữ chi nhánh đã chọn, trống thì lấy `findGarageDefaultBranch`: chi nhánh của nhóm `garage` trong `branch_units_management`, nhóm chưa gắn thì tìm theo mã `GARAGE_DEFAULT_BRANCH_CODE` rồi `PQ`, không thấy thì báo lỗi. Dùng cho đề nghị mua, đơn mua, phiếu nhập, nhập khác, điều chỉnh, phiếu xuất tay và phiếu dịch vụ.
- Đây là giá trị mặc định, không phải ràng buộc: không lọc hay chặn garage theo chi nhánh.
- `GET /api/v2/branches/garage-default` trả `{ id, name }` cho form web điền sẵn.
- `PUT /api/v2/branches/garage-default` (KINDU-5616..5619), body `{ branchId: uuid }`, trả `{ id, name }`. Giữ hợp đồng cũ, bên trong gọi chung `BranchUnitService.assign('garage')`. 400 khi chi nhánh không tồn tại hoặc ngưng hoạt động, 403 khi thiếu quyền.
- Cột `is_garage_default boolean not null default false` (migration `20261221100000`), unique index một phần `UQ_branches_management_garage_default` nên tối đa một chi nhánh có cờ. Từ 2027-01-02 cột chỉ được ghi song song để quay lui, không còn là nguồn đọc.
- Chi nhánh đang là mặc định thì không xóa, không ngưng hoạt động được (409). Vẫn đổi được mã và tên.
- Chứng từ cũ trống chi nhánh được hiểu theo mặc định lúc xử lý, nên phải điền chi nhánh cho chúng trước khi đổi mặc định trên staging/production.
- Web: ô Garage trong `BranchUnitFields` ở trang `/settings-branch`.

## Chi nhánh của nhóm menu (2027-01-02, KINDU-7230..7236)

- Bảng `branch_units_management` (migration `20270105100000`): `unit_key` (PK: `garage`, `dao-tri`, `le-van-luong`), `branch_id` (FK, có thể null), `updated_by`, `updated_at`. Danh sách nhóm khai trong code (`BRANCH_UNIT_KEYS`, `helpers/branch-unit.helper.ts`), chi nhánh của nhóm chọn trên màn hình. Migration điền `garage` theo `is_garage_default` (không có thì `PQ`), `dao-tri` theo `ĐT`, `le-van-luong` theo `LVL`; tenant không có mã đó thì để trống.
- `GET /api/v2/branches/units` → `{ items: [{ unitKey, branchId, branchName }] }`. `PUT /api/v2/branches/units/:unitKey` body `{ branchId }`; khóa lạ, chi nhánh không có hoặc ngưng hoạt động trả 400. Ghi audit `ASSIGN_BRANCH_UNIT`.
- `GET /api/v2/branches` trả thêm `unitKeys` cho từng chi nhánh. Web dùng để đọc `?branch=garage`, nên deploy API trước web.
- Chi nhánh đang gắn với nhóm thì không xóa, không ngưng hoạt động được (409).
- Đổi chi nhánh của nhóm không sửa chứng từ đã lưu.
- Thêm nhóm mới: thêm khóa ở `BRANCH_UNIT_KEYS`, `V2_BRANCH_UNIT` (web) và `BRANCH_UNIT_KEYS` trong `branchApi.ts` (web V1).
