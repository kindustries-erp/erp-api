import { ruleKey } from '@/v2/core/chart-of-accounts-core';
import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import { CashflowSuggestionService } from './cashflow-suggestion.service';

describe('CashflowSuggestionService', () => {
  const account = (id: string) => ({ id, code: id, name: id });
  const book = {
    rules: new Map([
      [
        ruleKey('OUT', 'OPERATING:RENT'),
        {
          direction: 'OUT' as const,
          classificationCode: 'OPERATING:RENT',
          debitAccountId: '6427',
          creditAccountId: null,
          vatAccountId: null,
        },
      ],
    ]),
    accounts: new Map(['6427', '1121'].map((id) => [id, account(id)])),
  };
  const row = {
    bankAccountId: 'bank-1',
    cashBookId: null,
    creditAmount: 0,
    cashflowClassification: 'OPERATING',
    cashflowPurpose: 'RENT',
  };
  let rules: { loadSuggestionBook: jest.Mock };
  let service: CashflowSuggestionService;

  beforeEach(() => {
    rules = { loadSuggestionBook: jest.fn().mockResolvedValue(book) };
    const dataSource = {
      query: jest.fn().mockResolvedValue([{ id: 'bank-1', accountId: '1121' }]),
    };
    service = new CashflowSuggestionService(
      rules as never,
      dataSource as never,
    );
  });

  it('vế đối ứng lấy từ quy tắc, vế tiền lấy từ tài khoản ngân hàng', async () => {
    const [out] = await service.attach([row as CashflowManagementRow]);
    expect(out.suggestedAccounting).toMatchObject({
      debit: { code: '6427' },
      credit: { code: '1121' },
    });
    expect(rules.loadSuggestionBook).toHaveBeenCalledWith(['1121']);
  });

  it('chưa phân loại hoặc chiều không có quy tắc thì trả null', async () => {
    const out = await service.attach([
      { ...row, cashflowPurpose: null } as CashflowManagementRow,
      { ...row, creditAmount: 100 } as CashflowManagementRow,
    ]);
    expect(out.map((r) => r.suggestedAccounting)).toEqual([null, null]);
  });
});
