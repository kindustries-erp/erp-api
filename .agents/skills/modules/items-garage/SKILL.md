---
name: items-garage
description: Module v2 danh mục mã hàng garage (bảng items_garage, route api/v2/items-garage, resource garage_items), kế thừa lõi items-core. Đọc trước khi sửa danh mục mã hàng garage hoặc cho module garage khác gọi danh mục.
---

# 🏷️ Module Backend Tri Thức: Danh mục mã hàng garage (`items-garage`)

## 1. Tổng quan
- **Module**: `ItemsGarageModule` (`src/v2/modules/items-garage/`), kế thừa lõi `src/v2/core/data/items` (xem skill `items-core`).
- **Entity** `GarageItem extends BaseItemEntity`, bảng `items_garage`; unique `item_code` trong dòng `is_deleted = false`, index `name_normalized`. Dữ liệu ban đầu nạp từ 5 bảng garage bằng migration `20261112150000-create-items-garage.ts`.
- **Nhóm hàng** (`GARAGE_ITEM_TYPES`, cũng là tiền tố mã): `VF` phụ tùng VinFast, `PT` phụ tùng khác (mặc định), `VT` vật tư tiêu hao, `DV` dịch vụ, `CK` chiết khấu, `CCDC` công cụ dụng cụ, `HC` hành chính.

## 2. API (`api/v2/items-garage`, resource `garage_items`)
`GET` (list `{ items, pagination, summaries }`), `GET column-options`, `GET :id`, `POST`, `PATCH :id`, `DELETE :id` (xóa mềm). Mã nhập vào được chuẩn hóa (`normalizeItemCode`), `name_normalized` do server tính.

## 3. Cổng dùng chung cho module garage khác
- `GARAGE_ITEM_CATALOG` (`items-garage.tokens.ts`) là token của `ItemCatalogPort<GarageItem, GarageItemType>`; module export token này, bản cài đặt là `GarageItemMatchService extends AbstractItemMatchService`.
- Dùng: `@Inject(GARAGE_ITEM_CATALOG) private readonly items: GarageItemCatalog` và import module `ItemsGarageModule`. Dùng `import type` cho `GarageItemCatalog` trong tham số decorator.
- Hiện dùng bởi `ai-hub-garage` (`match` khi xem trước, `ensureItems` trong transaction tạo PR).

## 4. Đã nối (2026-11-12)
- `GarageLineItemResolver` (export của `ItemsGarageModule`) chuẩn hóa mã dòng trong cùng transaction ở: `procurement-requests-garage`, `procurement-orders-garage`, `goods-receipts-garage` (create/update), `procurement-process-garage` (`postReceiptIn` cấp mã cho dòng nháp cũ thiếu mã rồi lưu vào dòng phiếu), `inventory-movements-garage-{receipts,issues,adjustments}` (IN tạo mã, OUT chỉ chuẩn hóa).
- Không có orchestrator điều chuyển kho (chưa có nghiệp vụ). Dòng cũ không backfill, được cấp mã khi lưu/ghi sổ.
- Web: gợi ý mã qua `GET /api/v2/items-garage?search=` (xem skill web `items-garage`).

## 5. Lưu ý
- Không đổi tên bảng/route/resource khi chưa có lệnh (kèm migration đổi tên bảng và quyền đã seed).
- Controller/DTO/query/command sinh từ plop `api-module-v2`; `garage-item-query.service.ts` 186 dòng (vượt nhẹ ngưỡng 180 của file nguồn).

## 6. Nhóm sản phẩm và dữ liệu gốc (`f70cbcfc`, migration `20261203150000`)

- `items_garage.item_group` (varchar 32, có index): mã nhóm nghiệp vụ, vd `DV-SCC`, `VT-PT`, `VTTH-SCC`. Khác `item_type` (loại hàng, tiền tố mã).
- `items_garage.raw_data` (jsonb, `GarageItemRawData`): `mergedCodes`, `purchasePrice`, `salePrice`, `vehicleBrand`, `note`.
- `helpers/garage-item-catalog-import.helper.ts` (`parseGarageCatalogRows`): đọc dòng file Excel nạp danh mục, báo lỗi theo số dòng. Trong repo hiện chỉ có spec gọi helper, chưa có script hay route dùng.

## 7. Đơn giá bán (migration `20261209100000`, KINDU-3750)

- `items_garage.unit_price` (numeric 18,2, nullable): đơn giá bán, dùng điền sẵn đơn giá dòng báo giá phiếu NATIVE. Migration chép `raw_data.salePrice` (số ≥ 0) sang cho mã chưa có giá; giá nhập vẫn ở `raw_data`.
- DTO create/update: `unitPrice?: number | null` (≥ 0, 2 số lẻ, tối đa `GARAGE_ITEM_MAX_UNIT_PRICE`; `null` = xóa giá) và `itemGroup?: string | null` (≤ 32 ký tự, server chuẩn hóa chữ hoa; `null` = xóa).
- Response có `itemGroup` và `unitPrice` (số hoặc `null`). List lọc/sắp xếp được theo `itemGroup`/`unitPrice`; tìm kiếm gồm `itemGroup`.
- Nạp danh mục: `parseGarageCatalogRows` trả `unitPrice` = `GiaBan1` làm tròn 2 số lẻ (trống hoặc âm thì `null`).

## 7a. Giá mua (migration `20261221130000`)

- `items_garage.purchase_price` (numeric 18,2, nullable): giá mua (giá nhập), dùng làm giá vốn dòng báo giá khi chọn mã. Migration chép `raw_data.purchasePrice` (số ≥ 0) sang cho mã chưa có giá mua.
- DTO create/update: `purchasePrice?: number | null` (cùng ràng buộc với `unitPrice`; `null` = xóa giá). Response có `purchasePrice`; list lọc/sắp xếp theo `purchasePrice`/`purchase_price`.
- Nạp danh mục: `parseGarageCatalogRows` trả `purchasePrice` = `GiaNhap` làm tròn 2 số lẻ (trống hoặc âm thì `null`).

## 7b. Mã tự đặt và dịch vụ gia công ngoài (GCN) (migration `20261222150000`)

- `POST` không gửi `itemCode` thì server tự đặt theo loại trong transaction có khóa: `<LOẠI>-<6 số>` nối số lớn nhất, riêng PT nối dãy `HH-` (`GARAGE_SEQUENCE_PREFIXES`). Không có cả mã lẫn loại: 400. Mã gõ tay giữ nguyên, trùng thì 409. Số của mã đã xóa không dùng lại.
- `ensureItems` (mua hàng, nhập kho, AI) cũng sinh `HH-` cho phụ tùng; mã gốc của nhà cung cấp vẫn thành `PT-<mã gốc>`.
- `items_garage.is_outsourced`: dịch vụ gia công ngoài, chỉ lưu `true` với loại DV (đổi loại thì về `false`). Migration đánh dấu sẵn DV thuộc nhóm `GCN-TN`.
- Smoke: `test/smoke/garage-outsourced-services.smoke.mjs`.

## Nhóm hàng và tài khoản kế toán (2026-12-20, KINDU-5375/5376)

- Bảng `item_groups_garage` (`group_code` unique, `group_name`, `inventory_account_id`, `revenue_account_id`, `cogs_account_id`, `is_active`). `items_garage.item_group` lưu `group_code`; mã hàng có 3 cột `*_account_id` để ghi đè.
- CRUD `api/v2/items-garage/groups` (quyền `garage_items`; controller đăng ký trước controller mã hàng). Mã nhóm chuẩn hóa chữ hoa; đổi mã hoặc xóa bị chặn khi còn mã hàng.
- Tài khoản gắn cho nhóm và mã hàng phải là tài khoản gốc đang dùng, không nhận tài khoản con. Response mã hàng có `effectiveAccounts` (ghi đè trước, nhóm đang dùng sau; `sources` = `ITEM` / `GROUP` / `null`), tính ở `helpers/garage-item-account.resolver.ts`.

## Tài khoản mã hàng dùng cho giá vốn kho (2026-12-20, KINDU-5459)

- `StockIssuePostingSourceAdapter` (skill `posting-flow-finance`) dùng `resolveGarageItemAccounts` để chọn tài khoản kho và giá vốn của từng dòng phiếu xuất. Mã hàng không có nhóm hoặc nhóm thiếu tài khoản làm bút toán kho mang cảnh báo `ITEM_ACCOUNT_MISSING`.
- Phiếu dịch vụ dùng mã chưa có trong `items_garage` không tự tạo mã; phiếu xuất kho nằm ở nháp với lý do `ITEM_NOT_IN_CATALOG`.

## Món chỉ có trên hóa đơn (2026-12-24, KINDU-6215)

- `items_garage.is_invoice_only`: món ghi trên hóa đơn mua khi hóa đơn đứng thay cho hàng khác, do kho hóa đơn tự tạo (mã `HD-…`). Không vào kho thật.
- `GET /api/v2/items-garage` mặc định ẩn các món này để ô chọn hàng của đề nghị mua, phiếu kho và phiếu dịch vụ không thấy. `invoiceOnly=include` lấy cả (trang danh mục), `invoiceOnly=only` chỉ lấy các món này. Response có `isInvoiceOnly`.
