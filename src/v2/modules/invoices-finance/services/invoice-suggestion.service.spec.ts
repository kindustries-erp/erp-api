import { ruleKey } from '@/v2/core/chart-of-accounts-core';
import { InvoiceSuggestionService } from './invoice-suggestion.service';

describe('InvoiceSuggestionService', () => {
  const account = (id: string) => ({ id, code: id, name: id });
  const rule = (classificationCode: string, debitAccountId: string) => [
    ruleKey('IN', classificationCode),
    {
      direction: 'IN' as const,
      classificationCode,
      debitAccountId,
      creditAccountId: '331',
      vatAccountId: '1331',
    },
  ];
  const book = {
    rules: new Map([rule('OPEX_ADMIN', '6422'), rule('*', 'T0003')] as never),
    accounts: new Map(
      ['6422', 'T0003', '331', '1331'].map((id) => [id, account(id)]),
    ),
  };
  let rules: { loadSuggestionBook: jest.Mock };
  let dataSource: { query: jest.Mock };
  let service: InvoiceSuggestionService;

  beforeEach(() => {
    rules = { loadSuggestionBook: jest.fn().mockResolvedValue(book) };
    dataSource = {
      query: jest.fn().mockResolvedValue([{ id: 'c1', code: 'OPEX_ADMIN' }]),
    };
    service = new InvoiceSuggestionService(rules as never, dataSource as never);
  });

  it('khớp theo mã phân loại, không phân loại thì dùng quy tắc mặc định', async () => {
    const result = await service.suggestFor([
      { id: 'i1', direction: 'IN', categoryId: 'c1' },
      { id: 'i2', direction: 'IN', categoryId: null },
      { id: 'i3', direction: 'OUT', categoryId: null },
    ]);
    expect(result.get('i1')).toMatchObject({
      debit: { code: '6422' },
      isFallback: false,
    });
    expect(result.get('i2')).toMatchObject({
      debit: { code: 'T0003' },
      isFallback: true,
    });
    expect(result.get('i3')).toBeNull();
    expect(dataSource.query).toHaveBeenCalledTimes(1);
  });

  it('trang rỗng không truy vấn', async () => {
    await expect(service.suggestFor([])).resolves.toEqual(new Map());
    expect(rules.loadSuggestionBook).not.toHaveBeenCalled();
  });
});
