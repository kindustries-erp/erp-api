import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

interface InvoiceRow {
  id: string;
  direction: string;
  invoice_no: string | null;
}

/** Hóa đơn gắn vào đơn mua phải là hóa đơn mua vào còn hiệu lực. Trả số hóa đơn để điền vào đơn. */
export async function assertPurchaseInvoice(
  manager: EntityManager,
  invoiceId: string,
): Promise<string | null> {
  const [invoice] = (await manager.query(
    `SELECT id, direction, invoice_no FROM finance_invoices WHERE id = $1 AND is_deleted = false`,
    [invoiceId],
  )) as InvoiceRow[];
  if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn');
  if (invoice.direction !== 'IN') {
    throw new BadRequestException(
      'Chỉ gắn được hóa đơn mua vào cho đơn mua hàng',
    );
  }
  return invoice.invoice_no;
}

export interface GarageOrderInvoiceLinkChange {
  previousId: string | null;
  currentId: string | null;
}

/**
 * Gắn hoặc gỡ hóa đơn mua của đơn mua Garage ở mọi trạng thái (hóa đơn thường về sau khi đơn đã phát hành).
 * Gắn thì điền luôn số hóa đơn NCC theo hóa đơn; gỡ thì giữ nguyên số đã gõ.
 */
export async function setGarageOrderSupplierInvoice(
  manager: EntityManager,
  orderId: string,
  invoiceId: string | null,
): Promise<GarageOrderInvoiceLinkChange> {
  const [order] = (await manager.query(
    `SELECT id, supplier_invoice_id FROM proc_orders_garage
      WHERE id = $1 AND is_deleted = false FOR UPDATE`,
    [orderId],
  )) as { id: string; supplier_invoice_id: string | null }[];
  if (!order) throw new NotFoundException('Không tìm thấy đơn mua');
  const change = {
    previousId: order.supplier_invoice_id,
    currentId: invoiceId,
  };
  if (change.previousId === change.currentId) return change;
  if (!invoiceId) {
    await manager.query(
      `UPDATE proc_orders_garage SET supplier_invoice_id = NULL WHERE id = $1`,
      [orderId],
    );
    return change;
  }
  const invoiceNo = await assertPurchaseInvoice(manager, invoiceId);
  await manager.query(
    `UPDATE proc_orders_garage
        SET supplier_invoice_id = $2,
            supplier_invoice_no = coalesce(left($3, 100), supplier_invoice_no)
      WHERE id = $1`,
    [orderId, invoiceId, invoiceNo],
  );
  return change;
}
