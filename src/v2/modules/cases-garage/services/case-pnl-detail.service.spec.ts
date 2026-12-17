import type {
  PeriodCasePnlRow,
  PeriodUnifiedDebtCaseRow,
} from '../dto/period-report.types';
import { mergeCaseDebts } from '../helpers/case-pnl-debts.helper';
import { CasePnlDetailService } from './case-pnl-detail.service';

const row = (caseId: string) =>
  ({ caseId, caseCode: `GR-${caseId}` }) as unknown as PeriodCasePnlRow;

const debt = (receivableBalance: number) =>
  ({
    customerGroup: 'Lẻ',
    supplierName: 'NCC A',
    receivableTotal: 100,
    receivablePaid: 100 - receivableBalance,
    receivableBalance,
    recAging0_30: receivableBalance,
    recAging31_60: 0,
    recAging61_90: 0,
    recAgingOver90: 0,
    recMaxAgingDays: 5,
    payableTotal: 40,
    payablePaid: 40,
    payableBalance: 0,
    payAging0_30: 0,
    payAging31_60: 0,
    payAging61_90: 0,
    payAgingOver90: 0,
    payMaxAgingDays: 0,
  }) as unknown as PeriodUnifiedDebtCaseRow;

describe('mergeCaseDebts', () => {
  it('gắn công nợ theo caseId, phiếu không có sổ nợ giữ nguyên', () => {
    const out = mergeCaseDebts(
      [row('a'), row('b')],
      new Map([['a', debt(30)]]),
    );
    expect(out[0]).toMatchObject({
      caseId: 'a',
      receivableBalance: 30,
      payableTotal: 40,
      customerGroup: 'Lẻ',
    });
    expect(out[1]).toEqual(row('b'));
  });
});

describe('CasePnlDetailService', () => {
  const build = (rows: PeriodCasePnlRow[]) => {
    const pnl = { loadCasePnlRowsByIds: jest.fn().mockResolvedValue(rows) };
    const debts = {
      loadCaseDebtsByCaseIds: jest
        .fn()
        .mockResolvedValue(new Map([['a', debt(10)]])),
    };
    const svc = new CasePnlDetailService(pnl as never, debts as never);
    return { svc, pnl, debts };
  };

  it('nạp PnL theo danh sách phiếu rồi gắn công nợ tại ngày chốt', async () => {
    const { svc, pnl, debts } = build([row('a'), row('b')]);
    const out = await svc.loadForCases(['a', 'b'], '2026-12-17');
    expect(pnl.loadCasePnlRowsByIds).toHaveBeenCalledWith(['a', 'b']);
    expect(debts.loadCaseDebtsByCaseIds).toHaveBeenCalledWith(
      ['a', 'b'],
      '2026-12-17',
    );
    expect(out.map((r) => r.receivableBalance)).toEqual([10, undefined]);
  });

  it('không có dòng PnL thì không truy vấn công nợ', async () => {
    const { svc, debts } = build([]);
    await expect(svc.loadForCases(['x'])).resolves.toEqual([]);
    expect(debts.loadCaseDebtsByCaseIds).not.toHaveBeenCalled();
  });
});
