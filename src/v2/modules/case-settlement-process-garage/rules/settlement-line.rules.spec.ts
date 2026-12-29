import {
  paymentBlockedReason,
  type SettlementLineInput,
  settlementTodo,
  statementBlockedReason,
} from './settlement-line.rules';

const line = (
  over: Partial<SettlementLineInput> = {},
): SettlementLineInput => ({
  kind: 'INVOICE',
  active: true,
  outstanding: 0,
  vouchers: [],
  needsInvoice: false,
  needsNetting: false,
  ...over,
});

describe('settlementTodo', () => {
  it.each([
    ['còn nợ', { outstanding: 5 }, ['PAY'], 'PAY'],
    [
      'còn nợ và thiếu hóa đơn vẫn chỉ một nút thu',
      { outstanding: 5, needsInvoice: true },
      ['PAY', 'INVOICE'],
      'PAY',
    ],
    [
      'đủ tiền, phiếu chưa gắn sao kê',
      { vouchers: [{ needsStatement: true }] },
      ['STATEMENT'],
      'COMPLETE',
    ],
    ['đủ tiền, thiếu hóa đơn', { needsInvoice: true }, ['INVOICE'], 'COMPLETE'],
    [
      'đủ tiền, sao kê, hóa đơn nhưng chưa cấn với nhau',
      { needsNetting: true },
      ['NETTING'],
      'COMPLETE',
    ],
    ['đủ hết', { vouchers: [{ needsStatement: false }] }, [], null],
    ['vật tư kho', { kind: 'STOCK' as const, outstanding: 9 }, [], null],
    ['lệch làm tròn 1 đồng', { outstanding: 1 }, [], null],
  ])('%s', (_name, over, todo, action) => {
    expect(settlementTodo(line(over))).toEqual({ todo, action });
  });
});

describe('paymentBlockedReason', () => {
  const debt = {
    partyType: 'CUSTOMER',
    partyKey: '',
    active: true,
    outstanding: 100,
  };
  it('chặn vượt số còn nợ, vật tư kho và khoản hết hiệu lực', () => {
    expect(paymentBlockedReason(debt, 100)).toBeNull();
    expect(paymentBlockedReason(debt, 101)).toContain('chỉ còn nợ 100');
    expect(
      paymentBlockedReason({ ...debt, partyType: 'SUPPLIER' }, 1),
    ).toContain('đơn mua');
    expect(
      paymentBlockedReason(
        { ...debt, partyType: 'SUPPLIER', partyKey: 'B' },
        1,
      ),
    ).toBeNull();
    expect(paymentBlockedReason({ ...debt, active: false }, 1)).toContain(
      'không còn hiệu lực',
    );
  });
});

describe('statementBlockedReason', () => {
  const base = { code: 'BNK-1', isInternal: false, legacyVoucherCode: null };
  it('chặn chuyển vốn nội bộ và dòng đã có phiếu V1', () => {
    expect(statementBlockedReason(base)).toBeNull();
    expect(statementBlockedReason({ ...base, isInternal: true })).toContain(
      'nội bộ',
    );
    expect(
      statementBlockedReason({ ...base, legacyVoucherCode: 'PT-1' }),
    ).toContain('PT-1');
  });
});
