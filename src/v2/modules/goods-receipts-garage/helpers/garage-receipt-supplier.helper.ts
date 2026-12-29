import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { readSupplierNames } from '@/v2/modules/procurement-orders-garage/helpers/garage-supplier.helper';
import type { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';

type SupplierFields = Pick<GarageGoodsReceipt, 'supplierId' | 'supplierName'>;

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
