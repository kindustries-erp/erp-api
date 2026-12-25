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
import {
  accruesOn,
  invoiceAccrualFrom,
} from '../../helpers/pending-invoice-accrual';
import { activePartnerSql } from '../../helpers/posting-partner.sql';

/**
 * Phiếu nhập hàng mua. Dòng không hóa đơn: Nợ hàng tồn kho / Có phải trả người bán ở sổ không hóa đơn.
 * Dòng có hóa đơn: Nợ hàng tồn kho / Có TK treo (`accrualId`, 335) ở sổ có hóa đơn; hóa đơn mua về tất toán
 * TK treo. `accrualId` null (chưa bật, hoặc phiếu trước ngày bật) thì dòng đó chờ hóa đơn mua mới hạch toán.
 */
export function toGoodsReceiptSource(
  header: StockDocumentHeaderRow,
  rows: StockLedgerRow[],
  payableId: string,
  accrualId: string | null = null,
): PostingSource | null {
  const bag = new PostingLineBag();
  const flags = new Set<number>();
  for (const row of rows) {
    const flag = toFlag(row.invoice_flag);
    if (flag === 1 && !accrualId) continue;
    flags.add(flag);
    bag.add('DEBIT', accountsOfRow(row).inventoryAccountId, row.amount, flag);
    bag.add('CREDIT', flag === 1 ? accrualId : payableId, row.amount, flag);
  }
  return toStockSource(
    'GOODS_RECEIPT',
    'IN',
    header,
    bag,
    flags.size > 1
      ? 'Nhập kho hàng mua'
      : flags.has(1)
        ? 'Nhập kho hàng mua chờ hóa đơn'
        : 'Nhập kho hàng mua không hóa đơn',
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
    const accrues = accruesOn(header.entry_date, invoiceAccrualFrom());
    if (!accrues && rows.every((row) => toFlag(row.invoice_flag) === 1)) {
      return null;
    }
    const { payableId, purchaseAccrualId } = await this.rules.defaults(manager);
    return toGoodsReceiptSource(
      header,
      rows,
      payableId,
      accrues ? (purchaseAccrualId ?? null) : null,
    );
  }
}
