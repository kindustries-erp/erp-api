---
name: procurement-process-garage
description: Orchestrator chuỗi mua garage (PR → PO → nhận hàng GR → sổ tồn garage_stock_*, kèm thông báo sau commit). Core procurement-flow-core + module procurement-process-garage. Đọc trước khi sửa GR post/cancel, ghi tồn garage hoặc thêm bước vào chuỗi mua.
---

# procurement-process-garage

## 1. Cấu trúc (/erp-api-structure Phần B)
- Lõi `src/v2/core/flows/procurement/` (style `orchestrator`, không entity/controller): `contracts/` (cổng `ProcurementOrderFulfilmentPort`, `ProcurementReceiptStockPort`, `ProcurementFlowEventPort`), `services/abstract-procurement-flow.service.ts` (`applyReceipt`, `revertReceipt`; kế thừa `AbstractFlow` của `core/flows/base`, nơi lo transaction, chống ghi trùng, chạy thử và phát sự kiện sau commit).
- Module `src/v2/modules/procurement-process-garage/`: `GarageProcurementProcessService` (facade, Clean DI một chữ ký), `GarageProcurementProcessStockAdapter` (engine + `INVENTORY_MOVEMENTS_GARAGE_LEDGER`), `GarageProcurementProcessEventsService` (thông báo), `helpers/garage-receipt-process.helper.ts`. Không controller, không route.
- `GarageGoodsReceiptsCoreModule` import `GarageProcurementProcessModule`; module flow KHÔNG import module GR (chỉ dùng entity theo đường dẫn file) để tránh vòng.

## 2. Luồng
- Post: khóa GR → `validateVoucherTransition` → kiểm khớp PO → `applyGoodsReceipt` (PO) → ghi sổ tồn → POSTED. Lỗi bước nào thì rollback cả chuỗi, không phát sự kiện.
- Cancel (đã POSTED): `revertGoodsReceipt` → `reverse` sổ tồn → CANCELLED.
- Sự kiện `GOODS_RECEIPT_POSTED/CANCELLED` phát sau commit, lỗi chỉ log. Người nhận: người tạo PO (không báo chính người thao tác).

## 3. Lưu ý
- Engine chặn tồn âm và `qty <= 0`.
- Thanh toán/hóa đơn sẽ là orchestration riêng sau này (chưa làm).
- Thêm bước mới: thêm cổng ở lõi + adapter ở module, không gọi chéo service trong facade.

## 4. Cập nhật 2026-11-12: lưu-và-nhập-kho và hoàn nhập có kiểm tra

- `GarageProcurementProcessService.saveAndPost(save, payload, command)`: lưu phiếu rồi ghi sổ trong MỘT transaction. Thân ghi sổ tách thành `postReceiptIn(context, id)` để dùng chung cho post riêng và save-and-post.
- `cancelReceipt` gọi `assertGoodsUnused` trước khi đảo: nếu sổ `garage_stock_transactions` có ISSUE/ADJUSTMENT còn hiệu lực, cùng mã hàng, ngăn hóa đơn và chi nhánh, sau thời điểm ghi sổ phiếu thì chặn (chứng từ đã hủy, tổng nhập xuất bằng 0, không tính; KINDU-5603) (400, `RECEIPT_RULE`) "Hàng đã xuất/điều chỉnh sau khi nhập kho, không thể hoàn nhập".
- Helper: `findReverseBlockedReason` (trả lý do hoặc null) và `assertGoodsUnused` trong `helpers/garage-receipt-process.helper.ts`.

## 5. Hợp đồng FlowResult (2026-12-18, KINDU-5248)

- `postReceipt`, `saveAndPost`, `cancelReceipt` nhận `ReceiptCommand { meta, present }`, trả `FlowResult`. Operation: `garage-receipt.post|save-and-post|cancel`. `present(manager, receipt)` do `goods-receipts-garage` truyền vào để dựng response trong transaction, vì kết quả được lưu theo khóa idempotency.
- `balances` là số đặt / đã nhận của mọi dòng hàng hóa trên đơn mua (`helpers/garage-order-balances.reader.ts`, `ref.type` = `PROCUREMENT_ORDER_LINE_GARAGE`, 3 số lẻ), đọc trước khi ghi và sau khi khóa đầu đơn; `adding` âm khi hoàn nhập. Phiếu không gắn đơn thì rỗng.
- Lỗi nghiệp vụ của phiếu, đơn mua, sổ tồn (400 và 409 của lõi) đều thành 400 mã `RECEIPT_RULE`; chạy thử thì nằm trong `issues`, `data` null. 404 ném thẳng; 409 chỉ còn khi khóa đã dùng cho lệnh khác.
- `created_by` trong sổ tồn và `actorId` của sự kiện là người bấm lệnh (trước đây lấy người lập phiếu), nên người tạo đơn tự nhập kho không nhận thông báo của chính mình. Ghi chú của lệnh lưu ở `extra_data.statusNote` của phiếu.

## Hủy phiếu nhập đang được hóa đơn bù (2026-12-24, KINDU-6215)

`assertGoodsUnused` kiểm trước `findOffsettingInvoices`: phiếu còn dòng đang được hóa đơn thay thế bù thì 400 với thông báo nêu số hóa đơn, yêu cầu gỡ phần bù ở tab Ghép dòng hóa đơn.
