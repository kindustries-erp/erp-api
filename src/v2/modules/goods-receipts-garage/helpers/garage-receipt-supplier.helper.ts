import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { readSupplierNames } from '@/v2/modules/procurement-orders-garage/helpers/garage-supplier.helper';
import type { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';

type SupplierFields = Pick<GarageGoodsReceipt, 'supplierId' | 'supplierName'>;

export const SUPPLIER_REQUIRED_MESSAGE =
  'Phiếu chưa có nhà cung cấp trong danh mục. Hãy chọn nhà cung cấp trước khi nhập kho để công nợ ghi đúng người.';

/**
 * Nhà cung cấp của phiếu nháp theo đơn mua. Đơn đã chọn từ danh mục thì phiếu theo đơn; đơn chỉ gõ tên thì
 * nhận `pickedId` người dùng chọn trên phiếu (chưa chọn thì giữ tên gõ tay).
 */
export async function draftReceiptSupplier(
  manager: EntityManager,
  order: Pick<GarageProcurementOrder, 'supplierId' | 'supplierName'>,
  pickedId: string | null | undefined,
): Promise<SupplierFields> {
  const id = order.supplierId ?? pickedId ?? null;
  const typed = order.supplierName?.trim() || undefined;
  if (!id) return { supplierId: null, supplierName: typed };
  const name = (await readSupplierNames(manager, [id])).get(id);
  if (!name && !order.supplierId) {
    throw new BadRequestException(
      'Nhà cung cấp đã chọn không còn trong danh mục.',
    );
  }
  return {
    supplierId: id,
    supplierName: (order.supplierId && typed) || name,
  };
}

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
