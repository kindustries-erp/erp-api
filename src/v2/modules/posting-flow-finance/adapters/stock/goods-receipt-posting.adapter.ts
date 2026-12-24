import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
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
import { activePartnerSql } from '../../helpers/posting-partner.sql';

/**
 * Phiếu nhập hàng mua → Nợ hàng tồn kho / Có phải trả người bán, CHỈ các dòng không có hóa đơn.
 * Dòng có hóa đơn chờ hóa đơn mua về mới hạch toán, nếu không sẽ ghi hai lần.
 */
export function toGoodsReceiptSource(
  header: StockDocumentHeaderRow,
  rows: StockLedgerRow[],
  payableId: string,
): PostingSource | null {
  const bag = new PostingLineBag();
  for (const row of rows) {
    if (toFlag(row.invoice_flag) === 1) continue;
    bag.add('DEBIT', accountsOfRow(row).inventoryAccountId, row.amount, 0);
    bag.add('CREDIT', payableId, row.amount, 0);
  }
  return toStockSource(
    'GOODS_RECEIPT',
    'IN',
    header,
    bag,
    'Nhập kho hàng mua không hóa đơn',
  );
}

@Injectable()
export class GoodsReceiptPostingAdapter extends StockLedgerPostingBase {
  readonly sourceType = 'GOODS_RECEIPT' as const;
  protected readonly documentType = 'GOODS_RECEIPT_GARAGE';
  protected readonly headerSql = `
    SELECT v.id, v.receipt_no AS document_no, ${vnDate('v.receipt_date')} AS entry_date,
           v.supplier_name AS partner_name, v.branch_id,
           ${activePartnerSql('v.supplier_id')} AS partner_id
      FROM goods_receipts_garage v
     WHERE v.is_deleted = false AND v.status = 'POSTED'`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async toSource(
    header: StockDocumentHeaderRow,
    rows: StockLedgerRow[],
    manager: EntityManager,
  ): Promise<PostingSource | null> {
    if (rows.every((row) => toFlag(row.invoice_flag) === 1)) return null;
    const { payableId } = await this.rules.defaults(manager);
    return toGoodsReceiptSource(header, rows, payableId);
  }
}
