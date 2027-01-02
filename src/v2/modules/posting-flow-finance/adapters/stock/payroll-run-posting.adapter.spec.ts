import type { PostingSource } from '@/v2/core/flows/posting';
import {
  type PayrollAccounts,
  type PayrollRunHeaderRow,
  toPayrollRunSource,
} from './payroll-run-posting.adapter';

const accounts: PayrollAccounts = {
  expense: '6421',
  payable: '334',
  insurance: '3383',
  tax: '3335',
  advance: '141',
  penalty: '711',
};
/** Ví dụ trong plan: thu nhập 18.927.885, công ty đóng 3.195.000, chia ĐT 60% và LVL 40%. */
const header = (over: Partial<PayrollRunHeaderRow> = {}) => ({
  id: 'r1',
  document_no: 'BL-202704-ĐT',
  entry_date: '2027-04-30',
  partner_name: null,
  branch_id: 'dt',
  gross: '18927885',
  insurance_employee: '1575000',
  insurance_employer: '3195000',
  tax: '92644',
  costs: [
    { branchId: 'dt', amount: 13_273_731 },
    { branchId: 'lvl', amount: 8_849_154 },
  ],
  deductions: [{ kind: 'ADVANCE', amount: 2_000_000 }],
  ...over,
});

const sumOf = (s: PostingSource, side: string, account?: string | null) =>
  s
    .lines!.filter(
      (l) =>
        l.side === side && (account === undefined || l.accountId === account),
    )
    .reduce((t, l) => t + l.amount, 0);

describe('bút toán kỳ lương', () => {
  it('ví dụ trong plan: cân Nợ Có, 334 còn đúng thực lĩnh, chi phí theo chi nhánh', () => {
    const s = toPayrollRunSource(header(), accounts, '1388')!;
    expect(s).toMatchObject({
      sourceType: 'PAYROLL_RUN',
      date: '2027-04-30',
      branchIds: ['dt', 'lvl'],
      linesCarryBranch: true,
      bookTransferAccountId: '1388',
      warnings: [],
    });
    expect(sumOf(s, 'DEBIT')).toBe(sumOf(s, 'CREDIT'));
    expect(sumOf(s, 'CREDIT', '334') - sumOf(s, 'DEBIT', '334')).toBe(
      15_260_241,
    );
    expect(sumOf(s, 'CREDIT', '3383')).toBe(4_770_000);
    expect(sumOf(s, 'CREDIT', '3335')).toBe(92_644);
    expect(sumOf(s, 'CREDIT', '141')).toBe(2_000_000);
    expect(
      s.lines!.filter((l) => l.accountId === '6421').map((l) => l.amount),
    ).toEqual([13_273_731, 8_849_154]);
    // Gộp theo tài khoản và chi nhánh, mọi dòng ở sổ có hóa đơn
    expect(s.lines).toHaveLength(7);
    expect(s.lines!.every((l) => l.invoiceFlag === 1 && l.branchId)).toBe(true);
  });

  it('phạt vào 711, trừ khác vào tài khoản tạm', () => {
    const s = toPayrollRunSource(
      header({
        deductions: [
          { kind: 'PENALTY', amount: 200_000 },
          { kind: 'OTHER_DEDUCTION', amount: 50_000 },
        ],
      }),
      accounts,
      null,
    )!;
    expect(sumOf(s, 'CREDIT', '711')).toBe(200_000);
    expect(sumOf(s, 'CREDIT', null)).toBe(50_000);
    expect(sumOf(s, 'DEBIT')).toBe(sumOf(s, 'CREDIT'));
  });

  it('danh mục chưa có TK 3335 thì phần thuế vào tài khoản tạm, giữ chi nhánh', () => {
    const s = toPayrollRunSource(
      header(),
      { ...accounts, tax: undefined },
      null,
    )!;
    expect(s.lines!.find((l) => !l.accountId)).toMatchObject({
      side: 'CREDIT',
      amount: 92_644,
      branchId: 'dt',
    });
  });

  it('kỳ không có tiền thì không có bút toán', () => {
    const empty = header({
      gross: 0,
      insurance_employee: 0,
      insurance_employer: 0,
      tax: 0,
      costs: [],
      deductions: [],
    });
    expect(toPayrollRunSource(empty, accounts, null)).toBeNull();
  });
});
