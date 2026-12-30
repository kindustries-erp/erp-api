import {
  hasQuestionTerms,
  parseCashflowQuestion,
  type CashflowQuestionTerms,
} from './cashflow-question.rules';

const EMPTY: CashflowQuestionTerms = {
  dates: [],
  amounts: [],
  numbers: [],
  invoiceNos: [],
  codes: [],
  texts: [],
};
const parsed = (question: string) => parseCashflowQuestion(question);

describe('parseCashflowQuestion', () => {
  it.each([
    ['1.500.000', 1_500_000],
    ['1,500,000', 1_500_000],
    ['-1.500.000 đ', 1_500_000],
    ['1.500.000,00', 1_500_000],
    ['500000vnd', 500_000],
    ['12,5 triệu', 12_500_000],
    ['12.5tr', 12_500_000],
    ['1.500 triệu', 1_500_000_000],
    ['2 tỷ', 2_000_000_000],
    ['300k', 300_000],
  ])('số tiền %s', (question, amount) => {
    expect(parsed(question)).toEqual({ ...EMPTY, amounts: [amount] });
  });

  it('dãy số trần chưa biết là tiền hay số hóa đơn', () => {
    expect(parsed('1500000')).toEqual({ ...EMPTY, numbers: ['1500000'] });
  });

  it('ngày có hoặc không có năm; ngày sai không nhận', () => {
    expect(parsed('ngày 15/12').dates).toEqual([
      { day: 15, month: 12, year: null },
    ]);
    expect(parsed('15/12/2026').dates[0].year).toBe(2026);
    expect(parsed('15-12-26').dates[0].year).toBe(2026);
    expect(parsed('2026-12-15').dates).toEqual([
      { day: 15, month: 12, year: 2026 },
    ]);
    expect(parsed('45/13').dates).toEqual([]);
  });

  it('câu mẫu: số tiền và ngày, không sinh chữ thừa', () => {
    expect(parsed('Khoản 12.500.000 ngày 15/12 đã gắn hóa đơn chưa?')).toEqual({
      ...EMPTY,
      amounts: [12_500_000],
      dates: [{ day: 15, month: 12, year: null }],
    });
  });

  it('mã giao dịch và số hóa đơn kèm ký hiệu giữ nguyên, không tách thành ngày hay số', () => {
    expect(parsed('BNK-20261215-0123')).toEqual({
      ...EMPTY,
      codes: ['BNK-20261215-0123'],
    });
    expect(parsed('Hóa đơn C26T-45')).toEqual({ ...EMPTY, codes: ['C26T-45'] });
    expect(parsed('FT26038012345678').codes).toEqual(['FT26038012345678']);
  });

  it('số sau chữ hóa đơn là số hóa đơn, trừ khi là số tiền', () => {
    expect(parsed('hóa đơn số 45')).toEqual({ ...EMPTY, invoiceNos: ['45'] });
    expect(parsed('hóa đơn 1.500.000').amounts).toEqual([1_500_000]);
    expect(parsed('hóa đơn 15 triệu')).toEqual({
      ...EMPTY,
      amounts: [15_000_000],
    });
  });

  it.each([
    ['Nguyễn Thị Hoa đã gắn hóa đơn chưa?', 'Nguyễn Thị Hoa'],
    ['Khoản của anh Trần Văn Thu', 'Trần Văn Thu'],
    ['dòng tiền từ công ty Mẫu A', 'công ty Mẫu A'],
    ['cong ty mau a', 'cong ty mau a'],
    ['"tiền thu"', 'tiền thu'],
  ])('tên trong "%s"', (question, text) => {
    expect(parsed(question)).toEqual({ ...EMPTY, texts: [text] });
  });

  it('tên và số tiền trong cùng câu', () => {
    expect(parsed('Công ty Mẫu A chuyển 500.000')).toEqual({
      ...EMPTY,
      amounts: [500_000],
      texts: ['Công ty Mẫu A'],
    });
  });

  it('câu không có gì để tìm', () => {
    expect(hasQuestionTerms(parsed('dòng tiền này đã gắn hóa đơn chưa?'))).toBe(
      false,
    );
    expect(hasQuestionTerms(parsed('???'))).toBe(false);
  });
});
