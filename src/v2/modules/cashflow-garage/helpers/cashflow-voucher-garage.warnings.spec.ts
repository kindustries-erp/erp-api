import { CaseStatus } from '@/v2/modules/cases-garage/entities/case-garage.enums';
import type { CaseVoucherRow } from '@/v2/modules/cases-garage/rules/case-voucher-warning.rules';
import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import { attachVoucherWarnings } from './cashflow-voucher-garage.warnings';

const row = (id: string, caseId: string | null) =>
  ({ id, caseId, warnings: [] }) as unknown as CashflowVoucherGarageRow;
const raw = (id: string, amount: string): CaseVoucherRow => ({
  id,
  voucherType: 'RECEIPT',
  status: 'PAID',
  amount,
  transDate: '2026-11-30',
});

describe('attachVoucherWarnings', () => {
  it('gắn mã theo từng phiếu, tính trên mọi phiếu của phiếu DV (kể cả phiếu ngoài trang)', () => {
    const out = attachVoucherWarnings(
      [row('v1', 'c1'), row('v9', null)],
      new Map([['c1', { status: CaseStatus.COMPLETED, totalWithTax: '1000' }]]),
      new Map([['c1', [raw('v1', '600'), raw('v2', '600')]]]),
    );
    expect(out[0].warnings).toEqual([
      'SUSPECT_VOUCHER_DUPLICATE',
      'SUSPECT_VOUCHER_RECEIPT_OVER',
    ]);
    expect(out[1].warnings).toEqual([]);
  });

  it('phiếu DV không tìm thấy hoặc không có gì bất thường thì warnings rỗng', () => {
    const out = attachVoucherWarnings(
      [row('v1', 'c1'), row('v3', 'c2')],
      new Map([['c2', { status: CaseStatus.COMPLETED, totalWithTax: 1000 }]]),
      new Map([['c2', [raw('v3', '400')]]]),
    );
    expect(out.map((r) => r.warnings)).toEqual([[], []]);
  });
});
