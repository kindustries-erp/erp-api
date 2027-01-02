import { CashflowPurposeAccountService } from './cashflow-purpose-account.service';

const rule = (
  debitAccountId: string | null,
  creditAccountId: string | null,
) => ({
  debitAccountId,
  creditAccountId,
});

describe('CashflowPurposeAccountService', () => {
  const service = new CashflowPurposeAccountService({
    load: () =>
      Promise.resolve({
        rules: new Map([
          ['IN|FINANCING:LOAN', rule(null, 'a341')],
          ['OUT|FINANCING:LOAN', rule('a341', null)],
          ['OUT|OPERATING:SUPPLIER_PAYMENT', rule('a331', null)],
          // Sai chiều: chi trả nhà cung cấp không có chiều thu.
          ['IN|OPERATING:SUPPLIER_PAYMENT', rule(null, 'a331')],
        ]),
        accounts: new Map([
          ['a341', { id: 'a341', code: '341', name: 'Vay' }],
          ['a331', { id: 'a331', code: '331', name: 'Phải trả' }],
        ]),
      }),
  } as never);

  it('thu lấy vế Có, chi lấy vế Nợ; bỏ chiều không hợp lệ và mục đích chưa khai', async () => {
    expect(
      (await service.list()).map((r) => [
        r.purpose,
        r.direction,
        r.accountCode,
      ]),
    ).toEqual([
      ['SUPPLIER_PAYMENT', 'OUT', '331'],
      ['LOAN', 'IN', '341'],
      ['LOAN', 'OUT', '341'],
    ]);
  });
});
