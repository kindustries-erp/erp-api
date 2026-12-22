import type { EntityManager } from 'typeorm';

import { type Balance, QUANTITY_DIGITS, toBalance } from '@/v2/core/flows/base';
import type { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity';
import type { GarageGoodsReceiptLine } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt-line.entity';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { GarageProcurementOrderLine } from '@/v2/modules/procurement-orders-garage/entities/procurement-order-line.entity';

/** `type` của dòng đơn mua garage trong `DocumentRef`. */
export const ORDER_LINE_REF_TYPE = 'PROCUREMENT_ORDER_LINE_GARAGE';

/**
 * Số đặt / đã nhận của mọi dòng hàng hóa trên đơn mua, đọc TRƯỚC khi phiếu đổi đơn.
 * `sign` 1 khi ghi sổ, -1 khi hoàn nhập; `adding` là phần của phiếu này (0 với dòng phiếu không có).
 * Khóa đầu đơn trước (cùng thứ tự với cổng nhận hàng) nên số đọc được không bị phiếu khác đổi giữa chừng,
 * và vẫn đúng khi bước sau bị chặn.
 */
export async function lockOrderBalances(
  manager: EntityManager,
  receipt: GarageGoodsReceipt,
  lines: GarageGoodsReceiptLine[],
  sign: 1 | -1,
): Promise<Balance[]> {
  const orderId = receipt.garageProcurementOrderId;
  if (!orderId) return [];
  const order = await manager.findOne(GarageProcurementOrder, {
    where: { id: orderId, isDeleted: false },
    lock: { mode: 'pessimistic_write' },
  });
  if (!order) return [];
  const orderLines = await manager.find(GarageProcurementOrderLine, {
    where: { orderId, lineType: 'GOODS' },
    order: { lineNo: 'ASC' },
  });
  const received = new Map<string, number>();
  for (const line of lines) {
    const key = line.procurementOrderLineId;
    if (!key) continue;
    received.set(key, (received.get(key) ?? 0) + Number(line.qtyReceived || 0));
  }
  return orderLines.map((line) => {
    const name = line.itemCode || line.itemName || `dòng ${line.lineNo}`;
    return toBalance(
      {
        type: ORDER_LINE_REF_TYPE,
        id: line.id,
        code: `${order.orderNo} - ${name}`,
      },
      {
        total: line.qtyOrdered,
        used: line.qtyFulfilled,
        adding: sign * (received.get(line.id) ?? 0),
      },
      QUANTITY_DIGITS,
    );
  });
}
