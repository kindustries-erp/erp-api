import type { PostingSource } from '@/v2/core/flows/posting';
import { toDepreciationSource } from './asset-depreciation-posting.adapter';
import {
  type AssetMovementRow,
  toAssetMovementSource,
} from './asset-movement-posting.adapter';

const header = {
  id: 'r1',
  document_no: 'KH-202701-PQ',
  entry_date: '2027-01-31',
  partner_name: null,
  branch_id: 'pq',
};

/** Nợ trừ Có theo (chi nhánh, sổ). */
function nets(source: PostingSource): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of source.lines ?? []) {
    const key = `${l.branchId ?? source.branchIds[0]}|${l.invoiceFlag}`;
    out[key] = (out[key] ?? 0) + (l.side === 'DEBIT' ? l.amount : -l.amount);
  }
  return out;
}

const debitTotal = (s: PostingSource) =>
  (s.lines ?? []).reduce((t, l) => t + (l.side === 'DEBIT' ? l.amount : 0), 0);
const creditTotal = (s: PostingSource) =>
  (s.lines ?? []).reduce((t, l) => t + (l.side === 'CREDIT' ? l.amount : 0), 0);

describe('bút toán kỳ khấu hao', () => {
  it('chi phí ở chi nhánh chịu, hao mòn ở chi nhánh giữ; phần chuyển sang chi nhánh khác cân qua 1388', () => {
    const source = toDepreciationSource(
      header,
      [
        {
          run_id: 'r1',
          amount: '1000000.00',
          invoice_flag: 1,
          accumulated_account_id: '214',
          splits: [
            { branchId: 'pq', expenseAccountId: '6424', amount: 700_000 },
            { branchId: 'dt', expenseAccountId: '6414', amount: 300_000 },
          ],
        },
        {
          run_id: 'r1',
          amount: 50_000,
          invoice_flag: 0,
          accumulated_account_id: '242',
          splits: [
            { branchId: 'pq', expenseAccountId: '6423', amount: 50_000 },
          ],
        },
      ],
      '1388',
    )!;
    expect(source).toMatchObject({
      sourceType: 'ASSET_DEPRECIATION',
      date: '2027-01-31',
      branchIds: ['pq', 'dt'],
      linesCarryBranch: true,
      bookTransferAccountId: '1388',
      total: 1_050_000,
    });
    expect(debitTotal(source)).toBe(creditTotal(source));
    // Lệch đúng 300.000 giữa hai chi nhánh ở sổ 1, sổ 0 tự cân.
    expect(nets(source)).toEqual({
      'pq|1': -300_000,
      'dt|1': 300_000,
      'pq|0': 0,
    });
  });

  it('kỳ rỗng thì không có bút toán', () => {
    expect(toDepreciationSource(header, [], '1388')).toBeNull();
  });
});

describe('bút toán biến động tài sản', () => {
  const accounts = {
    payableId: '331',
    accrualId: '335',
    lossId: '811',
    bookTransferId: '1388',
  };
  const row = (over: Partial<AssetMovementRow> = {}): AssetMovementRow => ({
    ...header,
    id: 'v1',
    to_branch_id: null,
    movement_type: 'DISPOSAL',
    asset_class: 'FIXED_ASSET',
    asset_code: 'TSCD-1',
    invoice_flag: 1,
    original_cost: '100.00',
    accumulated: '40.00',
    delta: '0',
    offset_account_id: null,
    asset_account_id: '211',
    accumulated_account_id: '214',
    ...over,
  });
  const lines = (r: AssetMovementRow) =>
    toAssetMovementSource(r, accounts)?.lines?.map(
      (l) => `${l.side[0]}${l.accountId}:${l.amount}@${l.branchId}`,
    );

  it('thanh lý TSCĐ: xóa hao mòn, phần còn lại vào 811', () => {
    expect(lines(row())).toEqual(['D214:40@pq', 'D811:60@pq', 'C211:100@pq']);
  });

  it('báo mất CCDC: phần chưa phân bổ từ 242 vào 811', () => {
    expect(
      lines(
        row({
          movement_type: 'LOSS',
          asset_class: 'TOOL',
          asset_account_id: '242',
          accumulated_account_id: '242',
        }),
      ),
    ).toEqual(['D811:60@pq', 'C242:60@pq']);
  });

  it('điều chuyển: giá gốc và hao mòn rời bên giao, sang bên nhận', () => {
    const source = toAssetMovementSource(
      row({ movement_type: 'TRANSFER', to_branch_id: 'dt' }),
      accounts,
    )!;
    expect(nets(source)).toEqual({ 'dt|1': 60, 'pq|1': -60 });
    expect(source).toMatchObject({
      branchIds: ['pq', 'dt'],
      linesCarryBranch: true,
      bookTransferAccountId: '1388',
    });
  });

  it('điều chỉnh: tăng ghi Có 335 ở sổ có hóa đơn, giảm ghi Nợ 331 ở sổ không hóa đơn, có chọn thì theo TK chọn', () => {
    expect(lines(row({ movement_type: 'ADJUST', delta: 5 }))).toEqual([
      'D211:5@pq',
      'C335:5@pq',
    ]);
    expect(
      lines(row({ movement_type: 'ADJUST', delta: -5, invoice_flag: 0 })),
    ).toEqual(['C211:5@pq', 'D331:5@pq']);
    expect(
      lines(
        row({ movement_type: 'ADJUST', delta: 5, offset_account_id: '711' }),
      ),
    ).toEqual(['D211:5@pq', 'C711:5@pq']);
    expect(lines(row({ movement_type: 'ADJUST', delta: 0 }))).toBeUndefined();
  });
});
