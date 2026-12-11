import {
  descriptionMentionsInvoice,
  rankInvoiceSuggestions,
  scoreInvoiceSuggestion,
  type SuggestionCandidate,
  type SuggestionVoucher,
} from './cashflow-invoice-link-scorer.helper';

const voucher: SuggestionVoucher = {
  id: 'v1',
  voucherCode: 'BNK-20261210-0001',
  direction: 'IN',
  amount: 1_000_000,
  transDate: '2026-12-10',
  partnerId: 'p1',
  branchIds: [],
  description: 'KH THANH TOAN HD 0001234 XE 51A',
};

const cand = (
  over: Partial<SuggestionCandidate> = {},
): SuggestionCandidate => ({
  id: 'i1',
  code: 'C26TAA/1234',
  invoiceNo: '0001234',
  direction: 'IN',
  amount: 1_000_000,
  issueDate: '2026-12-09',
  partnerId: 'p1',
  blockedReason: null,
  ...over,
});

describe('descriptionMentionsInvoice', () => {
  it('khớp số HĐ đứng riêng, bỏ số 0 đầu', () => {
    expect(descriptionMentionsInvoice('TT HD 1234', '0001234')).toBe(true);
    expect(descriptionMentionsInvoice('TT HD 0001234.', '1234')).toBe(true);
  });

  it('không khớp khi là một phần số khác hoặc số quá ngắn', () => {
    expect(descriptionMentionsInvoice('TT 51234 ', '1234')).toBe(false);
    expect(descriptionMentionsInvoice('TT 12', '12')).toBe(false);
    expect(descriptionMentionsInvoice(null, '1234')).toBe(false);
  });
});

describe('scoreInvoiceSuggestion', () => {
  it('đủ tiêu chí: HIGH, đủ lý do', () => {
    const s = scoreInvoiceSuggestion(voucher, cand());
    expect(s?.grade).toBe('HIGH');
    expect(s?.reasons).toEqual([
      'AMOUNT_EXACT',
      'PARTNER',
      'INVOICE_NO_IN_DESCRIPTION',
      'DATE_NEAR',
    ]);
    expect(s?.score).toBe(135);
    expect(s?.amountDiff).toBe(0);
    expect(s?.dayGap).toBe(1);
  });

  it('loại hóa đơn sai chiều tiền hoặc bị chặn', () => {
    expect(
      scoreInvoiceSuggestion(voucher, cand({ direction: 'OUT' })),
    ).toBeNull();
    expect(
      scoreInvoiceSuggestion(voucher, cand({ blockedReason: 'đã hủy' })),
    ).toBeNull();
  });

  it('chỉ gần ngày mà không khớp tiền/đối tác/số HĐ: loại', () => {
    expect(
      scoreInvoiceSuggestion(
        { ...voucher, description: null },
        cand({ amount: 5_000_000, partnerId: 'p2' }),
      ),
    ).toBeNull();
  });

  it('phân hạng tiền: lệch ≤ 1% NEAR, ≤ 5% CLOSE', () => {
    const base = { ...voucher, partnerId: null, description: null };
    const near = scoreInvoiceSuggestion(base, cand({ amount: 1_008_000 }));
    const close = scoreInvoiceSuggestion(base, cand({ amount: 1_040_000 }));
    expect(near?.reasons[0]).toBe('AMOUNT_NEAR');
    expect(near?.amountDiff).toBe(-8000);
    expect(close?.reasons[0]).toBe('AMOUNT_CLOSE');
    expect(close?.grade).toBe('LOW');
  });

  it('ngày cách 10 ngày: DATE_CLOSE (+8)', () => {
    const s = scoreInvoiceSuggestion(
      { ...voucher, partnerId: null, description: null },
      cand({ issueDate: '2026-11-30' }),
    );
    expect(s?.reasons).toEqual(['AMOUNT_EXACT', 'DATE_CLOSE']);
    expect(s?.score).toBe(58);
    expect(s?.grade).toBe('MEDIUM');
  });
});

describe('rankInvoiceSuggestions', () => {
  it('xếp theo điểm, cùng điểm thì ngày gần hơn, cắt theo limit', () => {
    const out = rankInvoiceSuggestions(
      { ...voucher, description: null },
      [
        cand({ id: 'far', code: 'B', issueDate: '2026-11-20' }),
        cand({ id: 'near', code: 'A', issueDate: '2026-12-10' }),
        cand({ id: 'x', code: 'C', amount: 9, partnerId: 'p9' }),
        cand({ id: 'mid', code: 'D', issueDate: '2026-12-01' }),
      ],
      2,
    );
    expect(out.map((s) => s.candidate.id)).toEqual(['near', 'mid']);
  });
});
