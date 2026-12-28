---
name: garage-goods-receipts
description: Module tri thức Quản lý Nhập kho và Quản lý kho Garage (Garage Goods Receipts & Inventory) trong erp-api (v2/modules/goods-receipts-garage) và erp-web. Chứa database schema (goods_receipts_garage, goods_receipt_lines_garage, inventory_balances_garage), DTOs, API endpoints, logic ghi sổ POSTED (tăng tồn kho), logic hủy CANCELLED (giảm hoàn tồn kho), và kiến trúc Web V2 theo chuẩn Atomic Design.
---

# 🏬 Module Tri Thức: Nhập Kho & Quản Lý Kho Garage (Garage Goods Receipts & Inventory)

## 1. Tổng quan Nghiệp vụ

Phân hệ Nhập kho và Quản lý kho Garage (`src/v2/modules/goods-receipts-garage` trên Backend và `src/v2/modules/goods-receipts-garage` trên Frontend) phục vụ nhập vật tư, phụ tùng thay thế và linh kiện phục vụ sửa chữa xe tại xưởng dịch vụ/garage.

Các nghiệp vụ trọng tâm:
- **Lập phiếu nhập kho Garage**: Nhập thông tin nhà cung cấp, ngày nhập kho, chi nhánh tiếp nhận, ghi chú và danh sách phụ tùng chi tiết (Mã SKU, tên phụ tùng, đơn vị tính, số lượng, đơn giá, thành tiền).
- **Trạng thái phiếu**:
  - `DRAFT`: Phiếu nháp, có thể chỉnh sửa chi tiết phụ tùng hoặc xóa phiếu.
  - `POSTED`: Đã ghi sổ nhập kho. Ghi sổ tồn garage `garage_stock_*` qua orchestrator `procurement-process-garage` (chứng từ `GOODS_RECEIPT_GARAGE`). Không thể chỉnh sửa trực tiếp.
  - `CANCELLED`: Hủy phiếu nhập kho đã ghi sổ. Đảo bút toán trong sổ tồn garage (`_CANCEL`).
- **Tồn kho Garage**: nguồn đúng là sổ `garage_stock_balances/transactions/cost_layers` (xem skill `inventory-movements-core`). Bảng cũ `inventory_balances_garage` không còn được ghi (chỉ còn entity đăng ký, dữ liệu cũ giữ nguyên).

---

## 2. Database Schema & Quan hệ Dữ liệu

> [!NOTE]
> Trong mã nguồn TypeScript, `GarageGoodsReceipt` kế thừa từ `BaseGoodsReceiptEntity` và `GarageGoodsReceiptLine` kế thừa từ `BaseGoodsReceiptLineEntity` (tại `@/v2/core/data/goods-receipts/entities/`), giúp tái sử dụng toàn bộ schema cột chung trong khi tên bảng PostgreSQL và index vẫn duy trì độc lập hoàn toàn.

### Bảng `goods_receipts_garage` (Header)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `receipt_no` | `varchar(100)` | NO | — | Mã số phiếu (Unique, vd: `GGR-2026-0001`) |
| `receipt_date` | `date` | NO | — | Ngày nhập hàng thực tế |
| `supplier_id` | `uuid` | YES | `NULL` | ID nhà cung cấp |
| `supplier_name` | `varchar(255)` | YES | `NULL` | Tên nhà cung cấp |
| `branch_id` | `varchar(100)` | YES | `NULL` | ID chi nhánh nhận hàng; tối đa 1 chi nhánh, `NULL` = nhóm không chi nhánh |
| `branch_name` | `varchar(255)` | YES | `NULL` | Tên chi nhánh nhận hàng |
| `total_amount` | `numeric(15,2)` | NO | `0` | Tổng giá trị hàng nhập |
| `status` | `varchar(50)` | NO | `'DRAFT'` | Trạng thái (`DRAFT`, `POSTED`, `CANCELLED`) |
| `payment_status` | `varchar(50)` | NO | `'UNPAID'` | Trạng thái thanh toán |
| `remarks` | `text` | YES | `NULL` | Ghi chú phiếu |
| `created_by` | `varchar(100)` | YES | `NULL` | User tạo |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật |
| `deleted_at` | `timestamptz` | YES | `NULL` | Thời điểm xóa mềm |

### Bảng `goods_receipt_lines_garage` (Detail Lines)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `receipt_id` | `uuid` | NO | — | FK trỏ về `goods_receipts_garage.id` (CASCADE) |
| `item_code` | `varchar(100)` | NO | — | Mã phụ tùng (SKU) |
| `item_name` | `varchar(255)` | NO | — | Tên phụ tùng |
| `unit` | `varchar(50)` | YES | `'Cái'` | Đơn vị tính |
| `qty_received` | `numeric(12,2)` | NO | `0` | Số lượng nhập |
| `unit_cost` | `numeric(15,2)` | NO | `0` | Đơn giá nhập |
| `amount` | `numeric(15,2)` | NO | `0` | Thành tiền (`qty_received * unit_cost`) |
| `notes` | `text` | YES | `NULL` | Ghi chú dòng |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật |

### Bảng `inventory_balances_garage` (cũ, không còn được ghi; cột thực tế là `qty_on_hand`, không phải `quantity`)
| Cột | Kiểu dữ liệu | Nullable | Default | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `item_code` | `varchar(100)` | NO | — | Mã phụ tùng (Unique kết hợp cùng `branch_id`) |
| `item_name` | `varchar(255)` | YES | `NULL` | Tên phụ tùng |
| `unit` | `varchar(50)` | YES | `'Cái'` | Đơn vị tính |
| `branch_id` | `varchar(100)` | YES | `NULL` | Chi nhánh lưu kho |
| `quantity` | `numeric(12,2)` | NO | `0` | Số lượng tồn kho hiện tại |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật |

---

## 3. API Endpoints (`/api/v2/garage-goods-receipts`)

| Phương thức | Endpoint | Resource RBAC | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v2/garage-goods-receipts` | `garage_goods_receipts:read` | Lấy danh sách phân trang, tìm kiếm, lọc theo cột |
| `GET` | `/api/v2/garage-goods-receipts/options` | `garage_goods_receipts:read` | Lấy danh sách distinct options cho bộ lọc cột |
| `GET` | `/api/v2/garage-goods-receipts/next-code` | `garage_goods_receipts:read` | Sinh mã phiếu kế tiếp tự động (`GGR-YYYY-XXXX`) |
| `GET` | `/api/v2/garage-goods-receipts/:id` | `garage_goods_receipts:read` | Xem chi tiết phiếu kèm toàn bộ dòng phụ tùng |
| `POST` | `/api/v2/garage-goods-receipts` | `garage_goods_receipts:create` | Tạo mới phiếu nhập và lưu danh sách dòng hàng |
| `PUT` | `/api/v2/garage-goods-receipts/:id` | `garage_goods_receipts:update` | Cập nhật phiếu nhập kho ở trạng thái `DRAFT` |
| `POST` | `/api/v2/garage-goods-receipts/:id/post` | `garage_goods_receipts:update` | Ghi sổ phiếu nhập: chuyển status `POSTED` & tăng tồn kho |
| `POST` | `/api/v2/garage-goods-receipts/:id/cancel` | `garage_goods_receipts:update` | Hủy phiếu đã ghi sổ: chuyển `CANCELLED` & hoàn trừ tồn kho |
| `DELETE` | `/api/v2/garage-goods-receipts/:id` | `garage_goods_receipts:delete` | Xóa mềm phiếu nhập kho |

---

## 4. Frontend Web V2 Architecture

- **Thư mục module**: `erp/erp-web/src/v2/modules/goods-receipts-garage/`
- **Routing URL**: `/garage-goods-receipts`
- **Cấu trúc Atomic Design**:
  - `domain/entities/`: Entity interfaces & Form contracts.
  - `domain/rules/`: Validation và dirty checking rules.
  - `components/molecules/`: Badges trạng thái semantic (`GarageGoodsReceiptStatusBadge`).
  - `components/organisms/`: Bảng dữ liệu chuẩn hóa, Lưới dòng hàng (`GarageGoodsReceiptLinesTable`, `GarageGoodsReceiptLineRow`), Form sections.
  - `drawers/`: Drawer chi tiết & chỉnh sửa (`GarageGoodsReceiptDrawer` sử dụng `V2StandardDrawer`).
  - `pages/`: Template trang V2 (`GarageGoodsReceiptsPage`).

---

## 5. Kiến Trúc Kế Thừa V2 Core & Phân Quyền RBAC

### Kế thừa V2 Core Base Voucher Engine
Module `garage-goods-receipts` (`src/v2/modules/goods-receipts-garage/`) sử dụng cơ chế **Mô hình 2 (Bảng DB riêng biệt, Kế thừa Engine ở Tầng Code)**:
- **DB riêng biệt**: Dùng các bảng `goods_receipts_garage`, `goods_receipt_lines_garage`; tồn nằm ở sổ `garage_stock_*`.
- **Tái sử dụng Engine từ V2 Core**: Inject `BaseVoucherEngineService` từ `src/v2/core/data/goods-receipts/`:
  - Số phiếu `GGR-YYYYMMDD-XXX` cấp lúc lưu bằng `nextDocumentNo` (khóa theo tiền tố và ngày, trong transaction của `create`) khi client không gửi `receiptNo`. `generateDailyReceiptNo` chỉ phục vụ `next-code`, là số dự kiến để hiện trên form. Số tự gõ bị trùng trả 409.
  - `sumLineAmounts`: Tính tổng tiền chi tiết từ các dòng hàng.
  - `validateVoucherTransition`: Xác thực chuyển trạng thái DRAFT -> POSTED -> CANCELLED và chặn sửa/xóa khi không hợp lệ.
  - Ghi tồn: `post`/`cancel` giao cho `GarageProcurementProcessService` (module `procurement-process-garage`), không tự ghi tồn.

### Phân quyền RBAC
- **Migration**: `SeedGarageGoodsReceiptsPermissions20261103085000` tự động sao chép các quyền READ, CREATE, UPDATE, DELETE từ resource `garage` sang `garage_goods_receipts`.
- **Backend Guard**: Controller được bảo vệ bởi `@UseGuards(JwtAuthGuard, CoreRbacGuard)` và `@RequirePermissions({ resource: ErpResource.GARAGE_GOODS_RECEIPTS, action: ... })`.
- **Rbac Core Collections API**: Đã khai báo `{ resource: ErpResource.GARAGE_GOODS_RECEIPTS, label: 'Nhập kho Garage (Garage Goods Receipts)' }` trong `rbacCoreService.getAvailableResources()` (`GET /api/v2/rbac-roles/collections`) để hiển thị trực tiếp trên ma trận phân quyền `ErpPermissionsCorePage`.
- **Frontend RBAC**: Khai báo `garage_goods_receipts` trong `RBAC_COLLECTIONS` và `PERMISSION_RESOURCE_GROUPS` (nhóm "Garage & Xưởng dịch vụ") trên Web giúp quản trị viên phân quyền linh hoạt qua Role Drawer và Permission Matrix.

## 8. Cập nhật 2026-11-05: nối đơn mua Garage

- Migration `20261105103500-LinkGarageGoodsReceiptsToProcOrders`: phiếu có `garage_procurement_order_id` (FK RESTRICT, có chỉ mục), dòng có `procurement_order_line_id`. Đều nullable; phiếu không nối thì hành vi cũ giữ nguyên.
- `post` phiếu có PO: kiểm tra PO tồn tại và chưa xóa, cùng chi nhánh (null so với null), cùng NCC, mọi dòng có `procurement_order_line_id`, rồi gọi `applyGoodsReceipt` trong transaction.
- `cancel` phiếu đã POSTED có PO: gọi `revertGoodsReceipt`, số đã nhận trên PO giảm; PO từ CLOSED tự mở lại thành ISSUED nếu không còn đủ.
- Tồn kho: `balanceBranch` dùng `IsNull()` khi chi nhánh null, không khớp nhầm mọi chi nhánh. Chưa có khóa dòng tồn (`pessimistic_write`) khi cộng/trừ tồn.
- Module phụ thuộc: `garage-goods-receipts-core.module` import `GarageProcurementOrdersModule`.

## 9. Cập nhật 2026-11-05: khóa phiếu và tồn

- `post`/`cancel` khóa phiếu bằng `pessimistic_write` rồi mới kiểm trạng thái, nên post lặp hoặc post song song cùng phiếu bị chặn (400 từ lần sau).
- Tồn được cập nhật qua `GarageInventoryBalanceService`: khóa từng mặt hàng theo `itemCode` tăng dần; dòng tồn mới tạo bằng `INSERT ... ON CONFLICT DO NOTHING` theo hai partial unique index (`UQ_garage_inv_bal_branch_item`, `UQ_garage_inv_bal_null_branch_item`, migration `20261105105500`).
- Thứ tự khóa: phiếu GR → đầu đơn PO → dòng PO → dòng tồn (theo itemCode). Không đảo thứ tự.
- Đã đóng: `update` phiếu nháp khóa phiếu bằng `pessimistic_write` trong transaction, kiểm trạng thái trên bản đã khóa rồi mới ghi dòng. Một lần post đồng thời không thể bị sửa dòng chồng lên.

## 10. Cập nhật 2026-11-06: chi nhánh tùy chọn

- `branch_id` nullable từ đầu, không đổi schema. Một phiếu chọn tối đa 1 chi nhánh hoặc để trống (`NULL`).
- DTO tạo/sửa: `branchId` và `branchName` nhận `null`. Web gửi `null` khi người dùng bỏ trống, để `PUT`/`PATCH` xóa được chi nhánh cũ. Mapper (`toGarageGoodsReceiptEntityFields`) giữ `null` và chỉ bỏ `undefined`.
- Tồn kho khi post: `branch_id = NULL` cộng vào nhóm không chi nhánh (`UQ_garage_inv_bal_null_branch_item`). Không đổi logic tồn kho.
- Kiểm tra cùng chi nhánh với PO (`garage-goods-receipt-command.service.ts`): so sánh có xử lý null, hai bên cùng trống thì hợp lệ.
- Spec: `garage-goods-receipt.mapper.spec.ts` (giữ `null`, không ghi đè khi thiếu).

## extraData (JSON tùy biến, 2026-11-08)

- **DB**: cột `extra_data jsonb NOT NULL DEFAULT '{}'` (CHECK: object) trên: `goods_receipts_garage`, `goods_receipt_lines_garage`. Migration `20261108120000-add-extra-data-to-v2-tables.ts`. Dữ liệu cũ là `{}`.
- **DTO**: field `extraData?: Record<string, unknown>` (`@ExtraDataField()`, base-core). Không gửi thì không đổi.
- **Ghi**: tạo mặc định `{}`. Sửa header merge cấp 1 (`null` xóa key). Dòng chứng từ ghi theo payload, không merge.
- **Giới hạn**: 16 KB, sâu 5 cấp, key ≤ 64 ký tự, cấm `__proto__`/`constructor`/`prototype` (400 qua `RejectUnsafeExtraDataPipe` và service).
- **Response**: luôn có `extraData` (object).

## 11. Cập nhật 2026-11-11: hợp nhất tồn vào sổ garage_stock

- `post`/`cancel` chỉ còn `GarageProcurementProcessService.postReceipt/cancelReceipt(id)`: khóa phiếu `pessimistic_write` → kiểm trạng thái → (có PO) kiểm khớp chi nhánh/NCC/dòng → nhận hàng vào PO → `StockMovementEngineService.post` (IN/RECEIPT, `WEIGHTED_AVG`, `documentType GOODS_RECEIPT_GARAGE`, `documentId` = id phiếu) → POSTED. Cancel: hoàn PO + `reverse` → CANCELLED. Cùng một transaction; thông báo gửi sau commit.
- Không tạo `garage_stock_receipts`: phiếu GR là chứng từ nhập duy nhất.
- Đã gỡ `GarageInventoryBalanceService` và cơ chế kẹp tồn về 0 khi hủy. Engine chặn tồn âm; dòng có `qty_received <= 0` giờ làm post lỗi (trước đây cộng 0).
- Thứ tự khóa: phiếu GR → PO → dòng PO → dòng sổ tồn.

## 12. Cập nhật 2026-11-11: phiếu nhập bắt buộc gắn đơn mua

- `CreateGarageGoodsReceiptDto.garageProcurementOrderId` **bắt buộc** (`@IsUUID`). Update không đổi được đơn (400 "Không đổi được đơn mua của phiếu nhập"); phiếu cũ chưa có đơn được gắn đơn lần đầu.
- Create/update nạp đơn (`helpers/garage-receipt-order.helper.ts`): đơn phải tồn tại, chưa xóa, `ISSUED`, chưa `FULL`. **NCC và chi nhánh ghi đè theo đơn** (bỏ giá trị client); **tổng tiền = tổng dòng nhận** do server tính (bỏ `totalAmount` client).
- Response thêm `garageProcurementOrderNo` và `orderTotalAmount` (join một truy vấn cho cả trang: `GarageGoodsReceiptQueryService.findOrderSummaries`).
- Danh sách lọc được theo `garageProcurementOrderId` (`column_filters`), dùng cho lịch sử nhập kho của đơn.
- Phiếu cũ không có đơn vẫn đọc/sửa được như trước.

## 13. Cập nhật 2026-11-12: nhập kho một bước và hoàn nhập có kiểm tra

- Endpoint mới: `POST /api/v2/garage-goods-receipts/save-and-post` (tạo rồi ghi sổ) và `PATCH /api/v2/garage-goods-receipts/:id/save-and-post` (sửa nháp rồi ghi sổ). Điều phối qua `GarageProcurementProcessService.saveAndPost`, một transaction.
- `GarageGoodsReceiptCommandService.create/update` nhận `outerManager?` (qua `runInOptionalTransaction`).
- Response phiếu POSTED có thêm `reversible` và `reverseBlockedReason`. Hoàn nhập bị chặn (409) khi hàng đã xuất/điều chỉnh sau phiếu.
- `POST /:id/post`, `POST /:id/cancel` và hai route `save-and-post`: từ 2026-12-18 bắt buộc `Idempotency-Key`, nhận `dryRun`, `note`, trả `FlowResult` (phiếu ở `data`, dòng đơn mua ở `balances`, không còn `message` khi thành công). Chi tiết: skill `procurement-process-garage` mục 5. Tạo, sửa, xóa nháp giữ `{ message, data }`.

## Hợp đồng phân trang chuẩn v2 (pagination)

- List trả `{ items, pagination, summaries? }`; `pagination` = `{ page, pageSize, total, totalPages, next, previous }` (`next`/`previous` là số trang hoặc `null`). Không còn key phẳng `total`/`page`/`totalPages` ở cấp gốc.
- Column-options trả `{ items: { label, value }[], pagination }`. Dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage` (`src/common/utils/table-query`).
- Builder: `buildPagination` / `toPagedList` / `toPaginatedResult` (`src/common/utils/paginated-result.ts`). DTO Swagger: `PaginationMetaDto`, `ColumnOptionsResponseDto`.
- Web phải đọc `res.pagination.*`. Xem web `src/v2/shared/utils/v2FetchOptionsAdapter.ts`.

## Dòng có hay không hóa đơn (2026-12-20, module Plane `garage-stock-accounting`, KINDU-5558..5561)

- `goods_receipt_lines_garage.has_invoice boolean not null default true`, DTO và response `hasInvoice`. `false` là mua không hóa đơn; hóa đơn chưa về vẫn là `true`.
- Ghi sổ: dòng `false` vào ngăn tồn 0 và sinh bút toán chờ duyệt ngay; dòng `true` vào ngăn 1 và chờ hóa đơn mua.
- Phiếu trống chi nhánh được điền chi nhánh garage mặc định (`resolveGarageBranch`); mục 10 ở trên mô tả quy ước cũ.

## Kho nhận hàng (2026-12-25, KINDU-6243)

Phiếu nhập có `warehouseId` (null: kho mặc định của chi nhánh). Kho phải đang dùng và thuộc chi nhánh của phiếu. Chi tiết ở skill `inventory-movements-core`, mục "Nhiều kho và điều chuyển Garage".

## Ba trạng thái hóa đơn và tự khớp (2026-12-25, KINDU-6266)

Module `src/v2/modules/goods-receipt-invoices-garage`, route `api/v2/goods-receipt-invoices-garage`. Đọc theo quyền `GARAGE_GOODS_RECEIPTS` READ, ghi theo `GARAGE_INVOICE_STOCK` UPDATE.

- **Trạng thái dòng tính ra, không lưu cột:** `PENDING` (chờ hóa đơn), `INVOICED`, `NO_INVOICE`. Nguồn: `has_invoice`, số đã khớp (`goods_receipt_invoice_matches_garage`, cặp có `removed_at` null), số được hóa đơn thay thế bù, số đã chốt (`goods_receipt_no_invoice_garage`, `reverted_at` null). Hàm `lineInvoiceStatus`, đọc theo lô bằng `readReceiptInvoiceStates`. Response phiếu nhập có `invoiceStatus`, `matchedQty`, `noInvoiceQty`, `matchedInvoices`.
- **Client không còn gửi `hasInvoice`.** Trống là chờ hóa đơn. `false` của phiếu cũ hiểu là không có hóa đơn và giữ nguyên.
- **Tự khớp** (`receipt-invoice-match.planner.ts`): cùng mã số thuế, cùng mã hàng, số lượng bằng nhau, giá lệch không quá 1%, đúng một cặp phù hợp theo cả hai chiều. Đơn mua đã gắn hóa đơn thì chỉ xét phiếu của đơn đó. Chạy khi hóa đơn được đồng bộ, ghép mã, quét lại, và khi phiếu nhập ghi sổ. Lỗi khớp chỉ ghi log.
- **Khớp tay** `POST matches` thay số lượng của cặp, không cộng dồn. Cặp đã gỡ giữ lại với `removed_at` để không tự khớp lại.
- **Chốt không có hóa đơn** chuyển hàng còn trong kho từ ngăn 1 sang ngăn 0, giữ kho và giá vốn (`moveInvoiceBucket`), ghi `issued_qty` cho phần đã xuất. Chứng từ sổ kho `GARAGE_RECEIPT_NO_INVOICE`, documentId là id dòng chốt.
- **Hóa đơn thay thế bù được cả phần đã chốt** (`noInvoiceQty` trong `receipt-offset.sql.ts`), không chỉ dòng `has_invoice = false`. Đang bù thì không bỏ chốt được.
- **Hủy phiếu nhập:** cặp đã khớp tự gỡ; dòng đang chốt hoặc đang được bù thì phải gỡ trước.
- Xóa hóa đơn bằng tay chỉ cập nhật cặp khớp và phần bù ở lượt đồng bộ hoặc lượt quét kế tiếp.
- Khóa: mọi lệnh ghi khóa dòng phiếu nhập bằng `lockReceiptLines`, chung khóa với việc bù.
- Smoke `garage-receipt-invoice` (32 kiểm tra). Migration `20261225180000`.

## Chọn một hóa đơn cho cả phiếu (2026-12-25, KINDU-6285)

Kế toán làm theo cả phiếu, dữ liệu vẫn lưu theo món trong `goods_receipt_invoice_matches_garage`. Không ràng buộc 1 phiếu 1 hóa đơn: phiếu nhận được nhiều hóa đơn, hóa đơn chia được cho nhiều phiếu.

- **Route** `goods-receipt-invoices-garage/receipts/:receiptId/invoices`: `GET ?search=` danh sách hóa đơn, `GET /:invoiceId` bảng xếp sẵn, `POST /:invoiceId` khớp, `DELETE /:invoiceId` gỡ cả hóa đơn khỏi phiếu. Hai lệnh ghi bắt buộc `Idempotency-Key`.
- **Danh sách** lọc theo mã số thuế nhà cung cấp, gồm cả hóa đơn chưa gắn mã hàng; thiếu mã số thuế ở một bên thì phải tìm theo số mới hiện. Xét tối đa 200 hóa đơn gần ngày nhập nhất. Hóa đơn gắn ở đơn mua đứng đầu, rồi tới số món hợp, rồi tới tiền gần nhất.
- **Xếp sẵn** (`receipt-invoice-proposal.ts`): mã đã gắn, tên đã học, trùng tên, cuối cùng là trùng số lượng và đơn giá. Hai cách sau chỉ xếp khi duy nhất hai chiều; không chắc thì để trống.
- **Khớp** (`ReceiptInvoiceDocumentService.match`): `qty` là số khớp thêm, khác với `POST matches` (số tổng của cặp). Dòng chưa có mã được gắn mã của món và nhớ tên (`InvoiceItemLinkCommandService.assignCode`); dòng đã gắn mã khác thì 400. Một món lỗi thì hủy cả lần khớp. Khóa hóa đơn trước, dòng phiếu nhập sau.
- **Gỡ** giữ lại mã đã gắn và tên đã nhớ, cặp không tự khớp lại.
- **Tự khớp cả phiếu** (`planDocumentMatches`), chạy sau lượt từng cặp: phiếu từ hai món chờ trở lên, mọi món hợp với đúng một hóa đơn, hóa đơn đó không hợp trọn phiếu nào khác. Có cặp từng bị gỡ thì bỏ cả phiếu. Khi có phạm vi, `scopeCodes` mở rộng mã và nạp đủ dòng của từng chứng từ để không kết luận duy nhất sai.

## Nhà cung cấp của phiếu và số so với đơn mua (2026-12-25, KINDU-6337)

- Đơn mua được phép chỉ gõ tên nhà cung cấp. Phiếu nhập của đơn đó lưu nháp được, nhưng **nhập kho bị chặn (400) cho tới khi có nhà cung cấp trong danh mục**, vì 331 không gắn được với ai.
- `helpers/garage-receipt-supplier.helper.ts`: `draftReceiptSupplier` (lưu nháp, nhận `supplierId` người dùng chọn khi đơn chưa có) còn `settleReceiptSupplier` (trước khi ghi sổ) nằm ở `procurement-process-garage/helpers/`, vì process không được import ngược module phiếu nhập (`v2-layer-boundary.spec.ts`). Lựa chọn trên phiếu ghi ngược về đơn mua khi nhập kho. Phiếu và đơn cùng có nhà cung cấp mà khác nhau thì vẫn 400.
- Có mã mà thiếu tên thì lấy tên từ danh mục (`fillSupplierNames`, module đơn mua Garage).
- Response chi tiết thêm `orderSupplierPicked` (đơn đã chọn từ danh mục), `orderGoodsAmount` (tiền các dòng hàng của đơn, không tính dịch vụ), `orderReceivedAmount` (đã nhận ở phiếu khác). Tổng đơn (`orderTotalAmount`) gồm cả dịch vụ nên không dùng để so với phiếu nhập.
- Sửa phiếu nháp thay toàn bộ dòng. DTO dòng không nhận `id`, gửi kèm thì 400.
