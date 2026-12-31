import {
  documentUse,
  isVinfastSeller,
  needsStatement,
  verdictLabels,
} from './reconciliation-document.rules';

describe('documentUse', () => {
  it.each([
    [{ counted: 100_000, used: 0, linked: false }, 'FREE'],
    [{ counted: 100_000, used: 0, linked: true }, 'PART'],
    [{ counted: 100_000, used: 60_000, linked: true }, 'PART'],
    [{ counted: 100_000, used: 99_999, linked: true }, 'USED'],
    [{ counted: 100_000, used: 100_002, linked: true }, 'EXCEED'],
    [{ counted: 0, used: 0, linked: true }, 'NONE'],
    // Dòng nội bộ hoặc hóa đơn hủy mà vẫn bị dùng thì phải lộ ra
    [{ counted: 0, used: 50_000, linked: true }, 'EXCEED'],
  ])('%o là %s', (input, expected) => {
    expect(documentUse(input)).toBe(expected);
  });
});

describe('needsStatement', () => {
  it('chuyển khoản và quẹt thẻ cần sao kê', () => {
    expect(needsStatement('Chuyển khoản')).toBe(true);
    expect(needsStatement('Thẻ tín dụng')).toBe(true);
  });
  it('tiền không qua tài khoản công ty thì không', () => {
    for (const m of ['Chuyển khoản khác', 'Khác', 'Tiền mặt', '']) {
      expect(needsStatement(m)).toBe(false);
    }
  });
});

it('tách kết luận nhiều phần, giữ kết luận một phần', () => {
  expect(verdictLabels('Còn phải thu. Thiếu sao kê. ')).toEqual([
    'Còn phải thu',
    'Thiếu sao kê',
  ]);
  expect(verdictLabels('Khớp')).toEqual(['Khớp']);
  expect(verdictLabels('')).toEqual([]);
});

it('nhận ra người bán VinFast kể cả viết cách', () => {
  expect(isVinfastSeller('CÔNG TY TNHH KD TM VÀ DV VinFast')).toBe(true);
  expect(isVinfastSeller('Cty Vin Fast')).toBe(true);
  expect(isVinfastSeller('CÔNG TY 5 CHÂU')).toBe(false);
});
