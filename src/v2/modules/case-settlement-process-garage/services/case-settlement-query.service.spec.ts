import { CASE_DEBTS_SQL } from '@/v2/modules/debt-invoices-garage/helpers/debt-invoices.sql';

import {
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
    { findOwned: jest.fn(() => Promise.resolve()) } as never,
    {
      forCase: () =>
        Promise.resolve({
          lines: [line(over.line)],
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
  return { service, candidates };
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
