import {
  matchDocuments,
  type MatchInput,
} from './reconciliation-highlight.rules';

const base: MatchInput = {
  case: {
    code: 'GR-PDV2607-0018-Copy1',
    plate: '51D-932.69',
    customer: 'Công ty TNHH Ánh Dương Việt',
    insurer: null,
    total: 3000000,
    customerDue: 1000000,
    insurerDue: 2000000,
  },
  receipt: { amount: 1000000, text: null },
  bank: { amount: 1000000, sender: null, description: null },
  invoices: [],
};
const bank = (description: string, sender: string | null = null) =>
  matchDocuments({ ...base, bank: { amount: 1000000, sender, description } });
const marks = (r: ReturnType<typeof bank>, text: string) =>
  r
    .segments(text)
    .filter((s) => s.kind)
    .map((s) => [s.kind, s.text, ...(s.differ ? ['differ'] : [])]);
const invoice = {
  no: '00001236',
  amount: 1000000,
  plate: null,
  buyer: null,
  description: null,
};

describe('matchDocuments', () => {
  it('tô biển số viết cách quãng, giữ nguyên chữ gốc', () => {
    const text = 'DBV 1481 51D 932 69 -CTLNHIDI';
    expect(marks(bank(text), text)).toEqual([['PLATE', '51D 932 69']]);
  });

  it('biển số khác phiếu thì báo lệch, không báo trùng', () => {
    const text = 'BH xe 51D - 93296 FT';
    const r = bank(text);
    expect(marks(r, text)).toEqual([['PLATE', '51D - 93296', 'differ']]);
    expect(r.differ).toEqual([{ kind: 'PLATE', sources: ['BANK'] }]);
  });

  it('nội dung có cả biển số phiếu và biển số khác thì không báo lệch', () => {
    const text = 'xe 51D93269 va 51H12345';
    const r = bank(text);
    expect(marks(r, text)).toEqual([['PLATE', '51D93269']]);
    expect(r.differ).toEqual([]);
  });

  it('mã phiếu -Copy so theo mã gốc, viết liền không bị che như số tài khoản', () => {
    const text = 'CK GRPDV26070018 tu 0123456789';
    expect(bank(text).segments(text)).toEqual([
      { text: 'CK ' },
      { text: 'GRPDV26070018', kind: 'CODE' },
      { text: ' tu …6789' },
    ]);
  });

  it('dãy số dài dính vào chỗ tô vẫn che phần còn lại', () => {
    const text = 'A 51D9326912345678';
    const shown = bank(text)
      .segments(text)
      .map((s) => s.text)
      .join('');
    expect(shown).toBe('A 51D93269…');
  });

  it('tên khớp khi bỏ dấu và có chữ loại hình công ty', () => {
    const text = 'CTY TNHH ANH DUONG VIET thanh toan';
    expect(marks(bank(text), text)).toEqual([['NAME', 'ANH DUONG VIET']]);
  });

  it('tên người mua không tự khớp với chính hóa đơn', () => {
    const r = matchDocuments({
      ...base,
      bank: undefined,
      invoices: [{ ...invoice, buyer: 'Bảo hiểm Sao Mai' }],
    });
    expect(marks(r, 'Bảo hiểm Sao Mai')).toEqual([]);
    expect(r.missing).toContain('NAME');
  });

  it('tên bảo hiểm phải có ở cả sao kê và hóa đơn', () => {
    const run = (sender: string) =>
      matchDocuments({
        ...base,
        case: { ...base.case, insurer: 'Bảo hiểm Sao Mai' },
        bank: { amount: 1000000, sender, description: null },
        invoices: [{ ...invoice, buyer: 'Bảo hiểm Sao Mai' }],
      });
    expect(marks(run('NGUYEN VAN A'), 'Bảo hiểm Sao Mai')).toEqual([]);
    expect(marks(run('CTY BAO HIEM SAO MAI'), 'Bảo hiểm Sao Mai')).toEqual([
      ['NAME', 'Bảo hiểm Sao Mai'],
    ]);
  });

  it('số hóa đơn: cần đúng tiền hoặc có chữ hd đứng trước', () => {
    const run = (amount: number, description: string) =>
      matchDocuments({
        ...base,
        bank: { amount: 1000000, sender: null, description },
        invoices: [{ ...invoice, amount }],
      }).invoiceNoMatched('00001236');
    expect(run(1000000, 'thanh toan 1236')).toBe(true);
    expect(run(500000, 'thanh toan 1236')).toBe(false);
    expect(run(500000, 'thanh toan HD so 1236')).toBe(true);
    expect(run(1000000, 'thanh toan 12367')).toBe(false);
  });

  it('phiếu thu một phần: tiền sao kê theo phiếu thu, tiền hóa đơn theo phải thu', () => {
    const r = matchDocuments({
      ...base,
      receipt: { amount: 400000, text: null },
      bank: { amount: 400000, sender: null, description: null },
      invoices: [invoice],
    });
    expect(r.amountKind('BANK', 400000)).toBe('AMOUNT');
    expect(r.amountKind('RECEIPT', 400000)).toBe('AMOUNT');
    expect(r.amountKind('INVOICE', 1000000)).toBe('DUE');
    expect(r.amountKind('CASE', 1000000)).toBe('DUE');
    expect(r.amountKind('CASE', 3000000)).toBeUndefined();
  });

  it('một phiếu thu trả nhiều hóa đơn: tổng bằng nhau thì tô cả các hóa đơn', () => {
    const r = matchDocuments({
      ...base,
      invoices: [
        { ...invoice, amount: 300000 },
        { ...invoice, no: '1300', amount: 700000 },
      ],
    });
    expect(r.amountKind('INVOICE', 300000)).toBe('AMOUNT');
  });

  it('dòng sao kê lớn hơn phiếu thu thì không tô tiền sao kê', () => {
    const r = matchDocuments({
      ...base,
      bank: { amount: 5000000, sender: null, description: null },
    });
    expect(r.amountKind('BANK', 5000000)).toBeUndefined();
    expect(r.amountKind('CASE', 1000000)).toBe('AMOUNT');
  });

  it('không có gì trùng thì liệt kê đủ loại không thấy', () => {
    const r = matchDocuments({
      ...base,
      receipt: { amount: 123456, text: null },
      bank: { amount: 999, sender: null, description: 'chuyen tien' },
    });
    expect(r.same).toEqual([]);
    expect(r.missing).toEqual(['PLATE', 'CODE', 'AMOUNT', 'NAME']);
  });
});
