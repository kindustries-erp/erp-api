import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import {
  PostingLineBag,
  toFlag,
} from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
} from './stock-document-posting.base';

export interface DepreciationLineRow {
  run_id: string;
  amount: string | number;
  invoice_flag: number;
  accumulated_account_id: string;
  splits: { branchId: string; expenseAccountId: string; amount: number }[];
}

type RunHeaderRow = StockDocumentHeaderRow & { branch_id: string };

/**
 * Kỳ khấu hao đã chốt: Nợ chi phí ở chi nhánh chịu chi phí, Có 214 (TSCĐ) hoặc 242 (CCDC) ở chi nhánh giữ tài sản,
 * theo sổ có hoặc không hóa đơn. Chi phí chia sang chi nhánh khác cân qua tài khoản "Chuyển giữa sổ".
 */
export function toDepreciationSource(
  header: RunHeaderRow,
  rows: DepreciationLineRow[],
  bookTransferAccountId: string | null,
): PostingSource | null {
  const bag = new PostingLineBag();
  const branches = new Set([header.branch_id]);
  for (const row of rows) {
    const flag = toFlag(row.invoice_flag);
    for (const split of row.splits) {
      branches.add(split.branchId);
      bag.add(
        'DEBIT',
        split.expenseAccountId,
        split.amount,
        flag,
        split.branchId,
      );
    }
    bag.add(
      'CREDIT',
      row.accumulated_account_id,
      row.amount,
      flag,
      header.branch_id,
    );
  }
  const source = toStockSource(
    'ASSET_DEPRECIATION',
    'OUT',
    header,
    bag,
    'Khấu hao tài sản và phân bổ công cụ dụng cụ',
  );
  return (
    source && {
      ...source,
      branchIds: [...branches],
      linesCarryBranch: true,
      bookTransferAccountId,
    }
  );
}

@Injectable()
export class AssetDepreciationPostingAdapter extends StockDocumentPostingBase<RunHeaderRow> {
  readonly sourceType = 'ASSET_DEPRECIATION' as const;
  protected readonly headerSql = `
    SELECT r.id, 'KH-' || to_char(r.period, 'YYYYMM') || '-' || b.code AS document_no,
           to_char(r.period + INTERVAL '1 month - 1 day', 'YYYY-MM-DD') AS entry_date,
           NULL AS partner_name, r.branch_id
      FROM fixed_asset_runs_finance r
      JOIN branches_management b ON b.id = r.branch_id
     WHERE r.is_deleted = false`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    headers: RunHeaderRow[],
  ): Promise<(PostingSource | null)[]> {
    const { bookTransferId } = await this.rules.defaults(manager);
    const rows: DepreciationLineRow[] = await manager.query(
      `SELECT run_id, amount, invoice_flag, accumulated_account_id, splits
         FROM fixed_asset_run_lines_finance WHERE run_id = ANY($1::uuid[])`,
      [headers.map((h) => h.id)],
    );
    return headers.map((header) =>
      toDepreciationSource(
        header,
        rows.filter((r) => r.run_id === header.id),
        bookTransferId ?? null,
      ),
    );
  }
}
