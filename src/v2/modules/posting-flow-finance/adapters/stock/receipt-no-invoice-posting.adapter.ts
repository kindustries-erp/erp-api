import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import {
  accruesOn,
  invoiceAccrualFrom,
} from '../../helpers/pending-invoice-accrual';
import { activePartnerSql } from '../../helpers/posting-partner.sql';
import {
  accountsOfRow,
  ITEM_ACCOUNT_COLUMNS,
  type ItemAccountRow,
  itemAccountJoins,
  PostingLineBag,
} from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
  vnDate,
} from './stock-document-posting.base';

export interface ReceiptNoInvoiceRow
  extends StockDocumentHeaderRow, ItemAccountRow {
  /** Ngày phiếu nhập, để biết lúc nhập có ghi treo hay không. */
  receipt_day: string;
  /** Giá trị phần chốt theo đơn giá phiếu nhập, và phần trong đó đã xuất khỏi kho. */
  amount: string | number;
  issued_amount: string | number;
}

export interface ReceiptNoInvoiceAccounts {
  payableId: string;
  /** null: lúc nhập chưa ghi treo nên sổ có hóa đơn không có gì để đảo. */
  accrualId: string | null;
  bookTransferId: string | null;
}

/**
 * Phiếu nhập chốt không có hóa đơn, mỗi sổ một bút toán tự cân. Sổ có hóa đơn: Nợ TK treo / Có hàng tồn (phần còn
 * trong kho), Có TK chuyển giữa sổ (phần đã xuất). Sổ không hóa đơn: Nợ hàng tồn, Nợ TK chuyển giữa sổ / Có 331.
 * Lúc nhập chưa ghi treo thì sổ có hóa đơn chỉ bù lại hàng tồn mà phiếu xuất đã ghi Có.
 */
export function toReceiptNoInvoiceSource(
  row: ReceiptNoInvoiceRow,
  accounts: ReceiptNoInvoiceAccounts,
): PostingSource | null {
  const amount = Number(row.amount) || 0;
  const issued = Math.min(amount, Number(row.issued_amount) || 0);
  const inStock = Math.round((amount - issued) * 100) / 100;
  const { inventoryAccountId } = accountsOfRow(row);
  const bag = new PostingLineBag();
  if (accounts.accrualId) {
    bag.add('DEBIT', accounts.accrualId, amount, 1);
    bag.add('CREDIT', inventoryAccountId, inStock, 1);
  } else if (issued > 0) {
    bag.add('DEBIT', inventoryAccountId, issued, 1);
  }
  if (inStock > 0) bag.add('DEBIT', inventoryAccountId, inStock, 0);
  if (issued > 0) {
    bag.add('CREDIT', accounts.bookTransferId, issued, 1);
    bag.add('DEBIT', accounts.bookTransferId, issued, 0);
  }
  bag.add('CREDIT', accounts.payableId, amount, 0);
  return toStockSource(
    'RECEIPT_NO_INVOICE',
    'IN',
    row,
    bag,
    'Chốt phiếu nhập không có hóa đơn',
  );
}

@Injectable()
export class ReceiptNoInvoicePostingAdapter extends StockDocumentPostingBase<ReceiptNoInvoiceRow> {
  readonly sourceType = 'RECEIPT_NO_INVOICE' as const;
  protected readonly headerSql = `
    SELECT n.id, r.receipt_no AS document_no,
           ${vnDate('GREATEST(n.created_at, r.receipt_date)')} AS entry_date,
           ${vnDate('r.receipt_date')} AS receipt_day,
           r.supplier_name AS partner_name, r.branch_id,
           ${activePartnerSql('r.supplier_id')} AS partner_id,
           round(n.qty * coalesce(rl.unit_cost, 0), 2) AS amount,
           round(n.issued_qty * coalesce(rl.unit_cost, 0), 2) AS issued_amount,${ITEM_ACCOUNT_COLUMNS}
      FROM goods_receipt_no_invoice_garage n
      JOIN goods_receipt_lines_garage rl ON rl.id = n.receipt_line_id
      JOIN goods_receipts_garage r ON r.id = rl.garage_goods_receipt_id
       AND r.is_deleted = false AND r.status = 'POSTED'${itemAccountJoins('rl.item_code')}
     WHERE n.reverted_at IS NULL`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    rows: ReceiptNoInvoiceRow[],
  ): Promise<(PostingSource | null)[]> {
    const { payableId, purchaseAccrualId, bookTransferId } =
      await this.rules.defaults(manager);
    const from = invoiceAccrualFrom();
    return rows.map((row) =>
      toReceiptNoInvoiceSource(row, {
        payableId,
        accrualId: accruesOn(row.receipt_day, from)
          ? (purchaseAccrualId ?? null)
          : null,
        bookTransferId: bookTransferId ?? null,
      }),
    );
  }
}
