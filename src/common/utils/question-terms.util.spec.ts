import { parseQuestionTerms, type QuestionTerms } from './question-terms.util';

const EMPTY: QuestionTerms = {
  dates: [],
  amounts: [],
  numbers: [],
  invoiceNos: [],
  codes: [],
  texts: [],
};

describe('parseQuestionTerms', () => {
  it.each([
    '12.500.000',
    '12,500,000',
    '12 500 000',
    '12\u00a0500\u00a0000',
    '12\u202f500\u202f000',
    "12'500'000",
    '12’500’000',
    '12500000đ',
    '12500000 ₫',
    '12 500 000 VND',
    '12500000.00',
    '12500000,00',
    '12.500.000,00',
    '12,500,000.00',
    '+12.500.000',
    '-12 500 000',
    '12,5tr',
    '12.5 triệu',
    '-12,5tr',
    '12,5 triệu đồng',
    '12tr5',
    '12tr500',
    '12tr500k',
    '12 triệu 500',
    '12 triệu rưỡi',
    '12 triệu 500 nghìn',
    '12.500k',
  ])('%s là 12.500.000', (question) => {
    expect(parseQuestionTerms(question)).toEqual({
      ...EMPTY,
      amounts: [12_500_000],
    });
  });

  it.each([
    ['1tỷ2', 1_200_000_000],
    ['1 tỉ 2 triệu', 1_002_000_000],
    ['1 tỷ 200 triệu', 1_200_000_000],
    ['1 tỷ 200 triệu 500 nghìn', 1_200_500_000],
    ['2 tỷ rưỡi', 2_500_000_000],
    ['1tr05', 1_050_000],
    ['500 000', 500_000],
    ['500 000 đ', 500_000],
    ['750 500 đ', 750_500],
  ])('%s là %d', (question, amount) => {
    expect(parseQuestionTerms(question)).toEqual({
      ...EMPTY,
      amounts: [amount],
    });
  });

  it('dãy số trần giữ nguyên để thử cả tiền, số hóa đơn và mã', () => {
    expect(parseQuestionTerms('12500000')).toEqual({
      ...EMPTY,
      numbers: ['12500000'],
    });
  });

  it('đơn vị không giảm dần là hai số tiền', () => {
    expect(parseQuestionTerms('500k 2 triệu').amounts).toEqual([
      500_000, 2_000_000,
    ]);
  });

  it('dấu cách không gộp số điện thoại, ngày và hai số rời', () => {
    expect(parseQuestionTerms('0909 123 456').amounts).toEqual([]);
    expect(parseQuestionTerms('091 234 567').amounts).toEqual([]);
    expect(parseQuestionTerms('45 123').amounts).toEqual([]);
    expect(parseQuestionTerms('ngày 15/12 500.000')).toEqual({
      ...EMPTY,
      dates: [{ day: 15, month: 12, year: null }],
      amounts: [500_000],
    });
  });

  it('biển số có chữ K không thành số tiền', () => {
    for (const plate of ['51K-123.45', '51K-12345', '51K12345', '51K 123.45']) {
      expect(parseQuestionTerms(plate).amounts).toEqual([]);
    }
  });

  it('số tiền và tên trong cùng câu', () => {
    expect(parseQuestionTerms('Công ty Mẫu A chuyển 12 500 000')).toEqual({
      ...EMPTY,
      amounts: [12_500_000],
      texts: ['Công ty Mẫu A'],
    });
  });
});
