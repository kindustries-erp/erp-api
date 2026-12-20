---
name: inventory-movements-garage-invoice-ledger
description: Kho hóa đơn garage (kho ảo) - sổ tồn riêng tăng theo hóa đơn mua, giảm theo hóa đơn bán, ghép dòng hóa đơn với mã hàng garage (tay hoặc theo tên đã học), danh mục xuất hóa đơn kèm tồn thật. Đọc trước khi sửa kho hóa đơn, ghép dòng hóa đơn hoặc hook sau đồng bộ hóa đơn của garage.
---

# Module tri thức: inventory-movements-garage-invoice-ledger

Chặng B của `garage-stock-flow` (2026-12-20, Story KINDU-5460). Thư mục `src/v2/modules/inventory-movements-garage-invoice-ledger/`, route `api/v2/inventory-movements-garage-invoice-ledger`.

## 1. Vai trò

- Sổ kho hóa đơn là sổ thứ hai của garage, tách hẳn sổ kho thật (`GARAGE`): scope `GARAGE_INVOICE`, giá bình quân, không tách chi nhánh (`branchId` null, khác kho thật), `invoice_flag` luôn là 1. "Quét lại" đảo hóa đơn bán trước hóa đơn mua.
- Chỉ theo dõi số lượng và giá mua theo hóa đơn; **không sinh bút toán**. Giá vốn vẫn hạch toán từ kho thật (skill `posting-flow-finance`).
- Dùng lõi `inventory-movements-core` (`StockMovementEngineService`, `StockLedgerQueryService`); không sửa lõi.

## 2. Bảng (migration `20261220150000-garage-invoice-stock.ts`)

- `garage_invoice_stock_balances`, `garage_invoice_stock_transactions`, `garage_invoice_stock_cost_layers`: cùng cấu trúc ba bảng sổ `GARAGE`.
- `invoice_item_links_garage`: một bản ghi mỗi dòng hóa đơn đã xử lý (`invoice_item_id` unique). Cột: `invoice_id`, `direction`, `item_code`, `qty`, `unit_cost`, `status`, `matched_by` (`AUTO`/`MANUAL`), `posting_id`, `note`, `updated_by`.
- `item_invoice_aliases_garage`: tên đã học (`alias_normalized` + `unit` → `item_code`), unique partial theo `(alias_normalized, coalesce(unit,''))`.
- Quyền: resource `garage_invoice_stock`. Migration cấp `read` cho vai trò đang có `garage_stock_ledger:read`, `update` cho vai trò có `garage_stock_issues:update` (bảng `rbac_permissions`).

## 3. Quy tắc

- **Công tắc** `GARAGE_INVOICE_STOCK_FROM` (ngày ISO, env từng môi trường). Chưa đặt: hook không chạy, không ghi sổ; ghép dòng vẫn được nhưng dừng ở `MATCHED`. Chỉ hóa đơn có `invoice_date >=` ngày này mới ghi sổ. Bỏ biến hoặc dời ngày bật là dừng ghi sổ mới, sổ cũ giữ nguyên: planner không đảo liên kết `POSTED` vì công tắc, và khi công tắc tắt thì không ghi cũng không đảo gì.
- **Trạng thái dòng**: `PENDING` (chưa ghép; dòng chưa có bản ghi liên kết cũng coi là `PENDING`, không tạo sẵn liên kết cho mọi dòng hóa đơn) → `MATCHED` (đã có mã, chưa ghi sổ) → `POSTED`; `SHORT` (hóa đơn bán vượt tồn kho hóa đơn, kèm `note`, thử lại ở lần khớp sau); `IGNORED`.
- **Mã trên dòng hóa đơn là mã phân loại** do phân hệ hóa đơn gán (`PT-CHUNG`, `DV-SUACHUA`, `VT-SON`…), không phải mã hàng. Tự ghép theo mã chỉ trúng khi mã đó trùng mã `items_garage` (hiếm). Trên dữ liệu thật, tự ghép dựa vào **tên đã học**: `normalizeVietnamese(description)` + đơn vị. Không ghép theo tên danh mục, không tự tạo mã hàng.
- **Ghép tay** (`PATCH links/:invoiceItemId`, id là id dòng hóa đơn): mã phải có trong `items_garage` (không thì 400), lưu tên đã học, ghi sổ ngay nếu đủ điều kiện. `{ ignored: true }` bỏ qua dòng; `{ ignored: false }` đưa về chờ ghép bằng cách xóa bản ghi liên kết, nên lần quét sau dòng lại được tự ghép. Gửi cả `itemCode` và `ignored` thì 400. Đổi mã hoặc bỏ qua dòng đã ghi sổ thì đảo sổ trước; không đảo được thì 400 và giữ nguyên.
- **Ghi sổ theo từng dòng hóa đơn**: `documentType = 'GARAGE_INVOICE_LINE'`, `documentId = posting_id` (uuid mới mỗi lần ghi, vì `engine.reverse` chỉ đảo một lần mỗi chứng từ). Hóa đơn mua ghi `IN` với đơn giá trước thuế (`unit_price`, thiếu thì `pre_vat_amount / quantity`); hóa đơn bán ghi `OUT`.
- **Đảo sổ** khi hóa đơn bị xóa, bị thay thế (tax status 4) hoặc hủy (6). Hóa đơn điều chỉnh (tax status 3) không ghi sổ. Đảo hóa đơn mua mà hàng đã bán hết: giữ `POSTED` kèm ghi chú, không làm âm sổ.
- **Đối chiếu dòng hóa đơn** (`reconcileLines`, chỉ chạy khi công tắc bật): hóa đơn sửa tay qua `PATCH api/v2/invoices/:id` bị xóa và tạo lại dòng với id mới. Mỗi lần khớp sổ, liên kết được so với dòng hiện có: dòng tạo lại cùng mã, cùng số lượng (hóa đơn mua thì cùng đơn giá) thì liên kết đã ghi sổ chuyển sang dòng mới, sổ không đổi (`rebindOrphans`); dòng đã mất thì đảo rồi xóa liên kết; số lượng đổi thì đảo rồi ghi lại theo số mới. Không đảo được thì giữ `POSTED` kèm ghi chú.
- **Hóa đơn lệch sổ** (`findStaleInvoiceIds`, tối đa 500 mỗi lượt): hóa đơn còn liên kết `POSTED` mà đã xóa, bị thay thế, bị hủy hoặc mất dòng. Hook và `links/rescan` đều gộp thêm danh sách này, vì hóa đơn xóa tay hay hóa đơn gốc bị thay thế không nằm trong danh sách "vừa đồng bộ".
- **Mã hàng ngừng dùng** sau khi đã ghép: dòng giữ trạng thái kèm `note`, các dòng khác của hóa đơn vẫn ghi sổ.
- **Số lẻ**: sổ kho và liên kết lưu số lượng 3 số lẻ (`numeric(18,3)`), dòng hóa đơn 4 số lẻ; so sánh số lượng theo sai số 0,0005.
- **Quét lại** (`rescan`): tự ghép theo lô 500 hóa đơn (insert `orIgnore`, an toàn khi có người ghép tay cùng lúc), rồi chỉ khớp sổ hóa đơn có liên kết `MATCHED`/`SHORT`/`POSTED` trong khoảng ngày và hóa đơn lệch sổ.
- **Khóa**: `pg_advisory_xact_lock(hashtext('garage-invoice-stock:<invoiceId>'))` mỗi hóa đơn; mỗi dòng ghi hoặc đảo trong savepoint riêng, lỗi một dòng không kéo cả hóa đơn.
- Hook `garage-invoice-stock` đăng ký vào `InvoiceSyncHookRegistry` (`services/garage-invoice-stock-hook.registrar.ts`), chạy sau commit của đồng bộ hóa đơn; lỗi của hook không làm hỏng đồng bộ.

## 4. API

| Endpoint | Quyền | Ghi chú |
| :--- | :--- | :--- |
| `GET balances`, `stats`, `column-options`, `transactions` | `garage_invoice_stock:read` | Cùng hợp đồng sổ `GARAGE`; `balances` thêm `realQtyOnHand` (tồn thật cùng mã, tính sau truy vấn nên không lọc, không sort). `transactions` gắn `documentNo` = số hóa đơn theo `posting_id` hiện tại; bút toán của lần ghi đã bị thay thì không có số |
| `GET links` | `read` | `page`, `pageSize` ≤ 200, `status` (một hoặc nhiều, cách nhau dấu phẩy), `direction`, `scope` (`garage` mặc định: chỉ hóa đơn đã có dòng ghép mã; `all`: mọi hóa đơn), `search`, `dateFrom`, `dateTo`. Chỉ lấy dòng `quantity > 0`. Trả `{ items, pagination, extraData.statusCounts }` |
| `POST links/rescan` | `update` | `{ dateFrom, dateTo }` tối đa 366 ngày: tự ghép lại và khớp sổ. Quét cả hóa đơn đã xóa còn dòng `POSTED` để đảo |
| `PATCH links/:invoiceItemId` | `update` | Ghép tay, bỏ qua, đưa về chờ ghép |

## 5. Thứ tự đọc khi sửa

1. `helpers/invoice-stock.planner.ts` (hàm thuần: đủ điều kiện ghi sổ, danh sách bước đảo trước ghi sau).
2. `services/invoice-item-match.service.ts` (tự ghép, tên đã học).
3. `services/garage-invoice-stock.service.ts` (`syncInvoices`, `rescan`, `setLink`).
4. `services/invoice-item-link-query.service.ts` (SQL danh sách, tham số hóa toàn bộ).
5. Facade `inventory-movements-garage-invoice-ledger.service.ts` và hai controller.

## 6. Test

- Jest: `bunx jest src/v2/modules/inventory-movements-garage-invoice-ledger` (68 test) và `src/migrations/20261220150000-garage-invoice-stock.spec.ts`.
- Smoke: `GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-invoice-stock` (xem skill `erp-e2e-api-smoke`).
- Web: skill `inventory-movements-garage` của erp-web, E2E `e2e:garage-invoice-stock`.

## 7. Việc còn mở

- Hóa đơn tạo tay qua `POST api/v2/invoices` không đi qua hook đồng bộ; dòng của nó vào sổ khi ghép tay hoặc `links/rescan`.
- Chưa lọc dòng dịch vụ khỏi danh sách chờ theo mã phân loại (`DV-*`, `CK-*`); hiện dựa vào `scope=garage` và nút bỏ qua.
- Chưa có cron quét lại định kỳ.
