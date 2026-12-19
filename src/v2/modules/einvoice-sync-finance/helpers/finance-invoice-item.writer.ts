import { EntityManager } from 'typeorm';

import { FinanceInvoiceItem } from '@/v2/modules/invoices-finance/entities/finance-invoice-item.entity';

import { capInvoiceItemCode } from './invoice-item-code-limit.helper';
import { PortalDetailItem } from './portal-detail-payload.mapper';

/** Chèn dòng hàng mới cho một hóa đơn (số lưu dạng chuỗi decimal). */
export async function insertFinanceInvoiceItems(
  manager: EntityManager,
  invoiceId: string,
  items: PortalDetailItem[],
): Promise<void> {
  if (items.length === 0) return;
  await manager.save(
    FinanceInvoiceItem,
    items.map((item) =>
      manager.create(FinanceInvoiceItem, {
        invoiceId,
        lineNo: item.lineNo ?? null,
        itemCode: capInvoiceItemCode(item.itemCode),
        description: item.description ?? null,
        unit: item.unit ?? null,
        quantity: item.quantity != null ? String(item.quantity) : null,
        unitPrice: item.unitPrice != null ? String(item.unitPrice) : null,
        preVatAmount: String(item.preVatAmount ?? 0),
        vatRate: item.vatRate != null ? String(item.vatRate) : null,
        vatAmount: String(item.vatAmount ?? 0),
        discountAmount: String(item.discountAmount ?? 0),
        totalAmount: String(item.totalAmount ?? 0),
        extraData: item.extraData ?? {},
      }),
    ),
  );
}
