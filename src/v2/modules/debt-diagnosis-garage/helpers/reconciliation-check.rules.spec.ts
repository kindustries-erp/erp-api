import { debtSide } from './reconciliation-debt.rules';
import {
  checkCase,
  checkInvoice,
  checkReceipt,
  invoiceStatus,
  type CaseCheckInput,
} from './reconciliation-check.rules';

const base: CaseCheckInput = {
  invoiceRequired: true,
  invoiceCount: 1,
  invoiceTotal: 1_000_000,
  unlinkedCount: 0,
  total: 1_000_000,
  paid: 1_000_000,
  receivable: 0,
  excluded: false,
  customer: debtSide(400_000, 400_000),
  insurer: debtSide(600_000, 600_000),
  payable: debtSide(200_000, 200_000),
  receiptCount: 1,
  receiptsWithLine: 1,
  v1: { total: 1_000_000, paid: 1_000_000, receivable: 0 },
  links: { invoices: 1, receipts: 1 },
  linksV2: { invoices: 1, receipts: 1 },
};
const states = (patch: Partial<CaseCheckInput>) =>
  Object.fromEntries(
    checkCase({ ...base, ...patch }).map((c) => [c.id, c.state]),
  );
const noInvoice = {
  invoiceCount: 0,
  invoiceTotal: 0,
  links: { invoices: 0, receipts: 0 },
  linksV2: { invoices: 0, receipts: 0 },
};

describe('invoiceStatus', () => {
  it.each([
    ['DONE', {}],
    ['DIFF', { invoiceTotal: 1_021_600 }],
    ['NEED', noInvoice],
    ['NONE', { ...noInvoice, invoiceRequired: false }],
    ['UNLINKED', { ...noInvoice, unlinkedCount: 1 }],
    ['UNLINKED', { ...noInvoice, invoiceRequired: false, unlinkedCount: 1 }],
    ['DONE', { invoiceRequired: false }],
  ])('%s', (expected, patch) => {
    expect(invoiceStatus({ ...base, ...patch })).toBe(expected);
  });
});

describe('checkCase', () => {
  it('đủ mọi thứ thì đạt cả 8 chỉ tiêu', () => {
    expect(states({})).toEqual({
      INVOICE: 'PASS',
      INVOICE_AMOUNT: 'PASS',
      CUSTOMER_PAID: 'PASS',
      INSURER_PAID: 'PASS',
      PAYABLE_PAID: 'PASS',
      STATEMENT: 'PASS',
      V1_V2: 'PASS',
      LINKED_V2: 'PASS',
    });
  });

  it('phải xuất mà chưa có hóa đơn thì không đạt, không so tiền hóa đơn', () => {
    expect(states(noInvoice)).toMatchObject({
      INVOICE: 'FAIL',
      INVOICE_AMOUNT: 'NA',
      LINKED_V2: 'NA',
    });
  });

  it('không yêu cầu hóa đơn thì không xét hóa đơn và sao kê', () => {
    expect(
      states({ ...noInvoice, invoiceRequired: false, receiptsWithLine: 0 }),
    ).toMatchObject({ INVOICE: 'NA', STATEMENT: 'NA' });
  });

  it('lệch tiền, còn nợ, thiếu sao kê, V1 khác V2, chưa gắn V2', () => {
    expect(
      states({
        invoiceTotal: 1_021_600,
        paid: 400_000,
        receivable: 600_000,
        insurer: debtSide(600_000, 0),
        receiptCount: 2,
        linksV2: { invoices: 1, receipts: 0 },
      }),
    ).toEqual({
      INVOICE: 'PASS',
      INVOICE_AMOUNT: 'FAIL',
      CUSTOMER_PAID: 'PASS',
      INSURER_PAID: 'FAIL',
      PAYABLE_PAID: 'PASS',
      STATEMENT: 'FAIL',
      V1_V2: 'FAIL',
      LINKED_V2: 'FAIL',
    });
  });

  it('phiếu loại khỏi công nợ thì không xét thu đủ; không có ở V1 thì không đạt', () => {
    expect(states({ excluded: true, v1: null })).toMatchObject({
      CUSTOMER_PAID: 'NA',
      V1_V2: 'FAIL',
    });
  });

  it('không có phần bảo hiểm thì không xét; trả dư vẫn đạt nhưng ghi số dư', () => {
    const checks = checkCase({
      ...base,
      insurer: debtSide(0, 0),
      payable: debtSide(200_000, 250_000),
    });
    const of = (id: string) => checks.find((c) => c.id === id)!;
    expect(of('INSURER_PAID').state).toBe('NA');
    expect(of('PAYABLE_PAID').state).toBe('PASS');
    expect(of('PAYABLE_PAID').detail).toContain('dư 50.000');
  });
});

describe('checkInvoice', () => {
  const run = (invoicePlate: string | null, invoiceTotal = 100_000) =>
    checkInvoice({
      invoicePlate,
      invoiceTotal,
      caseTotal: 100_000,
      casePlate: '51L00001',
    }).map((c) => c.state);

  it('so tiền và biển số', () => {
    expect(run('51L-000.01')).toEqual(['PASS', 'PASS']);
    expect(run('51L99999', 200_000)).toEqual(['FAIL', 'FAIL']);
    expect(run(null)).toEqual(['PASS', 'NA']);
  });
});

describe('checkReceipt', () => {
  const run = (
    line: { amount: number; usedAmount: number } | null,
    signals: string[] = [],
    isInternal = false,
  ) =>
    checkReceipt({
      amount: 100_000,
      casePlate: '51L00001',
      line: line && { ...line, isInternal },
      signals,
    }).map((c) => c.state);

  it('dòng riêng, dòng dùng chung, dòng bị dùng vượt', () => {
    expect(run({ amount: 100_000, usedAmount: 100_000 }, ['PLATE'])).toEqual([
      'PASS',
      'PASS',
      'PASS',
    ]);
    expect(run({ amount: 300_000, usedAmount: 300_000 })).toEqual([
      'PASS',
      'NA',
      'PASS',
    ]);
    expect(
      run({ amount: 100_000, usedAmount: 200_000 }, ['OTHER_PLATE'], true),
    ).toEqual(['FAIL', 'FAIL', 'FAIL']);
  });

  it('một phiếu dùng một phần dòng tiền thì không đạt; chưa gắn thì không xét', () => {
    expect(run({ amount: 300_000, usedAmount: 100_000 })[0]).toBe('FAIL');
    expect(run(null)).toEqual(['NA', 'NA', 'NA']);
  });
});
