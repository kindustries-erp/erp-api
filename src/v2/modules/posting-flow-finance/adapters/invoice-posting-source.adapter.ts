import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { NETOFF_BLOCKED_TAX_STATUSES } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import type {
  JournalSourceType,
  PostingSource,
  PostingSourcePort,
  PostingSyncRange,
} from '@/v2/core/flows/posting';
import { resolveGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import {
  ITEM_ACCOUNT_COLUMNS,
  itemAccountJoins,
} from '../helpers/stock-ledger-lines.helper';
import {
  type InvoiceItemRow,
  toInvoiceSource,
  type InvoiceSourceRow,
} from '../helpers/posting-source.mapper';

/** `$1` là trạng thái thuế không còn hiệu lực. Hóa đơn điều chỉnh âm không hạch toán tự động. */
const selectSql = (where: string) => `
  SELECT i.id, i.direction, i.invoice_no, i.serial_no,
         to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date,
         i.description, i.seller_name,
         coalesce(nullif(trim(i.buyer_name), ''), i.buyer_personal_name) AS buyer_name,
         i.total_amount, i.pre_vat_amount, i.vat_amount, i.branch_ids, i.branch_id,
         c.code AS category_code
    FROM finance_invoices i
    LEFT JOIN categories_management c ON c.id = i.category_id AND c.is_deleted = false
   WHERE i.is_deleted = false
     AND i.direction IN ('IN', 'OUT')
     AND i.total_amount > 0
     AND coalesce(i.tax_invoice_status, 0) <> ALL($1::int[])
     ${where}
`;

/** Dòng hóa đơn đã ghép mã hàng garage kèm tiền trước thuế và tài khoản của mã hàng. */
const ITEMS_SQL = `
  SELECT l.invoice_id, coalesce(nullif(ii.pre_vat_amount, 0), l.qty * l.unit_cost) AS amount,${ITEM_ACCOUNT_COLUMNS}
    FROM invoice_item_links_garage l
    JOIN finance_invoice_items ii ON ii.id = l.invoice_item_id${itemAccountJoins('l.item_code')}
   WHERE l.invoice_id = ANY($1::uuid[])
     AND l.status IN ('MATCHED', 'SHORT', 'POSTED')
   ORDER BY l.invoice_id, l.id
`;

/** Nguồn hạch toán: hóa đơn mua và bán (`finance_invoices`), chỉ đọc. */
@Injectable()
export class InvoicePostingSourceAdapter implements PostingSourcePort {
  readonly scope = 'INVOICE' as const;

  async find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]> {
    const rows: InvoiceSourceRow[] = await manager.query(
      `${selectSql(
        `AND i.invoice_date BETWEEN $2 AND $3
         AND ($4::uuid[] IS NULL OR i.id = ANY($4::uuid[]))`,
      )} ORDER BY i.invoice_date, i.id LIMIT $5`,
      [
        NETOFF_BLOCKED_TAX_STATUSES,
        range.dateFrom,
        range.dateTo,
        range.ids?.length ? range.ids : null,
        limit,
      ],
    );
    return this.build(manager, rows);
  }

  async load(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingSource | null> {
    if (sourceType !== 'INVOICE') return null;
    const rows: InvoiceSourceRow[] = await manager.query(
      selectSql('AND i.id = $2'),
      [NETOFF_BLOCKED_TAX_STATUSES, sourceId],
    );
    return (await this.build(manager, rows))[0] ?? null;
  }

  private async build(
    manager: EntityManager,
    rows: InvoiceSourceRow[],
  ): Promise<PostingSource[]> {
    if (!rows.length) return [];
    const items: InvoiceItemRow[] = await manager.query(ITEMS_SQL, [
      rows.map((r) => r.id),
    ]);
    if (!items.length) return rows.map((row) => toInvoiceSource(row));
    const byInvoice = new Map<string, InvoiceItemRow[]>();
    for (const item of items) {
      const list = byInvoice.get(item.invoice_id) ?? [];
      list.push(item);
      byInvoice.set(item.invoice_id, list);
    }
    const { branchId } = await resolveGarageBranch(manager);
    return rows.map((row) =>
      toInvoiceSource(row, byInvoice.get(row.id), branchId),
    );
  }
}
