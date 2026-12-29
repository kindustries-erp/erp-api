import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { readSupplierNames } from '@/v2/modules/procurement-orders-garage/helpers/garage-supplier.helper';

export const SUPPLIER_REQUIRED_MESSAGE =
  'Phiếu chưa có nhà cung cấp trong danh mục. Hãy chọn nhà cung cấp trước khi nhập kho để công nợ ghi đúng người.';

/**
 * Chốt nhà cung cấp trước khi nhập kho: phải còn trong danh mục, không thì khoản phải trả 331 không gắn với ai.
 * Đơn mua chỉ gõ tên thì nhận luôn nhà cung cấp đã chọn trên phiếu.
 */
export async function settleReceiptSupplier(
  manager: EntityManager,
  receipt: GarageGoodsReceipt,
): Promise<void> {
  const orderId = receipt.garageProcurementOrderId;
  const order = orderId
    ? await manager.findOne(GarageProcurementOrder, {
        select: { id: true, supplierId: true, supplierName: true },
        where: { id: orderId, isDeleted: false },
      })
    : null;
  const id = order?.supplierId ?? receipt.supplierId;
  const name = id && (await readSupplierNames(manager, [id])).get(id);
  if (!id || !name) throw new BadRequestException(SUPPLIER_REQUIRED_MESSAGE);
  if (receipt.supplierId !== id || !receipt.supplierName?.trim()) {
    receipt.supplierId = id;
    receipt.supplierName = order?.supplierName?.trim() || name;
  }
  if (order && !order.supplierId) {
    receipt.supplierName = name;
    await manager.update(GarageProcurementOrder, order.id, {
      supplierId: id,
      supplierName: name,
    });
  }
}
