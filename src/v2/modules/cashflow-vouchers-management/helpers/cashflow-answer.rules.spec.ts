import {
  cashflowVerdictOf,
  type CashflowAnswerFacts,
} from './cashflow-answer.rules';

const facts = (over: Partial<CashflowAnswerFacts>): CashflowAnswerFacts => ({
  status: 'PAID',
  cashflowPurpose: 'CUSTOMER_PAYMENT',
  invoiceStatus: null,
  netoffStatus: 'NONE',
  linkedInvoices: [],
  ...over,
});
const LINKED = [{ invoiceId: 'i-1' }];

describe('cashflowVerdictOf', () => {
  it.each<[string, Partial<CashflowAnswerFacts>, string]>([
    ['đã hủy', { status: 'CANCELLED', netoffStatus: 'FULL' }, 'CANCELLED'],
    ['cấn đủ', { netoffStatus: 'FULL', linkedInvoices: LINKED }, 'NETTED_FULL'],
    [
      'cấn một phần dù khai không hóa đơn',
      { netoffStatus: 'PARTIAL', invoiceStatus: 'NONE' },
      'NETTED_PARTIAL',
    ],
    ['gắn, chưa cấn', { linkedInvoices: LINKED }, 'LINKED_NOT_NETTED'],
    ['khai không hóa đơn', { invoiceStatus: 'NONE' }, 'NO_INVOICE_NEEDED'],
    [
      'chuyển nội bộ',
      { cashflowPurpose: 'INTERNAL_TRANSFER' },
      'NO_INVOICE_NEEDED',
    ],
    ['chờ hóa đơn', { invoiceStatus: 'PENDING' }, 'INVOICE_PENDING'],
    ['khai có nhưng chưa gắn', { invoiceStatus: 'HAS' }, 'NOT_LINKED'],
    ['chưa khai', {}, 'NOT_LINKED'],
  ])('%s', (_name, over, verdict) => {
    expect(cashflowVerdictOf(facts(over))).toBe(verdict);
  });
});
