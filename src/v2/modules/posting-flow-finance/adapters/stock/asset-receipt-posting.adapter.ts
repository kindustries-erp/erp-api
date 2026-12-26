import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { ASSET_ACCOUNTS_SQL } from '../../helpers/asset-order-invoice';
import { activePartnerSql } from '../../helpers/posting-partner.sql';
import { PostingLineBag } from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
  vnDate,
} from './stock-document-posting.base';

export interface AssetReceiptRow extends StockDocumentHeaderRow {
  amount: string | number;
  asset_class: 'FIXED_ASSET' | 'TOOL';
  invoice_status: 'PENDING' | 'NONE';
}

export interface AssetReceiptAccounts {
  fixedAssetId: string | null;
  toolId: string | null;
  payableId: string;
  accrualId: string | null;
}

/**
 * Nhận tài sản từ đơn mua chung: Nợ 211 (TSCĐ) hoặc 242 (CCDC). Chờ hóa đơn thì Có 335 ở sổ có hóa đơn;
 * không có hóa đơn thì Có 331 ở sổ không hóa đơn. Giá gốc đã gồm chi phí kèm theo.
 */
export function toAssetReceiptSource(
  row: AssetReceiptRow,
  accounts: AssetReceiptAccounts,
): PostingSource | null {
  const fixed = row.asset_class === 'FIXED_ASSET';
  const pending = row.invoice_status === 'PENDING';
  const flag = pending ? 1 : 0;
  const bag = new PostingLineBag();
  bag.add(
    'DEBIT',
    fixed ? accounts.fixedAssetId : accounts.toolId,
    row.amount,
    flag,
  );
  bag.add(
    'CREDIT',
    pending ? accounts.accrualId : accounts.payableId,
    row.amount,
    flag,
  );
  return toStockSource(
    'ASSET_RECEIPT',
    'IN',
    row,
    bag,
    fixed ? 'Ghi tăng tài sản cố định' : 'Ghi tăng công cụ dụng cụ',
  );
}

/** Nguồn là từng lần nhận tài sản còn hiệu lực; dòng dịch vụ và chi phí kèm theo không có nguồn riêng. */
@Injectable()
export class AssetReceiptPostingAdapter extends StockDocumentPostingBase<AssetReceiptRow> {
  readonly sourceType = 'ASSET_RECEIPT' as const;
  protected readonly headerSql = `
    SELECT a.id, o.order_no AS document_no, ${vnDate('a.accepted_at')} AS entry_date,
           o.supplier_name AS partner_name, o.branch_id,
           ${activePartnerSql('o.supplier_id')} AS partner_id,
           a.amount, l.asset_class, a.invoice_status
      FROM proc_order_acceptances_erp a
      JOIN proc_orders_erp o ON o.id = a.order_id
      JOIN proc_order_lines_erp l ON l.id = a.order_line_id AND l.line_type = 'ASSET'
     WHERE a.is_voided = false AND o.is_deleted = false AND a.amount > 0`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    headers: AssetReceiptRow[],
  ): Promise<(PostingSource | null)[]> {
    const { payableId, purchaseAccrualId } = await this.rules.defaults(manager);
    const [codes]: { fixed_id: string | null; tool_id: string | null }[] =
      await manager.query(ASSET_ACCOUNTS_SQL);
    return headers.map((row) =>
      toAssetReceiptSource(row, {
        fixedAssetId: codes?.fixed_id ?? null,
        toolId: codes?.tool_id ?? null,
        payableId,
        accrualId: purchaseAccrualId ?? null,
      }),
    );
  }
}
