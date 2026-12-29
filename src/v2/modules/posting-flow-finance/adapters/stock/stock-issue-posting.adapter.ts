import { Injectable } from '@nestjs/common';
import type { PostingSource } from '@/v2/core/flows/posting';
import {
  invoiceAccrualFrom,
  issueHasInvoiceSql,
} from '../../helpers/pending-invoice-accrual';
import {
  accountsOfRow,
  PostingLineBag,
  type StockLedgerRow,
  toFlag,
} from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  toStockSource,
  vnDate,
} from './stock-document-posting.base';
import { StockLedgerPostingBase } from './stock-ledger-posting.base';

export interface StockIssueHeaderRow extends StockDocumentHeaderRow {
  /** null khi phiếu xuất lập tay. */
  case_code: string | null;
  /** Giá vốn thuộc sổ có hóa đơn: phiếu đã có hóa đơn bán, hoặc đang chờ xuất hóa đơn. */
  has_invoice: boolean;
}

/**
 * Phiếu xuất kho → Nợ giá vốn / Có hàng tồn kho. Giá vốn theo hóa đơn bán ra của phiếu dịch vụ (có = 1),
 * hàng tồn theo ngăn thật sự đã xuất, nên hai vế có thể khác cờ (mua không hóa đơn, bán có hóa đơn).
 */
export function toStockIssueSource(
  header: StockIssueHeaderRow,
  rows: StockLedgerRow[],
): PostingSource | null {
  const bag = new PostingLineBag();
  const saleFlag = header.has_invoice ? 1 : 0;
  for (const row of rows) {
    const accounts = accountsOfRow(row);
    bag.add('DEBIT', accounts.cogsAccountId, row.amount, saleFlag);
    bag.add(
      'CREDIT',
      accounts.inventoryAccountId,
      row.amount,
      toFlag(row.invoice_flag),
    );
  }
  return toStockSource(
    'STOCK_ISSUE',
    'OUT',
    header,
    bag,
    header.case_code
      ? `Giá vốn phụ tùng xuất theo phiếu dịch vụ ${header.case_code}`
      : 'Giá vốn hàng xuất kho',
  );
}

@Injectable()
export class StockIssuePostingAdapter extends StockLedgerPostingBase<StockIssueHeaderRow> {
  readonly sourceType = 'STOCK_ISSUE' as const;
  protected readonly documentType = 'GARAGE_STOCK_ISSUE';
  protected get headerSql(): string {
    const day = vnDate('v.voucher_date');
    return `
    SELECT v.id, v.voucher_no AS document_no, ${day} AS entry_date,
           v.partner_name, coalesce(v.branch_id, c.branch_id) AS branch_id, c.case_code,
           ${issueHasInvoiceSql(invoiceAccrualFrom(), day)} AS has_invoice
      FROM garage_stock_issues v
      LEFT JOIN cases_garage c ON v.source_type = 'GARAGE_CASE' AND c.id = v.source_id
     WHERE v.is_deleted = false AND v.status = 'POSTED'`;
  }
  protected readonly toSource = toStockIssueSource;
}
