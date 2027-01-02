import {
  webInvoice,
  webSource,
} from '../testing/reconciliation-finance-web.fixtures';
import {
  buildFinanceSuggestions,
  plainName,
} from './reconciliation-finance-web-suggestions.rules';

const run = (
  sources: Parameters<typeof webSource>[0][],
  invoices: Parameters<typeof webInvoice>[0][],
) =>
  buildFinanceSuggestions({
    sources: sources.map(webSource),
    invoices: invoices.map(webInvoice),
    pairs: [],
  });
const M3 = { amount: 3_000_000 };

describe('buildFinanceSuggestions', () => {
  it('chỉ trùng số tiền thì cần xem, và phải gần ngày', () => {
    expect(run([M3], [{}])).toMatchObject([
      { reasons: ['AMOUNT'], strong: false },
    ]);
    expect(run([{ ...M3, date: '2026-12-31' }], [{}])).toEqual([]);
  });

  it.each([
    [{ description: 'Khach vi du mot tt' }, 'NAME'],
    [{ description: 'TT HD 1201' }, 'INVOICE_NO'],
    [{ partnerId: 'p1' }, 'PARTNER'],
  ])('thêm một dấu hiệu %j thì chắc', (source, reason) => {
    const [found] = run([{ ...M3, ...source }], [{ partnerId: 'p1' }]);
    expect(found.reasons).toContain(reason);
    expect(found.strong).toBe(true);
  });

  it('hai hóa đơn cùng khách cùng tiền thì không chắc', () => {
    const found = run(
      [{ ...M3, partnerId: 'p1' }],
      [{ partnerId: 'p1' }, { id: 'i2', invoiceNo: '1300', partnerId: 'p1' }],
    );
    expect(found.every((s) => !s.strong)).toBe(true);
  });

  it('hai khoản tiền cùng khớp một hóa đơn thì không chắc', () => {
    const found = run(
      [
        { ...M3, partnerId: 'p1' },
        { ...M3, id: 's2', partnerId: 'p1' },
      ],
      [{ partnerId: 'p1' }],
    );
    expect(found).toHaveLength(2);
    expect(found.every((s) => !s.strong)).toBe(true);
  });

  it('xa ngày mà không ghi số hóa đơn thì không chắc', () => {
    const late = { ...M3, date: '2026-12-31', partnerId: 'p1' };
    expect(run([late], [{ partnerId: 'p1' }])[0].strong).toBe(false);
    const named = { ...late, description: 'HD 1201' };
    expect(run([named], [{ partnerId: 'p1' }])[0].strong).toBe(true);
  });

  it('bỏ khoản vay, khoản không cần hóa đơn, sai chiều, hóa đơn hết dư hoặc chờ ghép', () => {
    expect(run([{ ...M3, loan: true }], [{}])).toEqual([]);
    expect(run([{ ...M3, purpose: 'INTERNAL_TRANSFER' }], [{}])).toEqual([]);
    expect(run([{ ...M3, direction: 'OUT' }], [{}])).toEqual([]);
    expect(run([M3], [{ open: 0 }])).toEqual([]);
    expect(run([M3], [{ usable: false }])).toEqual([]);
  });

  it('dòng tiền đã có hóa đơn thì không gợi ý nữa', () => {
    const pair = {
      sourceId: 's1',
      invoiceId: 'i9',
      amount: 1,
      note: null,
      garage: null,
    };
    expect(
      buildFinanceSuggestions({
        sources: [webSource(M3)],
        invoices: [webInvoice({})],
        pairs: [pair],
      }),
    ).toEqual([]);
  });

  it('tên so sánh bỏ dấu, loại hình công ty và chữ Greenway', () => {
    expect(plainName('Công ty TNHH Ví Dụ Đông (Greenway)')).toBe('VI DU DONG');
  });
});
