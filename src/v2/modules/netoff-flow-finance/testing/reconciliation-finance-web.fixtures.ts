import type {
  FinanceWebData,
  FinanceWebInvoice,
  FinanceWebSource,
} from '../helpers/reconciliation-finance-web.types';

export const webSource = (
  over: Partial<FinanceWebSource>,
): FinanceWebSource => ({
  id: 's1',
  code: 'SK-1',
  date: '2026-08-03',
  description: '',
  counterparty: '',
  direction: 'IN',
  amount: 5_000_000,
  account: 'TK 1',
  partnerId: null,
  purpose: null,
  branchIds: [],
  note: null,
  loan: false,
  ...over,
});

export const webInvoice = (
  over: Partial<FinanceWebInvoice>,
): FinanceWebInvoice => ({
  id: 'i1',
  code: 'C26-1201',
  invoiceNo: '1201',
  date: '2026-08-02',
  direction: 'IN',
  party: 'KHÁCH VÍ DỤ MỘT',
  taxCode: '',
  partnerId: null,
  total: 3_000_000,
  open: 3_000_000,
  elsewhere: 0,
  usable: true,
  purposeId: null,
  note: null,
  ...over,
});

/** Một khoản 5 triệu cho hai hóa đơn 3 và 2 triệu; một khoản do phiếu garage tạo. */
export const webData = (
  over: Partial<FinanceWebData> = {},
): FinanceWebData => ({
  at: '2026-08-31T00:00:00.000Z',
  documents: { from: '2025-10-01', to: '2026-12-31' },
  sources: [
    webSource({}),
    webSource({ id: 's2', code: 'SK-2', amount: 3_780_000 }),
    webSource({ id: 's3', code: 'SK-3', direction: 'OUT', amount: 700_000 }),
  ],
  invoices: [
    webInvoice({}),
    webInvoice({ id: 'i2', invoiceNo: '1202', total: 2e6, open: 2e6 }),
    webInvoice({ id: 'i3', invoiceNo: '1210', total: 3_780_000, open: 0 }),
  ],
  pairs: [
    {
      sourceId: 's2',
      invoiceId: 'i3',
      amount: 3_780_000,
      note: null,
      garage: { caseId: 'k1', caseCode: 'GR-1' },
    },
  ],
  suggestions: [],
  partners: [{ id: 'p1', label: 'Khách 1' }],
  branches: [{ id: 'b1', label: 'Chi nhánh 1' }],
  ...over,
});
