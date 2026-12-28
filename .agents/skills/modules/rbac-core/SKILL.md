---
name: rbac-core
description: Module tri thức Quản lý Phân quyền, Vai trò & RBAC Core (Roles, Permissions & User Role Assignments) trong erp-api (rbac-core) và erp-web. Chứa toàn bộ database schema (rbac_roles, rbac_permissions, rbac_user_roles), DTOs, API endpoints, logic kiểm tra quyền (RbacAccessService: hasPermission, hasAnyPermission, hasAllPermissions), decorator RequirePermissions, CoreRbacGuard, phân nhóm quyền (Resource Groups) và tích hợp liên module toàn hệ thống.
---

# 📦 Module Tri Thức: Quản Lý Phân Quyền & Vai Trò (RBAC Core) - Backend & Frontend

## 1. Tổng quan Nghiệp vụ

Module Phân quyền & Vai trò Core (`rbac-core`) là hạt nhân an ninh và ủy quyền (Authorization) của ERP, quản lý toàn bộ cơ chế phân quyền dựa trên vai trò (Role-Based Access Control - RBAC) lưu trữ trực tiếp trên Core DB (PostgreSQL):
- **Vai trò (Roles - `rbac_roles`)**: Nhóm các quyền hạn nghiệp vụ cụ thể (vd: Kế toán, Thủ kho, Giám đốc, Nhân viên kinh doanh). Hỗ trợ kích hoạt / ngưng hoạt động (`is_active`).
- **Phân quyền Tài nguyên (Permissions - `rbac_permissions`)**: Ánh xạ cặp `(resource, action)` vào từng vai trò, kèm điều kiện tùy chọn `conditions (JSONB)`.
- **Gán người dùng vào vai trò (User Role Assignments - `rbac_user_roles`)**: Cho phép một người dùng (`users_management`) sở hữu một hoặc nhiều vai trò trong hệ thống.
- **Hệ thống Kiểm tra Quyền Zero-Trust**:
  - `CoreRbacGuard`: Guard toàn cục bảo vệ các Controller NestJS thông qua decorator `@RequirePermissions({ resource, action })`.
  - Hỗ trợ wildcard: `resource = '*'` (Super Admin) hoặc `action = '*'` (toàn quyền trên resource đó).
- **Phân nhóm Tài nguyên Trực quan (Resource Groups)**:
  - Trên Frontend, các resources (tài nguyên) được gom nhóm theo logic cây Menu Sidebar (Bán hàng, Mua hàng, Kho, Sản xuất, Garage, VinFast, Kế toán, Quản trị hệ thống) giúp người quản trị dễ dàng theo dõi và tích chọn.

---

## 2. Database Schema & Quan hệ Dữ liệu

```mermaid
erDiagram
    rbac_roles ||--o{ rbac_permissions : "has many"
    rbac_roles ||--o{ rbac_user_roles : "assigned to"
    users_management ||--o{ rbac_user_roles : "possesses"
```

### 2.1. Bảng `rbac_roles` (Vai trò; trước đây `core_roles`, đổi tên bằng migration `20261123110000`)

| Cột | Kiểu | Nullable | Mặc định | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `name` | `varchar(255)` | NO | — | Tên vai trò (Unique) |
| `description` | `text` | YES | `NULL` | Mô tả chi tiết vai trò |
| `is_active` | `boolean` | NO | `true` | Trạng thái hoạt động |
| `created_at` | `timestamptz` | NO | `now()` | Thời gian tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời gian cập nhật |

### 2.2. Bảng `rbac_permissions` (Quyền truy cập tài nguyên; trước đây `core_permissions`)

| Cột | Kiểu | Nullable | Mặc định | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `role_id` | `uuid` | NO | — | FK tham chiếu `rbac_roles.id` (ON DELETE CASCADE) |
| `resource` | `varchar(128)` | NO | — | Tên tài nguyên (vd: `purchase_orders`, `invoices`, `*`) |
| `action` | `varchar(64)` | NO | — | Thao tác (`read`, `create`, `update`, `delete`, `manage`, `*`) |
| `conditions` | `jsonb` | YES | `NULL` | Điều kiện bổ sung / lọc dữ liệu theo ngữ cảnh |
| `created_at` | `timestamptz` | NO | `now()` | Thời gian tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời gian cập nhật |

> **Ràng buộc duy nhất**: Unique index `UQ_rbac_permissions_role_resource_action` trên `(role_id, resource, action)` để chống trùng lặp quyền.

### 2.3. Bảng `rbac_user_roles` (Gán người dùng vào vai trò; trước đây `core_user_roles`, đổi tên bằng migration `20261115120100`)

| Cột | Kiểu | Nullable | Mặc định | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `user_id` | `uuid` | NO | — | FK tham chiếu `users_management.id` (ON DELETE CASCADE) |
| `role_id` | `uuid` | NO | — | FK tham chiếu `rbac_roles.id` (ON DELETE CASCADE) |
| `created_at` | `timestamptz` | NO | `now()` | Thời gian gán |

> **Ràng buộc duy nhất**: `UQ_rbac_user_roles_user_role` trên `(user_id, role_id)`. Xóa cứng, không có `is_deleted`.

---

## 3. Cấu trúc Source Code

### 3.1. Backend (kiến trúc v2)
Lõi kiểm quyền và module quản trị tách riêng. Enums nằm tại `src/v2/core/platform/rbac/enums/` và được export trực tiếp qua `@/v2/core/platform/rbac`. Thư mục cũ `src/rbac-core` đã được xóa bỏ hoàn toàn. Nơi cần kiểm quyền inject `RbacAccessService` (từ `@/v2/core/platform/rbac`); `RbacCoreService`/`RbacCoreModule` đã bị xóa.
```text
erp-api/src/v2/core/platform/rbac/                       # Lõi họ rbac (base-only, style orchestrator, không @Entity/@Module/provider)
├── enums/
│   ├── erp-action.enum.ts            # ErpAction (READ, CREATE, UPDATE, DELETE, PURGE...)
│   ├── erp-resource.enum.ts          # ErpResource (tất cả resources hệ thống)
│   └── index.ts                      # Barrel export enums
├── contracts/
│   └── rbac-access.contract.ts       # RbacPermissionGrant, RbacPermissionRequirement
├── helpers/
│   └── permission-match.helper.ts    # checkPermissionMatch: hàm thuần, wildcard * / SUPER_ADMIN / ALL
├── services/
│   ├── rbac-access.service.ts        # RbacAccessService abstract (DI token): hasPermission/hasAny/hasAll là logic thuần; 3 hook trừu tượng getUserPermissions, getUserRoleNames, findUserIdsWithPermissions
│   └── rbac-access.service.spec.ts
└── core.manifest.json, index.ts      # index.ts export enums, contracts, helper, RbacAccessService

erp-api/src/v2/modules/rbac-roles/              # Module quản trị role (API /api/v2/rbac-roles)
├── controllers/rbac-roles.controller.ts        # 10 route, RBAC ADMIN_USERS/MANAGE, ParseUUIDPipe cho id/roleId
├── entities/                                   # RbacRole (rbac_roles), RbacPermission (rbac_permissions), RbacUserRole (rbac_user_roles)
├── rbac-roles.service.ts                       # Facade: delegate sang 4 sub-service, trả response DTO
├── services/
│   ├── rbac-access.service.ts        # TypeOrmRbacAccessService: cài đặt engine kiểm quyền (đọc rbac_*), cung cấp token RbacAccessService
│   ├── role-query.service.ts         # Danh sách role (phân trang, tìm kiếm, lọc, sắp xếp) và column-options
│   ├── role-command.service.ts       # Tạo, sửa, xóa role
│   ├── role-permissions.service.ts   # Đọc và thay toàn bộ quyền của role
│   └── role-users.service.ts         # Đọc và thay toàn bộ người dùng của role
├── helpers/
│   ├── role-table-filter.helper.ts   # Logic lọc/tìm/sắp xếp bảng role (giữ tên tham số SQL của v1)
│   ├── rbac-role.mapper.ts           # Entity -> response DTO (users chỉ {id, email})
│   └── available-resources.data.ts   # Danh sách resource tĩnh cho UI gán quyền
├── dto/
│   ├── rbac-core.dto.ts              # ListCoreRolesDto, CreateCoreRoleDto, UpdateCoreRoleDto, UpdateCoreRolePermissionsDto, UpdateCoreRoleUsersDto
│   └── rbac-response.dto.ts          # Response DTO: RoleListResponse, RoleResponse, PermissionResponse, RoleUserResponse
└── rbac-roles.module.ts                        # @Global: cung cấp và export RbacAccessService cho toàn app (không cần import RbacCoreModule)
```

Enums: `erp-api/src/v2/core/platform/rbac/enums/` (`erp-resource.enum.ts`, `erp-action.enum.ts`, `index.ts`), import qua `@/v2/core/platform/rbac`.

### 3.2. Guards & Decorators Tích hợp (`erp-api/src/auth/`)
```text
erp-api/src/auth/
├── guards/
│   └── core-rbac.guard.ts            # CoreRbacGuard kiểm tra @RequirePermissions qua RbacAccessService (@/v2/core/platform/rbac)
└── decorators/
    └── require-permissions.decorator.ts # Decorator khai báo { resource, action } trên endpoint
```

### 3.3. Frontend Web (`erp-web/src/modules/system/`)
```text
erp-web/src/
├── modules/system/
│   ├── api/
│   │   └── rbacCoreApi.ts            # API client: getCoreRolesApi, getCoreRolePermissionsApi, saveCoreRolePermissionsApi, etc.
│   ├── components/
│   │   └── CoreRoleDrawer.tsx        # StandardFormDrawer quản lý vai trò với View mode, Edit mode, Grouped Permission Matrix
│   ├── hooks/
│   │   ├── useCoreRoles.ts           # Hook danh sách vai trò, phân trang, lọc theo cột
│   │   ├── useCorePermissionsEditor.ts # Hook quản lý matrix quyền (toggle, toggleRow, toggleColumn, toggleAll, save)
│   │   └── useCoreRoleUsers.ts       # Hook gán và đồng bộ người dùng vào vai trò
│   └── types/
│       └── rbac.ts                   # Types Role, PermissionMap, PERMISSION_RESOURCE_GROUPS
└── pages/
    └── ErpPermissionsCorePage.tsx    # Trang Quản lý Phân quyền & Vai trò chuẩn SpreadsheetPageTemplate
```

---

## 4. Danh sách API Endpoints & RBAC Contract

Tất cả các endpoint dưới đây đều được bảo vệ bởi `JwtAuthGuard` và yêu cầu quyền `resource: ErpResource.ADMIN_USERS, action: ErpAction.MANAGE`:

**Hợp đồng bổ sung (v2):**
- Tham số `:id` và `:roleId` phải là UUID. Giá trị khác UUID trả `400` (`ParseUUIDPipe`), không đi xuống DB. Trước đây trả `500`.
- `GET /roles/:roleId/users` chỉ trả `{ users: [{ id, email }] }`. Không lộ `password_hash`.
- Response không trả entity TypeORM. Mọi response đi qua mapper/DTO trong `rbac-roles`.
- Route chuẩn là `/api/v2/rbac-roles/...` (đã bỏ `/api/v1/rbac-core`); web V1 và V2 đều gọi URL này.

| Phương thức | Endpoint | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/api/v2/rbac-roles` | Lấy danh sách vai trò có phân trang, tìm kiếm, lọc theo cột và ngày |
| `GET` | `/api/v2/rbac-roles/column-options` | Lấy danh sách options lọc động cho cột trên bảng |
| `POST` | `/api/v2/rbac-roles` | Tạo mới vai trò (`name`, `description`) |
| `PATCH` | `/api/v2/rbac-roles/:id` | Cập nhật tên, mô tả, trạng thái hoạt động của vai trò |
| `DELETE` | `/api/v2/rbac-roles/:id` | Xóa vai trò (tự động xóa cascade permissions và gán người dùng) |
| `GET` | `/api/v2/rbac-roles/:roleId/permissions` | Lấy danh sách quyền chi tiết của vai trò |
| `PATCH` | `/api/v2/rbac-roles/:roleId/permissions` | Lưu ma trận quyền của vai trò (`permissions: [{ resource, action, conditions }]`) |
| `GET` | `/api/v2/rbac-roles/:roleId/users` | Lấy danh sách người dùng được gán vào vai trò |
| `PATCH` | `/api/v2/rbac-roles/:roleId/users` | Cập nhật danh sách người dùng gán vào vai trò (`userIds: string[]`) |
| `GET` | `/api/v2/rbac-roles/collections` | Lấy danh sách toàn bộ tài nguyên (resources) khả dụng trong hệ thống; resource có action bổ sung trả kèm `actions` (hiện: `approve`, `reject` cho 4 resource procurement). |

> **Lưu ý ngữ nghĩa lưu quyền:** `PATCH .../permissions` thay toàn bộ quyền của vai trò (xóa rồi ghi lại). Client phải gửi đủ mọi dòng cần giữ, kể cả action UI không hiển thị (ví dụ `purge`, `manage`, `conditions`). Web V2 đã làm việc này từ bản sửa phân quyền Duyệt/Từ chối.

---

## 5. Logic Nghiệp vụ Trọng tâm

### 5.1. Thuật toán Đối soát Khớp Quyền (Permission Matching)
Khi một request đi qua `CoreRbacGuard`, hệ thống gọi hàm `checkPermissionMatch`:
1. Kiểm tra tài nguyên `resource`: Khớp chính xác `resource` HOẶC người dùng có quyền trên `*` (Super Admin).
2. Kiểm tra hành động `action`:
   - Nếu yêu cầu `READ`: Khớp `read`, `manage`, hoặc `*`.
   - Nếu yêu cầu `CREATE` / `UPDATE` / `DELETE`: Khớp hành động tương ứng, hoặc `manage`, hoặc `*`.
   - Nếu yêu cầu `MANAGE`: Khớp `manage` hoặc `*`.

### 5.2. Tối ưu Lưu trữ Phân quyền (Batch Compression)
Trong `useCorePermissionsEditor.ts`:
- Khi một resource có đủ cả 4 quyền (`create`, `read`, `update`, `delete`), hệ thống tự động nén thành 1 record với `action: "*"` để tối ưu số lượng dòng trong cơ sở dữ liệu.
- Ngược lại, khi đọc `action: "*"`, hệ thống tự động bung ra 4 dấu tích cho cả 4 thao tác.

### 5.3. Phân nhóm Tài nguyên Giao diện (Permission Resource Groups)
Các tài nguyên được gom thành 9 nhóm nghiệp vụ chính:
- **Tổng quan (`dashboard`)**: `dashboard`.
- **Bán hàng (`sales`)**: `sales_orders`, `sales_reports`.
- **Mua hàng (`purchasing`)**: `purchase_orders`, `purchase_requests`, `purchasing_reports`.
- **Kho & Tồn kho (`inventory`)**: `inventory_items`, `inventory_vouchers`, `goods_receipts`, `goods_issues`, `inventory_adjustments`.
- **Sản xuất & BOM (`manufacturing`)**: `bom`, `production`.
- **Garage & Dịch vụ (`garage`)**: `garage`, `garage_cashflow`.
- **VinFast & Xe cộ (`vinfast`)**: `vinfast`, `vehicles`.
- **Kế toán & Dòng tiền (`accounting`)**: `invoices`, `bank_statements`, `cash_statements`, `journal_entries`, `accounting_configs`, `payment_vouchers`, `erp_cashflow_vouchers`.
- **Quản trị & Hệ thống (`system`)**: `admin_users`, `employees`, `business_partners`, `activity_logs`, `email_ingest`, `sys_tags`, `attachments`.

---

## 6. Tích hợp Liên Module

- **Mọi Controller khác trong `erp-api`**:
  ```typescript
  @UseGuards(JwtAuthGuard, CoreRbacGuard)
  @RequirePermissions({ resource: ErpResource.DASHBOARD, action: ErpAction.READ })
  @Get('overview')
  getOverview() { ... }

  @UseGuards(JwtAuthGuard, CoreRbacGuard)
  @RequirePermissions({ resource: ErpResource.ATTACHMENTS, action: ErpAction.READ })
  @Get()
  findAll() { ... }
  ```
- **Frontend Permission Guard**:
  ```typescript
  const canReadDashboard = useHasPermission(ErpResource.DASHBOARD, ErpAction.READ);
  if (!canReadDashboard) return <Forbidden />;

  const canReadAttachments = useHasPermission(ErpResource.ATTACHMENTS, ErpAction.READ);
  if (!canReadAttachments) return <Forbidden />;
  ```

---

## 7. Quy tắc Kiểm thử & Báo cáo Chất lượng

- **Unit Test Backend**:
  ```bash
  cd erp/erp-api
  bunx jest src/v2/core/platform/rbac src/v2/modules/rbac-roles
  ```
  Gồm: spec logic thuần của lõi (`RbacAccessService`), spec `TypeOrmRbacAccessService`, spec hợp đồng route/RBAC/response, spec HTTP kiểm tra UUID (400), spec mapper và facade.
- **CI / Type Check Frontend**:
  ```bash
  cd erp/erp-web
  bun run check:ci
  ```

## Hợp đồng phân trang chuẩn v2 (pagination)

- List trả `{ items, pagination, summaries? }`; `pagination` = `{ page, pageSize, total, totalPages, next, previous }` (`next`/`previous` là số trang hoặc `null`). Không còn key phẳng `total`/`page`/`totalPages` ở cấp gốc.
- Column-options trả `{ items: { label, value }[], pagination }`. Dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage` (`src/common/utils/table-query`).
- Builder: `buildPagination` / `toPagedList` / `toPaginatedResult` (`src/common/utils/paginated-result.ts`). DTO Swagger: `PaginationMetaDto`, `ColumnOptionsResponseDto`.
- Web phải đọc `res.pagination.*`. Xem web `src/v2/shared/utils/v2FetchOptionsAdapter.ts`.

## Độ phủ RBAC controller Garage (2026-12-21, KINDU-5649)

- `CoreRbacGuard` cho qua mọi route không khai báo quyền, nên route mới thiếu `@RequirePermissions` / `@RequireAnyPermissions` sẽ hở âm thầm.
- Spec `src/auth/guards/garage-rbac-coverage.spec.ts` đọc metadata thật của mọi controller trong module `*garage*` và fail nếu thiếu `CoreRbacGuard` hoặc có route không khai báo quyền. Ngoại lệ công khai duy nhất: `CustomerCarePublicController` (webhook Zalo, xác thực chữ ký); thêm ngoại lệ phải ghi lý do trong `PUBLIC_CONTROLLERS`.
- Resource kho garage tách theo loại phiếu: `garage_stock_receipts`, `garage_stock_issues`, `garage_stock_adjustments` (chi tiết), `garage_stock_vouchers` (danh sách gộp), `garage_stock_ledger`, `garage_invoice_stock`. Bảng quyền thật là `rbac_permissions` / `rbac_roles`.
- Đã đối chiếu 2026-12-21 (chỉ SELECT) demo, greenway-staging, greenway-production: mọi role có `garage_stock_vouchers:read` đều có đủ read của receipts, issues, adjustments.

## Phân quyền theo chi nhánh (2026-12-24, KINDU-6105)

- Phạm vi chi nhánh nằm ở `rbac_permissions.conditions = { "branchIds": ["<branches_management.id>"] }`. Trống hoặc `null` là toàn công ty. Không đổi schema.
- `getUserPermissions` gộp quyền trùng giữa các vai trò bằng `mergePermissionGrants`: có một dòng không giới hạn thì cả tài nguyên không giới hạn, còn lại hợp `branchIds`.
- `CoreRbacGuard` tính phạm vi của route từ các quyền route đòi (`@RequirePermissions` giao nhau, `@RequireAnyPermissions` hợp lại). Người gọi bị giới hạn thì:
  - route PHẢI có `@BranchScoped(...)` (`src/auth/decorators/branch-scoped.decorator.ts`), chưa có thì 403. Chỉ gắn sau khi đã rà service lọc đúng theo chi nhánh.
  - header `x-erp-branch-id` bị ép về chi nhánh được phép khi không gửi; gửi chi nhánh khác (header, `queryParam` khai báo, `branchId`/`branchIds` trong body, `branchId` của dòng con) thì 403.
  - `record: { table, idParam?, bodyIdsKey? }`: guard đọc `branch_id`/`branch_ids` của bản ghi `:id` (và của các id trong body với route sửa hàng loạt); bản ghi chi nhánh khác hoặc chưa gán chi nhánh thì 403.
- `@BranchScopeRestricted()` trả `true` khi quyền bị giới hạn hoặc web gửi `x-erp-branch-strict: 1` (trang mở trong nhóm đơn vị). Service dùng để lọc chặt: bút toán không kèm bút toán chưa gán chi nhánh; tạo hóa đơn/nhân viên không chọn chi nhánh thì gán chi nhánh đang khóa.
- Route đã gắn: `api/v2/employees` (kèm `import/template`), `api/v2/invoices` (danh sách, `stats`, `:id/attachments`, documents, `bulk-set-*`, dòng hóa đơn và `lines/items`, xuất dòng, `files/zip`, `partner-debt-analytics`, `:id/sync-detail`), `api/v2/cashflow-vouchers-management` (read, command, `bank-accounts`, `cash-books`, số dư đầu kỳ, `statement-files`, `import/*`, `export/*`, `reports/b03` với `queryParam: 'branchId'`), `api/v2/journal-entries-finance`, `api/v2/financial-statements-finance` (`trial-balance`, `b02`, `b01`, `opening-balances`), `erp-invoices/debts` (danh sách và `column-options`).
- Cố ý chưa gắn nên người bị giới hạn nhận 403: ghép hóa đơn điều chỉnh (`invoice-adjustment-match`), `POST employees/import`, tạo/sửa/xóa tài khoản ngân hàng và sổ quỹ, chi tiết công nợ theo MST, mọi route V1 khác. Mở thêm thì rà service trước.
- `@StrictBranchId()` trả chi nhánh của header chỉ khi phải lọc chặt (quyền bị giới hạn hoặc `x-erp-branch-strict: 1`), ngược lại `undefined`. Dùng cho chỗ người xem toàn công ty không được lọc theo chi nhánh shell.
- Guard chỉ soi `branchId`/`branchIds`. FK sang bản ghi có chi nhánh (tài khoản ngân hàng, sổ quỹ) phải kiểm trong service: `CashflowMasterBalanceService.assertOwnerInBranch` / `assertBalanceInBranch`, dùng ở số dư, import và `POST manual`. Tạo tay hoặc import không chọn chi nhánh thì dòng nhận chi nhánh đang khóa.
- Body multipart chưa được parse lúc guard chạy (interceptor file chạy sau), nên `branchId` trong form import phải kiểm lại ở facade (`CashflowImportFacade.assert`).
- Route có tham số `?branchId` riêng (B03) phải khai `queryParam`, nếu không query thắng header đã ép.
- `GET /api/v2/branches` không gắn `@BranchScoped` (quyền `branches` không mang `branchIds`) nhưng đọc `@StrictBranchId()`: đang khóa chi nhánh thì chỉ trả chi nhánh đó, để ô lọc cột Chi nhánh không gợi ý chi nhánh khác.
- Hộp Chờ duyệt (`api/v2/approvals-inbox`) không qua `CoreRbacGuard`: `ApprovalsInboxService.allowedSources` tự tính phạm vi bằng `resolveRouteBranchScope` và truyền `strictBranchIds` cho nguồn (không kèm chứng từ chưa gán chi nhánh).
- Sơ đồ chứng từ liên kết (`document-graph`): `DocumentGraphService.build` đọc quyền một lần, loại chứng từ nào quyền đọc bị giới hạn chi nhánh thì hỏi `reader.branchesOf(nodes)`; chứng từ liên kết thuộc chi nhánh khác, chưa gán chi nhánh, hoặc bộ đọc không khai `branchesOf` thì bị che (`restricted`, ẩn số tiền, đối tác, nhãn cạnh). `FinanceGraphReader.branchesOf` tra `finance_invoices`, `cashflow_vouchers_management`, `journal_entries_finance`. Chứng từ gốc vẫn do route kiểm.
- Bản ghi gán nhiều chi nhánh: người của một chi nhánh trong đó đọc và sửa được cả bản ghi (chủ ý, guard dùng `some`).
- Vai trò mẫu trên `erp_demo` (tạo qua API 2026-12-24): `Kế toán Đào Trí`, `Kế toán Phổ Quang`, mỗi vai trò 18 quyền (6 tài nguyên dùng chung bảng × read/create/update) kèm `branchIds` của chi nhánh. Staging và production chưa có.
- Lưu quyền (`PATCH /api/v2/rbac-roles/:roleId/permissions`): `normalizeGrantConditions` kiểm `branchIds` là mảng UUID của chi nhánh còn tồn tại, sai thì 400 và quyền cũ giữ nguyên (kiểm trước khi xóa).
- Smoke: `bun run test:smoke:rbac-branch-scope` (52 kiểm tra, tự tạo và dọn vai trò, tài khoản `ai-test-branch-*`).
- Cập nhật 2026-12-24 (KINDU-6134): `api/v2/invoice-debts-finance` (công nợ V2 theo đối tác) gắn `@BranchScoped()` ở mức controller; người bị giới hạn chi nhánh chỉ thấy công nợ của hóa đơn gắn chi nhánh mình, gửi chi nhánh khác bị 403.

## Danh sách tài nguyên cho ma trận quyền (2026-12-26, KINDU-6419)

- `available-resources.data.ts` xếp theo phân hệ, tên tiếng Việt. `actions` có `approve`/`reject` cho `journal_entries`, đơn mua và đề nghị mua, chỉ `approve` cho `fixed_assets`. Spec cùng thư mục chặn trùng tài nguyên và tài nguyên không có trong enum.
- Thêm tài nguyên ở đây thì thêm vào nhóm ở web (`rbac-roles/domain/data/permissionGroups.data.ts`) và cân nhắc 15 vai trò mẫu (`roleTemplates.data.ts`). Vai trò mẫu chỉ có ở web, API không có bảng hay endpoint riêng.
