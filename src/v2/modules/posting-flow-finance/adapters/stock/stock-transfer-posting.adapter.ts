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

export interface StockTransferHeaderRow extends StockDocumentHeaderRow {
  to_branch_id: string;
}

/**
 * Hàng chuyển sang chi nhánh khác: Nợ hàng tồn của chi nhánh nhận, Có hàng tồn của chi nhánh gửi theo giá vốn bên
 * gửi, từng ngăn hóa đơn riêng. Mỗi chi nhánh tự cân qua tài khoản "Chuyển giữa sổ".
 */
export function toStockTransferSource(
  header: StockTransferHeaderRow,
  rows: StockLedgerRow[],
  bookTransferAccountId: string | null,
): PostingSource | null {
  const bag = new PostingLineBag();
  for (const row of rows) {
    bag.add(
      row.is_in ? 'DEBIT' : 'CREDIT',
      accountsOfRow(row).inventoryAccountId,
      row.amount,
      toFlag(row.invoice_flag),
      row.branch_id ?? undefined,
    );
  }
  const source = toStockSource(
    'STOCK_TRANSFER',
    'IN',
    header,
    bag,
    'Điều chuyển kho giữa chi nhánh',
  );
  return (
    source && {
      ...source,
      branchIds: [header.branch_id as string, header.to_branch_id],
      linesCarryBranch: true,
      bookTransferAccountId,
    }
  );
}

/** Chỉ phiếu khác chi nhánh đã được bên nhận xác nhận; ngày hạch toán là ngày nhận. */
@Injectable()
export class StockTransferPostingAdapter extends StockLedgerPostingBase<StockTransferHeaderRow> {
  readonly sourceType = 'STOCK_TRANSFER' as const;
  protected readonly documentType = 'GARAGE_STOCK_TRANSFER';
  protected readonly headerSql = `
    SELECT v.id, v.voucher_no AS document_no,
           ${vnDate('COALESCE(v.received_at, v.voucher_date)')} AS entry_date,
           v.route_label AS partner_name, v.branch_id, v.to_branch_id
      FROM garage_stock_transfers v
     WHERE v.is_deleted = false AND v.status = 'POSTED' AND v.branch_id <> v.to_branch_id`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async toSource(
    header: StockTransferHeaderRow,
    rows: StockLedgerRow[],
    manager: EntityManager,
  ): Promise<PostingSource | null> {
    const { bookTransferId } = await this.rules.defaults(manager);
    return toStockTransferSource(header, rows, bookTransferId ?? null);
  }
}
