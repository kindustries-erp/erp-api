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

export interface AssetMovementRow extends StockDocumentHeaderRow {
  branch_id: string;
  to_branch_id: string | null;
  movement_type: 'TRANSFER' | 'ADJUST' | 'DISPOSAL' | 'LOSS';
  asset_class: 'FIXED_ASSET' | 'TOOL';
  asset_code: string;
  invoice_flag: number;
  original_cost: string | number;
  accumulated: string | number;
  delta: string | number;
  offset_account_id: string | null;
  asset_account_id: string | null;
  accumulated_account_id: string | null;
}

export interface AssetMovementAccounts {
  payableId: string;
  accrualId: string | null;
  lossId: string | null;
  bookTransferId: string | null;
}

const LABEL = {
  TRANSFER: 'Điều chuyển tài sản',
  ADJUST: 'Điều chỉnh giá gốc tài sản',
  DISPOSAL: 'Thanh lý tài sản',
  LOSS: 'Ghi giảm tài sản mất',
} as const;

/**
 * Biến động tài sản. TSCĐ có hao mòn riêng ở 214 nên chuyển hoặc xóa cả giá gốc và hao mòn;
 * CCDC giảm thẳng 242 nên chỉ còn phần chưa phân bổ. Phần còn lại khi thanh lý, mất vào 811.
 */
export function toAssetMovementSource(
  row: AssetMovementRow,
  accounts: AssetMovementAccounts,
): PostingSource | null {
  const flag = toFlag(row.invoice_flag);
  const cost = Number(row.original_cost);
  const accumulated = Number(row.accumulated);
  const fixed = row.asset_class === 'FIXED_ASSET';
  const gross = fixed ? cost : cost - accumulated;
  const worn = fixed ? accumulated : 0;
  const asset = row.asset_account_id;
  const contra = row.accumulated_account_id;
  const from = row.branch_id;
  const bag = new PostingLineBag();

  if (row.movement_type === 'TRANSFER') {
    const to = row.to_branch_id as string;
    bag.add('DEBIT', asset, gross, flag, to);
    bag.add('CREDIT', contra, worn, flag, to);
    bag.add('DEBIT', contra, worn, flag, from);
    bag.add('CREDIT', asset, gross, flag, from);
  } else if (row.movement_type === 'ADJUST') {
    const delta = Number(row.delta);
    const offset =
      row.offset_account_id ?? (flag ? accounts.accrualId : accounts.payableId);
    const up = delta > 0;
    bag.add(up ? 'DEBIT' : 'CREDIT', asset, Math.abs(delta), flag, from);
    bag.add(up ? 'CREDIT' : 'DEBIT', offset, Math.abs(delta), flag, from);
  } else {
    bag.add('DEBIT', contra, worn, flag, from);
    bag.add('DEBIT', accounts.lossId, cost - accumulated, flag, from);
    bag.add('CREDIT', asset, gross, flag, from);
  }

  const source = toStockSource(
    'ASSET_MOVEMENT',
    'OUT',
    row,
    bag,
    `${LABEL[row.movement_type]} ${row.asset_code}`,
  );
  if (!source || row.movement_type !== 'TRANSFER') return source;
  return {
    ...source,
    branchIds: [from, row.to_branch_id as string],
    linesCarryBranch: true,
    bookTransferAccountId: accounts.bookTransferId,
  };
}

/** Phiếu còn hiệu lực; đổi người giữ trong chi nhánh hoặc chỉ đổi số tháng thì không có bút toán. */
@Injectable()
export class AssetMovementPostingAdapter extends StockDocumentPostingBase<AssetMovementRow> {
  readonly sourceType = 'ASSET_MOVEMENT' as const;
  protected readonly headerSql = `
    SELECT v.id, v.movement_no AS document_no, to_char(v.movement_date, 'YYYY-MM-DD') AS entry_date,
           NULL AS partner_name, v.branch_id, v.to_branch_id, v.movement_type, v.original_cost, v.accumulated,
           v.delta, v.offset_account_id, a.asset_class, a.asset_code, a.invoice_flag,
           a.asset_account_id, a.accumulated_account_id
      FROM fixed_asset_movements_finance v
      JOIN fixed_assets_finance a ON a.id = v.asset_id
     WHERE v.status = 'POSTED' AND v.is_deleted = false
       AND (v.movement_type <> 'TRANSFER' OR v.branch_id <> v.to_branch_id)`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    headers: AssetMovementRow[],
  ): Promise<(PostingSource | null)[]> {
    const { payableId, purchaseAccrualId, bookTransferId } =
      await this.rules.defaults(manager);
    const [loss]: { id: string }[] = await manager.query(
      `SELECT id FROM chart_of_accounts_management
        WHERE account_code = '811' AND is_deleted = false LIMIT 1`,
    );
    return headers.map((row) =>
      toAssetMovementSource(row, {
        payableId,
        accrualId: purchaseAccrualId ?? null,
        lossId: loss?.id ?? null,
        bookTransferId: bookTransferId ?? null,
      }),
    );
  }
}
