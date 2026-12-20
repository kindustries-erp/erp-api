import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { normalizedInvoiceNoSql } from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';

import { MATCHES_OF_INVOICES_SQL } from '../helpers/invoice-adjustment-match.sql';
import {
  buildInvoiceRelations,
  type InvoiceMatchRow,
  type InvoiceRelationRow,
  type InvoiceRelations,
  type InvoiceRelationSource,
} from '../helpers/invoice-relation.helper';
import { normalizeInvoiceNo } from '../helpers/invoice-no.helper';

const NORMALIZED_RELATED_NO = normalizedInvoiceNoSql('f.related_invoice_no');

/**
 * Một query cho cả trang: hóa đơn gốc của các dòng, và hóa đơn nhắc tới các dòng là gốc,
 * và hóa đơn đã ghép với các dòng ($4). Ký hiệu được so ở `buildInvoiceRelations` vì có nơi ghi kèm số mẫu.
 */
export const INVOICE_RELATIONS_SQL = `
WITH k AS (
  SELECT DISTINCT * FROM unnest($1::text[], $2::text[], $3::text[]) AS t(direction, seller, no)
)
SELECT f.id, f.direction, f.invoice_no AS "invoiceNo", f.serial_no AS "serialNo",
       f.seller_tax_code AS "sellerTaxCode", to_char(f.invoice_date, 'YYYY-MM-DD') AS "invoiceDate",
       f.total_amount AS "totalAmount", f.tax_invoice_status AS "taxInvoiceStatus",
       f.related_invoice_no AS "relatedInvoiceNo", f.related_serial_no AS "relatedSerialNo"
  FROM finance_invoices f
 WHERE f.is_deleted = false
   AND (f.id IN (SELECT unnest(ARRAY[m."originalId", m."adjustingId"]) FROM (${MATCHES_OF_INVOICES_SQL.replaceAll('$1', '$4')}) m)
     OR (f.direction, COALESCE(f.seller_tax_code, ''), f.invoice_no_normalized) IN (SELECT direction, seller, no FROM k)
     OR (f.related_invoice_no IS NOT NULL
         AND (f.direction, COALESCE(f.seller_tax_code, ''), ${NORMALIZED_RELATED_NO}) IN (SELECT direction, seller, no FROM k)))
 ORDER BY f.invoice_date, f.id`;

/** Quan hệ điều chỉnh, thay thế giữa các hóa đơn; tính khi đọc, không lưu cột. */
@Injectable()
export class InvoiceRelationQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async findFor(
    invoices: InvoiceRelationSource[],
  ): Promise<Map<string, InvoiceRelations>> {
    const keys = invoices.flatMap((invoice) =>
      [invoice.invoiceNo, invoice.relatedInvoiceNo]
        .map((no) => normalizeInvoiceNo(no))
        .filter((no): no is string => !!no)
        .map((no) => [invoice.direction, invoice.sellerTaxCode ?? '', no]),
    );
    if (!invoices.length) return new Map();
    const ids = invoices.map((invoice) => invoice.id);
    const [rows, matches] = await Promise.all([
      this.dataSource.query<InvoiceRelationRow[]>(INVOICE_RELATIONS_SQL, [
        ...[0, 1, 2].map((column) => keys.map((key) => key[column])),
        ids,
      ]),
      this.dataSource.query<InvoiceMatchRow[]>(MATCHES_OF_INVOICES_SQL, [ids]),
    ]);
    return buildInvoiceRelations(invoices, rows, matches);
  }
}
