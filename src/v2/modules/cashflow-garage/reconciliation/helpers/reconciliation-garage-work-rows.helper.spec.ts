import { workFixture } from '../testing/reconciliation-garage-work.fixtures';
import { calculateWork } from './reconciliation-garage-work-calc.helper';
import { buildWorkLines } from './reconciliation-garage-work-lines.helper';
import { buildWorkRows } from './reconciliation-garage-work-rows.helper';

const setup = (change?: (f: ReturnType<typeof workFixture>) => void) => {
  const fixture = workFixture();
  change?.(fixture);
  const { cases, sources } = fixture;
  const rows = buildWorkRows(cases, sources);
  const at = (debtId: string) => rows.filter((r) => r.debtId === debtId);
  const calc = (checks = { statement: true, invoice: true }) =>
    calculateWork(rows, cases, sources, checks);
  return { cases, sources, rows, at, calc };
};

describe('buildWorkRows', () => {
  it('mỗi khoản nợ một hạng mục; trả hai lần thì hai hàng, số phải thu chỉ ở hàng đầu', () => {
    const { at } = setup();
    expect(at('d1').map((r) => [r.voucherCode, r.amount])).toEqual([
      ['PT-1', 4_000_000],
      ['PT-2', null],
    ]);
    expect(at('d1')[0]).toMatchObject({
      statementCode: 'NH-1',
      invoiceCode: 'K26-1',
    });
  });

  it('phiếu chi trả nhiều phiếu dịch vụ: chỉ ghi phần của hạng mục', () => {
    const { at } = setup();
    expect(at('d3')[0]).toMatchObject({
      voucherCode: 'PC-1',
      voucherShare: 500_000,
    });
  });

  it('hóa đơn mới gắn phiếu: đầu vào về đúng người bán', () => {
    const { at } = setup();
    expect(at('d3')[0]).toMatchObject({
      invoiceCode: 'K26-9',
      note: 'Hóa đơn gắn phiếu, chưa cấn theo khoản',
    });
    expect(at('d4')[0].invoiceCode).toBeNull();
  });

  it('một hóa đơn gắn phiếu, chưa cấn khoản nào: lấp khách rồi tới bảo hiểm', () => {
    const { at, rows } = setup((f) => {
      f.sources.invoiceShares = [];
    });
    expect(at('d1')[0].invoiceCode).toBe('K26-1');
    expect(at('d2')[0].invoiceCode).toBe('K26-1');
    expect(rows.filter((r) => r.invoiceCode === 'K26-1')).toHaveLength(2);
  });

  it('phiếu dự thu nằm ở khoản bảo hiểm còn nợ, tính 0 đồng', () => {
    const { rows, at, calc } = setup();
    expect(at('d2')[0].voucherCode).toBe('PT-4');
    expect(calc().rows[rows.indexOf(at('d2')[0])]).toMatchObject({
      paid: 0,
      left: 6_000_000,
    });
  });

  it('phiếu chưa ghi công nợ hoặc đã hủy vẫn có một hàng, không có số phải thu', () => {
    const { rows } = setup();
    expect(rows.find((r) => r.caseId === 'c3')).toMatchObject({
      amount: null,
      note: 'Chưa ghi công nợ. Tổng tiền trên phiếu: 10.800.000',
    });
    expect(rows.find((r) => r.caseId === 'c4')?.note).toBe('Phiếu đã hủy');
  });
});

describe('calculateWork', () => {
  const verdicts = (s: ReturnType<typeof setup>, debtId: string) =>
    s.calc().rows[s.rows.indexOf(s.at(debtId)[0])].verdict;

  it('kết luận theo từng hạng mục', () => {
    const s = setup();
    expect(verdicts(s, 'd1')).toBe('Thiếu sao kê. ');
    expect(verdicts(s, 'd2')).toBe('Còn phải thu. Thiếu hóa đơn. ');
    expect(verdicts(s, 'd3')).toBe('Còn phải trả. Thiếu hóa đơn. ');
    // Vật tư kho và hoa hồng không đòi hóa đơn; phiếu không xuất hóa đơn không đòi gì.
    expect(verdicts(s, 'd4')).toBe('Còn phải trả. ');
    expect(verdicts(s, 'd5')).toBe('Còn phải trả. ');
    expect(verdicts(s, 'd6')).toBe('Thu dư. ');
  });

  it('không được xem hóa đơn, sao kê thì không báo thiếu', () => {
    const s = setup();
    const { rows } = s.calc({ statement: false, invoice: false });
    expect(rows.every((r) => !r.noStatement && !r.noInvoice)).toBe(true);
  });

  it('hóa đơn hủy, bị thay thế tính 0 đồng', () => {
    const s = setup((f) => {
      f.sources.invoices[0].state = 'Bị thay thế';
    });

    expect(s.calc().used.invoice.get('K26-1')?.amount).toBe(0);
  });

  it('đã dùng của phiếu thu chi là phần trong file', () => {
    expect(setup().calc().used.cash.get('PC-1')).toEqual({
      amount: 500_000,
      caseCode: 'PDV-1',
      outside: [],
    });
  });

  it('chứng từ đã dùng ở phiếu ngoài kỳ: cộng vào đã dùng, ghi phiếu trong kỳ trước', () => {
    const { cases, sources } = workFixture();
    sources.outside = {
      statement: new Map([
        ['NH-1', { amount: 400_000, cases: ['PDV-8'] }],
        ['NH-2', { amount: 1_000_000, cases: ['PDV-9'] }],
      ]),
      invoice: new Map([['K26-2', { amount: 0, cases: ['PDV-7'] }]]),
    };
    const rows = buildWorkRows(cases, sources);
    const lines = buildWorkLines({
      cases,
      rows,
      sources,
      access: { invoices: true, bank: true, cash: true },
    });
    const bank = (code: string) => lines.bank.find((l) => l.code === code);
    expect(bank('NH-1')).toMatchObject({
      used: 3_400_000,
      left: -400_000,
      usedBy: 'PDV-1, PDV-8',
      outsideUsed: 400_000,
    });
    expect(bank('NH-2')).toMatchObject({ left: 0, usedBy: 'PDV-9' });
    expect(bank('NH-3')).not.toHaveProperty('outsideUsed');
    expect(lines.out.find((l) => l.code === 'K26-2')).toMatchObject({
      used: 0,
      usedBy: 'PDV-7',
    });
  });
});
