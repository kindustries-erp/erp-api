import type { EntityManager } from 'typeorm';

/** Phần của hóa đơn mà kho hóa đơn và việc bù phiếu nhập cần. */
export interface InvoiceRow {
  id: string;
  direction: string;
  invoiceDate: string;
  taxInvoiceStatus: number | null;
  isDeleted: boolean;
}

/** Khóa theo hóa đơn trong transaction: hai lượt khớp cùng hóa đơn không ghi sổ hai lần. */
export async function lockInvoice(
  m: EntityManager,
  invoiceId: string,
): Promise<void> {
  await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `garage-invoice-stock:${invoiceId}`,
  ]);
}

export async function loadInvoice(
  m: EntityManager,
  invoiceId: string,
): Promise<InvoiceRow | null> {
  const rows = (await m.query(
    `SELECT "id", "direction", "invoice_date"::text AS "invoiceDate",
            "tax_invoice_status" AS "taxInvoiceStatus", "is_deleted" AS "isDeleted"
       FROM "finance_invoices" WHERE "id" = $1`,
    [invoiceId],
  )) as InvoiceRow[];
  return rows[0] ?? null;
}
