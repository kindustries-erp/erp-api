import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export interface OrderInvoiceLinkChange {
  previousId: string | null;
  currentId: string | null;
}

/** Hóa đơn gắn vào đơn mua phải là hóa đơn mua vào còn hiệu lực và cùng chi nhánh (hóa đơn chưa có chi nhánh thì nhận). */
async function readPurchaseInvoice(
  manager: EntityManager,
  invoiceId: string,
  branchId: string | null,
): Promise<string | null> {
  const [invoice] = (await manager.query(
    `SELECT direction, invoice_no, branch_id, branch_ids FROM finance_invoices
      WHERE id = $1 AND is_deleted = false`,
    [invoiceId],
  )) as {
    direction: string;
    invoice_no: string | null;
    branch_id: string | null;
    branch_ids: string[] | null;
  }[];
  if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn');
  if (invoice.direction !== 'IN') {
    throw new BadRequestException(
      'Chỉ gắn được hóa đơn mua vào cho đơn mua hàng',
    );
  }
  const branches = [invoice.branch_id, ...(invoice.branch_ids ?? [])].filter(
    (id): id is string => !!id,
  );
  if (branchId && branches.length && !branches.includes(branchId)) {
    throw new BadRequestException('Hóa đơn thuộc chi nhánh khác với đơn mua');
  }
  return invoice.invoice_no;
}

/**
 * Gắn hoặc gỡ hóa đơn mua ở mọi trạng thái đơn (hóa đơn thường về sau khi nhận hàng).
 * Chặn khi đã nhận hàng với tình trạng không có hóa đơn, và khi hóa đơn đã gắn đơn mua khác.
 */
export async function setOrderSupplierInvoice(
  manager: EntityManager,
  orderId: string,
  invoiceId: string | null,
): Promise<OrderInvoiceLinkChange> {
  const [order] = (await manager.query(
    `SELECT supplier_invoice_id, branch_id FROM proc_orders_erp
      WHERE id = $1 AND is_deleted = false FOR UPDATE`,
    [orderId],
  )) as { supplier_invoice_id: string | null; branch_id: string | null }[];
  if (!order) throw new NotFoundException('Không tìm thấy đơn mua');
  const change = {
    previousId: order.supplier_invoice_id,
    currentId: invoiceId,
  };
  if (change.previousId === change.currentId) return change;
  if (!invoiceId) {
    await manager.query(
      `UPDATE proc_orders_erp SET supplier_invoice_id = NULL, supplier_invoice_no = NULL, updated_at = now()
        WHERE id = $1`,
      [orderId],
    );
    return change;
  }
  const invoiceNo = await readPurchaseInvoice(
    manager,
    invoiceId,
    order.branch_id,
  );
  const [blocked] = (await manager.query(
    `SELECT EXISTS (SELECT 1 FROM proc_order_acceptances_erp
                     WHERE order_id = $1 AND is_voided = false AND invoice_status = 'NONE') AS no_invoice,
            EXISTS (SELECT 1 FROM proc_orders_erp
                     WHERE supplier_invoice_id = $2 AND id <> $1 AND is_deleted = false) AS taken`,
    [orderId, invoiceId],
  )) as { no_invoice: boolean; taken: boolean }[];
  if (blocked?.no_invoice) {
    throw new ConflictException(
      'Đơn đã nhận hàng với tình trạng không có hóa đơn. Hủy xác nhận rồi nhận lại trước khi gắn hóa đơn',
    );
  }
  if (blocked?.taken) {
    throw new ConflictException('Hóa đơn đã gắn với đơn mua khác');
  }
  await manager.query(
    `UPDATE proc_orders_erp
        SET supplier_invoice_id = $2, supplier_invoice_no = left($3, 100), updated_at = now()
      WHERE id = $1`,
    [orderId, invoiceId, invoiceNo],
  );
  return change;
}
