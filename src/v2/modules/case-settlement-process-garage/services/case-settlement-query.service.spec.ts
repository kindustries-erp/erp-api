import { CASE_DEBTS_SQL } from '@/v2/modules/debt-invoices-garage/helpers/debt-invoices.sql';

import {
  CASE_LINE_INVOICES_SQL,
  CASE_OTHER_VOUCHERS_SQL,
  CASE_OUT_INVOICES_SQL,
  CASE_SETTLEMENT_VOUCHERS_SQL,
  SETTLEMENT_DEBT_SQL,
  SETTLEMENT_STATEMENTS_SQL,
  SETTLEMENT_VOUCHER_AMOUNT_SQL,
} from '../helpers/case-settlement.sql';
import { CaseSettlementQueryService } from './case-settlement-query.service';

const caller = { userId: 'u', branchId: undefined, strictBranchId: undefined };
const line = (over: object = {}) => ({
  debtId: 'K',
  direction: 'RECEIVABLE',
  partyType: 'CUSTOMER',
  partyName: 'Khách',
  originalAmount: 100,
  settledAmount: 100,
  status: 'MISSING',
  invoicedAmount: 0,
  missingAmount: 100,
  canAllocate: true,
  reviewReasons: [],
  allocations: [],
  crossStatements: [],
  ...over,
});
const voucher = (over: object = {}) => ({
  debtId: 'K',
  id: 'v',
  code: 'PT-1',
  date: '2026-07-01',
  paymentMethod: 'Chuyển khoản',
  voucherAmount: 100,
  amount: 100,
  otherDebts: 0,
  lineId: null,
  lineCode: null,
  lineSource: null,
  lineDate: null,
  ...over,
});

function setup(
  over: {
    line?: object;
    vouchers?: object[];
    others?: object[];
    lineInvoices?: object[];
    noDebt?: boolean;
    view?: object;
    legacy?: string;
  } = {},
) {
  const query = jest.fn((sql: string) =>
    Promise.resolve(
      {
        [CASE_DEBTS_SQL]: [
          { id: 'K', partyType: 'CUSTOMER', partyKey: '', active: true },
        ],
        [CASE_SETTLEMENT_VOUCHERS_SQL]: over.vouchers ?? [],
        [CASE_OTHER_VOUCHERS_SQL]: over.others ?? [],
        [CASE_LINE_INVOICES_SQL]: over.lineInvoices ?? [],
        [CASE_OUT_INVOICES_SQL]: [{ id: 'I1', code: 'HD-1', amount: 50 }],
        [SETTLEMENT_DEBT_SQL]: [
          { id: 'K', caseId: 'c', direction: 'RECEIVABLE', outstanding: 100 },
        ],
        [SETTLEMENT_VOUCHER_AMOUNT_SQL]: [{ amount: 70 }],
        [SETTLEMENT_STATEMENTS_SQL]: [
          {
            id: 'L1',
            code: 'L1',
            isInternal: false,
            legacyVoucherCode: over.legacy ?? null,
          },
        ],
      }[sql] ?? [],
    ),
  );
  const candidates = {
    draftCandidates: jest.fn(() =>
      Promise.resolve({
        items: [
          { id: 'L1', remainingAmount: 100, isMatch: false, selectable: false },
          { id: 'L2', remainingAmount: 40, isMatch: false, selectable: false },
          { id: 'L3', remainingAmount: 0, isMatch: false, selectable: false },
        ],
        pagination: {},
      }),
    ),
    candidates: jest.fn(() =>
      Promise.resolve({
        items: [
          { id: 'L1', remainingAmount: 100, isMatch: true, selectable: true },
          { id: 'L4', remainingAmount: 70, isMatch: false, selectable: true },
        ],
        pagination: {},
      }),
    ),
  };
  const service = new CaseSettlementQueryService(
    { manager: { query } } as never,
    {
      findOwned: jest.fn(() =>
        Promise.resolve({
          customerReceivableAmount: '50.00',
          insurerReceivableAmount: null,
          quoteDetail: { hasVatInvoice: true },
        }),
      ),
    } as never,
    {
      forCase: () =>
        Promise.resolve({
          lines: over.noDebt ? [] : [line(over.line)],
          suggestions: [],
          needsOutInvoice: false,
        }),
    } as never,
    candidates as never,
    {
      view: () =>
        Promise.resolve({
          vouchers: true,
          invoices: true,
          sources: ['BANK'],
          permissions: {},
          ...over.view,
        }),
    } as never,
  );
  return { service, candidates, query };
}

describe('CaseSettlementQueryService', () => {
  it('phiếu chuyển khoản chưa gắn sao kê, khoản thiếu hóa đơn: nút Bổ sung', async () => {
    const { service } = setup({ vouchers: [voucher()] });
    const { lines } = await service.forCase(caller, 'c');
    expect(lines[0]).toMatchObject({
      outstanding: 0,
      todo: ['STATEMENT', 'INVOICE'],
      action: 'COMPLETE',
    });
  });

  it('phiếu không xuất hóa đơn, thu tiền mặt: đã xong', async () => {
    const { service } = setup({
      line: { status: 'NOT_ISSUED' },
      vouchers: [voucher({ paymentMethod: 'Tiền mặt' })],
    });
    const { lines } = await service.forCase(caller, 'c');
    expect(lines[0]).toMatchObject({ todo: [], action: null });
  });

  it('thiếu quyền nguồn sao kê: chỉ biết là đã gắn; thiếu quyền thu chi: không thấy phiếu', async () => {
    const linked = voucher({
      lineId: 'L',
      lineCode: 'QUY',
      lineSource: 'CASH',
    });
    const hidden = await setup({ vouchers: [linked] }).service.forCase(
      caller,
      'c',
    );
    expect(hidden.lines[0].vouchers[0]).toMatchObject({
      statement: null,
      statementHidden: true,
      needsStatement: false,
    });
    const none = await setup({
      vouchers: [linked],
      view: { vouchers: false },
    }).service.forCase(caller, 'c');
    expect(none.lines[0].vouchers).toEqual([]);
  });

  const other = (over: object = {}) =>
    voucher({
      debtId: undefined,
      voucherType: 'RECEIPT',
      status: 'PAID',
      payerType: 'KH',
      partnerName: 'Khách',
      content: '1. KH thanh toán',
      otherAmount: 0,
      otherNote: null,
      lineId: 'L',
      lineCode: 'BNK-1',
      lineSource: 'BANK',
      ...over,
    });
  const lineInvoices = [
    { lineId: 'L', id: 'I1', code: 'HD-1', amount: 100, inCase: true },
    { lineId: 'M', id: 'I2', code: 'HD-2', amount: 10, inCase: true },
  ];

  it('phiếu không có khoản nợ: vẫn trả phiếu thu kèm sao kê, hóa đơn và số phải thu để đối chiếu', async () => {
    const result = await setup({
      noDebt: true,
      others: [other()],
      lineInvoices,
    }).service.forCase(caller, 'c');
    expect(result.otherVouchers).toEqual([
      expect.objectContaining({
        amount: 100,
        payerType: 'KH',
        statement: { id: 'L', code: 'BNK-1', date: null, source: 'BANK' },
        invoices: [{ id: 'I1', code: 'HD-1', amount: 100, inCase: true }],
      }),
    ]);
    expect(result.reference).toEqual({
      customer: 50,
      insurer: null,
      issuesInvoice: true,
      invoices: [{ id: 'I1', code: 'HD-1', amount: 50 }],
    });
  });

  it('phiếu có khoản phải thu: hóa đơn theo từng phiếu thu, không có số đối chiếu', async () => {
    const result = await setup({
      vouchers: [voucher({ lineId: 'L', lineSource: 'BANK' })],
      lineInvoices,
    }).service.forCase(caller, 'c');
    expect(result.lines[0].vouchers[0].invoices.map((i) => i.code)).toEqual([
      'HD-1',
    ]);
    expect(result.reference).toBeNull();
  });

  it('thiếu quyền hóa đơn: không đọc hóa đơn; thiếu quyền thu chi: không trả phiếu ngoài khoản', async () => {
    const blind = setup({
      noDebt: true,
      others: [other()],
      lineInvoices,
      view: { invoices: false },
    });
    const result = await blind.service.forCase(caller, 'c');
    expect(result.canViewInvoices).toBe(false);
    expect(result.otherVouchers[0].invoices).toEqual([]);
    expect(result.reference?.invoices).toEqual([]);
    const read = blind.query.mock.calls.map(([sql]) => sql);
    expect(read).not.toContain(CASE_LINE_INVOICES_SQL);
    expect(read).not.toContain(CASE_OUT_INVOICES_SQL);

    const none = await setup({
      noDebt: true,
      others: [other()],
      view: { vouchers: false },
    }).service.forCase(caller, 'c');
    expect(none.otherVouchers).toEqual([]);
  });

  it('gợi ý sao kê: khớp số còn nợ; còn tiền là chọn được; dòng đã có phiếu V1 thì chặn', async () => {
    const pick = async (legacy?: string) =>
      (
        await setup({ legacy }).service.statementCandidates(
          caller,
          'K',
          {} as never,
        )
      ).items.map((i) => [i.id, i.isMatch, i.selectable]);
    expect(await pick()).toEqual([
      ['L1', true, true],
      ['L2', false, true],
      ['L3', false, false],
    ]);
    expect((await pick('PT-9'))[0]).toEqual(['L1', false, false]);
  });

  it('gợi ý sao kê cho phiếu đã có: khớp tiền của phiếu, không phải số còn nợ', async () => {
    const { items } = await setup({}).service.statementCandidates(caller, 'K', {
      voucherId: 'V',
    } as never);
    expect(items.map((i) => [i.id, i.isMatch])).toEqual([
      ['L1', false],
      ['L4', true],
    ]);
  });
});
