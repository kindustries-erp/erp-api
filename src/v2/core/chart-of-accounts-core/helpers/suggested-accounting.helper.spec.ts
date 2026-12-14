import {
  ruleKey,
  suggestAccounting,
  type SuggestionBook,
} from './suggested-accounting.helper';

const account = (id: string) => ({ id, code: id, name: id });

const book: SuggestionBook = {
  accounts: new Map(
    ['6427', '331', '1331', '131', '1121', 'T0003'].map((id) => [
      id,
      account(id),
    ]),
  ),
  rules: new Map(
    [
      ['IN', 'OPEX', '6427', '331', '1331'],
      ['IN', '*', 'T0003', '331', '1331'],
      ['IN', 'CF', null, '131', null],
      ['OUT', 'CF', '331', null, null],
    ].map(([direction, code, debit, credit, vat]) => [
      ruleKey(direction as 'IN' | 'OUT', code as string),
      {
        direction: direction as 'IN' | 'OUT',
        classificationCode: code as string,
        debitAccountId: debit,
        creditAccountId: credit,
        vatAccountId: vat,
      },
    ]),
  ),
};

describe('suggestAccounting', () => {
  it('lấy đúng quy tắc theo mã', () => {
    const result = suggestAccounting(book, {
      direction: 'IN',
      code: 'OPEX',
      useDefault: true,
    });
    expect(result).toMatchObject({
      debit: { code: '6427' },
      credit: { code: '331' },
      vat: { code: '1331' },
      isFallback: false,
    });
  });

  it('chưa phân loại thì dùng quy tắc mặc định khi được phép', () => {
    expect(
      suggestAccounting(book, {
        direction: 'IN',
        code: null,
        useDefault: true,
      }),
    ).toMatchObject({ debit: { code: 'T0003' }, isFallback: true });
    expect(suggestAccounting(book, { direction: 'IN', code: null })).toBeNull();
  });

  it('điền tài khoản tiền vào vế còn trống theo chiều thu chi', () => {
    const receipt = suggestAccounting(book, {
      direction: 'IN',
      code: 'CF',
      moneyAccountId: '1121',
    });
    expect(receipt).toMatchObject({
      debit: { code: '1121' },
      credit: { code: '131' },
    });
    const payment = suggestAccounting(book, {
      direction: 'OUT',
      code: 'CF',
      moneyAccountId: '1121',
    });
    expect(payment).toMatchObject({
      debit: { code: '331' },
      credit: { code: '1121' },
    });
  });
});
