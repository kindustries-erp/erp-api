---
name: business-partners-core
description: Module tri thức Đối tác (Khách hàng & Nhà cung cấp) phía API erp-api (src/v2/core/data/business-partners & src/v2/modules/business-partners-management). Bảng business_partners_management, hợp đồng API v2 (envelope, lọc/sắp xếp/subtotal qua table-query), quy tắc sinh mã NCC-/KH-/DT-, kiểm tra trùng mã, RBAC business_partners và các module phụ thuộc entity.
---

# 📦 Module Tri Thức: Business Partners (API V2)

## 1. Phạm vi

- Route chính: `/api/v2/business-partners`; đã bỏ alias `/api/v1/business-partners` (web V1 và V2 cùng gọi `/api/v2`, spec `business-partner.routes.spec.ts`). Quyền: `ErpResource.BUSINESS_PARTNERS` (`business_partners`) với READ, CREATE, UPDATE, DELETE.
- Phân loại bằng `partnerType`: `CUSTOMER` (khách hàng) hoặc `VENDOR` (nhà cung cấp). Loại khác được chấp nhận và sinh mã tiền tố `DT-`.
- Xóa là xóa mềm (`isDeleted`). Không có audit log, không có khóa bi quan (không có số dư).
- Web tiêu thụ: V1 `src/modules/business-partners-core`, `src/modules/partners`, PO drawers; V2 `src/v2/modules/business-partners-customers` và `business-partners-suppliers` (xem skill `business-partners` của erp-web).

## 2. Cấu trúc (Theo chuẩn `/erp-api-structure` V2 Core & Modules)

```text
src/v2/
├── core/business-partners-core/
│   ├── core.manifest.json                     # Khai báo họ core (listCoreFamilies nhận diện)
│   ├── index.ts                               # Barrel export cho alias @/v2/core/data/business-partners
│   ├── business-partners-core.module.ts       # Module lõi xuất TypeOrmModule & Core services
│   ├── contracts/
│   │   └── business-partner.contract.ts       # IBusinessPartner, PartnerType
│   ├── entities/
│   │   ├── business-partner.entity.ts     # Entity BusinessPartner dùng chung toàn hệ thống
│   │   └── index.ts
│   ├── dto/                                   # create/update/query/response DTOs
│   ├── helpers/
│   │   ├── business-partner.mapper.ts (+ .spec)       # entity <-> response DTO
│   │   └── business-partner-code.helper.ts (+ .spec)  # sinh mã, chuẩn hóa mã (hàm thuần)
│   └── services/
│       ├── business-partner-query.service.ts (+ .spec) # lọc, sắp xếp, tổng, column-options, mã đã dùng
│       ├── business-partner-command.service.ts (+ .spec) # kiểm tra trùng mã và MST, create/update/softDelete
│       ├── business-partner-invoice-sync.service.ts (+ .spec) # đồng bộ đối tác từ hóa đơn, ensureFromInvoiceKey
│       ├── business-partner-options.service.ts (+ .spec) # danh sách chọn đối tượng cho sao kê
│       └── business-partners-core.service.ts (+ .spec) # Facade lõi cho các service/module khác
└── modules/business-partners-management/
    ├── index.ts                               # Barrel export cho module
    ├── business-partners-management.module.ts  # Đăng ký Controller và Facade, import BusinessPartnersCoreModule
    ├── business-partners-management.service.ts # Facade Service của module HTTP (+ .spec)
    └── controllers/
        ├── business-partner.controller.ts (+ .spec) # Phục vụ ['api/v2/business-partners', 'business-partners']
        └── business-partner.routes.spec.ts          # Test đảm bảo cả route V1 và V2 đều pass
```

Helper khóa dùng chung (ngoài module): `src/common/utils/invoice-partner-key.util.ts` (MST/CCCD, biểu thức SQL tên/MST từ hóa đơn; công nợ và đồng bộ dùng chung).

## 3. Schema (đã xác minh đối chiếu với DB, chỉ đọc)

Bảng `business_partners_management`: `id uuid` (PK), `code varchar(255) NOT NULL` (unique index toàn cục), `name` (bắt buộc), `display_name`, `partner_type` (bắt buộc), `tax_code`, `phone`, `email`, `address text`, `contact_name`, `status varchar(255) NOT NULL` (mặc định `ACTIVE`), `notes text`, `is_deleted boolean NOT NULL`, `created_at`, `updated_at` (timestamp không múi giờ).
- Tên bảng đổi từ `erp_business_partners` ngày 2026-12-22 (KINDU-5269, migration `20261222100000-drop-erp-prefix-v2-tables`). View `erp_business_partners` (`SELECT *`, ghi được) giữ cho SQL V1; code V2 dùng tên mới. Đổi kiểu cột phải bỏ view trước, xem `erp-api-structure/references/v2-module.md` mục 0b.

Index unique trên `code` chỉ áp dụng cho bản ghi chưa xóa mềm (partial, sau migration `20261018160000`). Trước migration, index DB là unique toàn bảng.

## 4. Hợp đồng API

| Endpoint | Response |
| :--- | :--- |
| `GET /` | `{ items, total, page, pageSize, totalPages, summaries }` |
| `GET /column-options?column&search&page&pageSize&filters&partnerType` | `{ items: [{label, value}], total, next }` |
| `GET /next-code?partnerType` | `{ nextCode }` |
| `GET /:id` | `{ message, data }` |
| `POST /` | `{ message: 'Tạo thành công', data }` |
| `PATCH /:id` | `{ message: 'Cập nhật thành công', data }` |
| `DELETE /:id` | `{ message: 'Xóa thành công', data }` (xóa mềm) |
| `GET /options?direction=IN|OUT&search&page&pageSize` | `{ items: [{partnerId, code, name, taxCode, partnerType, source: MASTER|INVOICE}], total, page, pageSize, totalPages }`. Quyền: một trong `business_partners`, `bank_statements`, `cash_statements` (READ). `OUT` = khách hàng (tiền thu), `IN` = NCC (tiền chi) |
| `POST /sync-from-invoices` | Body `{ dryRun?: boolean }` → `{ message, dryRun, count, items: [{taxCode, name, address, partnerType}] }`. Tạo đối tác cho từng MST còn thiếu (1 MST = 1 đối tác, loại theo chiều có nhiều hóa đơn hơn, hòa → CUSTOMER). Chạy lại không tạo trùng. Quyền: `business_partners` CREATE |

- `data` là response DTO: `id, code, name, displayName, partnerType, taxCode, phone, email, address, contactName, status, notes, createdAt, updatedAt`. Không có `isDeleted` (V1 có trả trường này).
- `summaries`: BP không có cột số nên whitelist rỗng. Gửi `summary_keys` thì mọi key trả `null`; không gửi thì `{}`. Web tự đặt metric đếm cho cột `code` (`countMetric` trong `useBusinessPartnersQuery`).
- `status` validate `IsIn(ACTIVE, INACTIVE)` (sinh từ fieldSpec `status`). V1 nhận chuỗi tự do.

### 4.1 Lọc, sắp xếp, tìm kiếm

- Tham số: `search` (toàn cục trên 7 cột: code, name, displayName, taxCode, phone, email, contactName; nhiều từ khóa cách nhau bằng `;`), `partnerType`, `status`, `sort` (`a,-b`), `column_filters`, `column_search`, `column_operators`, `date_ranges`, `date_from`/`date_to` (áp cho `createdAt`, múi giờ +07:00).
- Cột lọc được (whitelist `TABLE_COLUMNS`): code, name, displayName, partnerType, taxCode, phone, email, address, contactName, status, notes, createdAt. Key camelCase và snake_case đều được chấp nhận.
- Logic lọc dùng helper chung `src/common/utils/table-query/`.

### 4.2 Quy tắc mã

- Không nhập mã: tự sinh theo loại. Tiền tố: `NCC-` (VENDOR hoặc không truyền), `KH-` (CUSTOMER), `DT-` (loại khác). Số = lớn nhất đuôi số trong các mã có tiền tố hoặc thuộc loại đó, cộng 1, đệm 3 chữ số.
- Mã nhập vào được `trim` và viết hoa trước khi kiểm tra.
- Trùng mã: so sánh không phân biệt hoa thường, chỉ với bản ghi chưa xóa mềm. Khi sửa thì loại trừ chính bản ghi đó. Trùng thì trả 400 `Mã đối tác "X" đã tồn tại trên hệ thống`.
- Khi sửa, mã rỗng hoặc chỉ có khoảng trắng thì giữ mã cũ.
- Mã đã xóa mềm không dùng lại được (xem mục 7).

### 4.3 Quy tắc MST

- MST (`taxCode`) sau khi trim là khóa gom đối tác từ hóa đơn: một MST chỉ thuộc một đối tác chưa xóa mềm. Tạo/sửa trùng MST trả 400 `MST "X" đã thuộc đối tác "CODE"` (kiểm ở `BusinessPartnerCommandService.assertTaxCodeAvailable`, không có ràng buộc DB).
- Index `IDX_business_partners_management_tax_code` (partial, `is_deleted = false`) để tra cứu khi đồng bộ.
- Khóa tìm-hoặc-tạo từ hóa đơn (`ensureFromInvoiceKey`): có MST thì theo MST; không có MST thì theo tên (không phân biệt hoa thường, chỉ đối tác không MST).

## 5. Phụ thuộc từ module khác

Entity `BusinessPartner` được export từ `@/v2/core/data/business-partners` và được import bởi: `sales-orders-core`, `goods-issues-core`, `goods-receipts-core`, `purchase-orders-core` (ManyToOne `supplier`), `operating-expenses-core` (ManyToOne `supplier`), `public-warranty`, `basic-masters-core`, `bank-transactions-core` (ManyToOne `partner` trên `erp_bank_transactions.partner_id`, `ON DELETE SET NULL`), `db/data-source.ts`, và các script seed.

Module nhận `BusinessPartnersCoreService` (export từ `BusinessPartnersCoreModule` qua `@/v2/core/data/business-partners`): `bank-transactions-core` (gọi `ensurePartnerForInvoiceKey` khi gán đối tượng từ hóa đơn, và `listOptions` cho danh sách chọn).

## 6. Kiểm thử

```bash
cd erp/erp-api
bun run type:check
bunx jest src/v2/core/data/business-partners src/v2/modules/business-partners-management --forceExit
bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --strict --path=src/v2/core/data/business-partners
bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --strict --path=src/v2/modules/business-partners-management
```

## 7. Hạn chế đã biết (giữ hành vi V1, chưa sửa)

- **Trùng với mã đã xóa mềm gây 500 (đã sửa trong code, chưa chạy trên DB).** Entity khai báo partial unique index `UQ_business_partners_management_code_active` (`WHERE is_deleted = false`). Migration `20261018160000-PartialUniqueBusinessPartnerCode.ts` thay index cũ `IDX_41e4debe2f4b2b1b011a6c6a9f`. Trước khi chạy, kiểm tra không có mã trùng giữa các bản ghi chưa xóa.
- Thay đổi có chủ đích so với V1: `GET`, `PATCH`, `DELETE` trên bản ghi đã xóa mềm trả 404. V1 `remove` không kiểm tra `isDeleted` nên xóa lại được và ghi đè bản ghi.
- `PATCH :id` và `DELETE :id` dùng `ParseUUIDPipe`, id sai định dạng trả 400 (V1 không có).

## 8. Liên quan

- Skill tổng: `erp-api-structure` (hợp đồng, bẫy, quy trình chuyển module cũ).
- Web: `erp-web/.agents/skills/modules/business-partners/SKILL.md`.

## extraData (JSON tùy biến, 2026-11-08)

- **DB**: cột `extra_data jsonb NOT NULL DEFAULT '{}'` (CHECK: object) trên: `business_partners_management`. Migration `20261108120000-add-extra-data-to-v2-tables.ts`. Dữ liệu cũ là `{}`.
- **DTO**: field `extraData?: Record<string, unknown>` (`@ExtraDataField()`, base-core). Không gửi thì không đổi.
- **Ghi**: tạo mặc định `{}`. Sửa header merge cấp 1 (`null` xóa key). Dòng chứng từ ghi theo payload, không merge.
- **Giới hạn**: 16 KB, sâu 5 cấp, key ≤ 64 ký tự, cấm `__proto__`/`constructor`/`prototype` (400 qua `RejectUnsafeExtraDataPipe` và service).
- **Response**: luôn có `extraData` (object).

## Hợp đồng phân trang chuẩn v2 (pagination)

- List trả `{ items, pagination, summaries? }`; `pagination` = `{ page, pageSize, total, totalPages, next, previous }` (`next`/`previous` là số trang hoặc `null`). Không còn key phẳng `total`/`page`/`totalPages` ở cấp gốc.
- Column-options trả `{ items: { label, value }[], pagination }`. Dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage` (`src/common/utils/table-query`).
- Builder: `buildPagination` / `toPagedList` / `toPaginatedResult` (`src/common/utils/paginated-result.ts`). DTO Swagger: `PaginationMetaDto`, `ColumnOptionsResponseDto`.
- Web phải đọc `res.pagination.*`. Xem web `src/v2/shared/utils/v2FetchOptionsAdapter.ts`.

## Danh mục dùng chung theo phân hệ và liên kết (2026-12-24, KINDU-6175)

- **Nguyên tắc**: `business_partners_management` là danh mục gốc duy nhất. Phân hệ không có danh mục đối tác riêng; đối tác thuộc phân hệ nào thì có một dòng ở `business_partner_scopes_management`. Một đối tác dùng cho nhiều phân hệ = một bản ghi, nhiều dòng phân hệ.
- **Bảng phân hệ** `business_partner_scopes_management`: `partner_id`, `group_key` (`GARAGE`, `VINFAST`; khai ở `PARTNER_SCOPE_GROUPS`), `role` (`CUSTOMER` / `VENDOR` / `BOTH`), `account_key`, `local_code` (mã riêng trong phân hệ; Garage là tài khoản KGara + mã khách trên phiếu). Unique: `(partner_id, group_key)` và `(group_key, account_key, local_code)`.
- **Bảng liên kết** `business_partner_links_management`: nối hai đối tác thay cho gộp. `link_type` = `SAME_ENTITY` (cùng một đối tượng: tạo trùng, vừa là khách vừa là NCC) hoặc `RELATED`. Cặp lưu theo thứ tự id, gỡ là xóa mềm. Không gộp, không sửa mã, không chuyển chứng từ.
- **API**: `GET /api/v2/business-partners?groupKey=GARAGE,VINFAST` (lọc theo phân hệ); response có `scopes`. `POST`/`PATCH` nhận `scopes: [{ groupKey, role?, accountKey?, localCode? }]`: gửi là thay toàn bộ, không gửi thì giữ nguyên; trong một dòng, không gửi `accountKey`/`localCode` thì giữ giá trị đang có, vai trò mặc định theo loại đối tác. `GET|POST /:id/links`, `DELETE /:id/links/:linkId`.
- **Hai chiều với Garage**: tạo/sửa khách Garage gọi `ensurePartnerForGarageCustomer` (trùng MST thì nối, không thì tạo đối tác + dòng phân hệ). Gắn phân hệ `GARAGE` cho đối tác gọi `GaragePartnerBridgeService.syncFromPartner` (nối hoặc tạo khách Garage). `garage_customers.business_partner_id` là cầu nối.
- **Bút toán**: `journal_entries_finance.partner_id` và `journal_entry_lines_finance.partner_id` (chỉ dòng 131/331). Adapter hạch toán tìm đối tác bằng `posting-flow-finance/helpers/posting-partner.sql.ts`.
- **Script dữ liệu cũ**: `src/v2/modules/business-partners-management/scripts/unify-business-partners.ts` (dry-run mặc định; `--apply --confirm=<DB>`). Script tự tạo đối tác cho MST trên hóa đơn (`create-invoice-partners.ts`, cùng quy tắc `sync-from-invoices`), không cần gọi API trước. Khách Garage ghép với phiếu theo tài khoản + mã KGara gốc; trùng mã `MAIN` khác tên thì không ghép, xuất bằng `--review=<file.csv>`. Chạy lại không tạo trùng. Đã ghi: `erp_demo` 2026-12-24, `erp_greenway_staging` 2026-12-26. `erp_greenway_production` mới chạy thử (ROLLBACK) 2026-12-26, chưa ghi.
- **Ranh giới**: SQL ghi bảng sổ phải nằm trong `journal-entries-finance` (`helpers/journal-partner-backfill.sql.ts`), có test `journal-write-boundary.spec.ts` chặn.
