import { Injectable } from '@nestjs/common';
import type { JournalSourceType, PostingSource } from '@/v2/core/flows/posting';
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

/**
 * Nhập khác và điều chỉnh: hàng tồn kho một vế, vế kia là tài khoản tạm vì lý do tăng giảm không có sẵn
 * trên phiếu. Kế toán chọn tài khoản đối ứng rồi mới duyệt được.
 */
export function toStockVoucherSource(
  sourceType: JournalSourceType,
  header: StockDocumentHeaderRow,
  rows: StockLedgerRow[],
  description: string,
): PostingSource | null {
  const bag = new PostingLineBag();
  for (const row of rows) {
    const flag = toFlag(row.invoice_flag);
    const inventory = accountsOfRow(row).inventoryAccountId;
    bag.add(row.is_in ? 'DEBIT' : 'CREDIT', inventory, row.amount, flag);
    bag.addTemp(row.is_in ? 'CREDIT' : 'DEBIT', row.amount, flag);
  }
  return toStockSource(sourceType, 'IN', header, bag, description);
}

const headerSqlOf = (table: string) => `
    SELECT v.id, v.voucher_no AS document_no, ${vnDate('v.voucher_date')} AS entry_date,
           v.partner_name, v.branch_id
      FROM ${table} v
     WHERE v.is_deleted = false AND v.status = 'POSTED'`;

@Injectable()
export class StockReceiptPostingAdapter extends StockLedgerPostingBase {
  readonly sourceType = 'STOCK_RECEIPT' as const;
  protected readonly documentType = 'GARAGE_STOCK_RECEIPT';
  protected readonly headerSql = headerSqlOf('garage_stock_receipts');
  protected toSource(header: StockDocumentHeaderRow, rows: StockLedgerRow[]) {
    return toStockVoucherSource(this.sourceType, header, rows, 'Nhập kho khác');
  }
}

@Injectable()
export class StockAdjustmentPostingAdapter extends StockLedgerPostingBase {
  readonly sourceType = 'STOCK_ADJUSTMENT' as const;
  protected readonly documentType = 'GARAGE_STOCK_ADJUSTMENT';
  protected readonly headerSql = headerSqlOf('garage_stock_adjustments');
  protected toSource(header: StockDocumentHeaderRow, rows: StockLedgerRow[]) {
    return toStockVoucherSource(
      this.sourceType,
      header,
      rows,
      'Điều chỉnh tồn kho',
    );
  }
}
