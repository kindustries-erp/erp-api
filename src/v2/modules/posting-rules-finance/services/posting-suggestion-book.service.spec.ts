import type { DataSource } from 'typeorm';
import { ruleKey } from '@/v2/core/chart-of-accounts-core';
import type { PostingRule } from '@/v2/core/posting-flow-core';
import type { PostingRuleReaderService } from './posting-rule-reader.service';
import { PostingSuggestionBookService } from './posting-suggestion-book.service';

const rule: PostingRule = {
  id: 'r1',
  direction: 'IN',
  classificationCode: '*',
  lines: [
    {
      side: 'DEBIT',
      accountSource: 'FIXED',
      accountId: 'exp',
      amountBase: 'PRE_VAT',
    },
    {
      side: 'DEBIT',
      accountSource: 'FIXED',
      accountId: 'vat',
      amountBase: 'VAT',
    },
    {
      side: 'CREDIT',
      accountSource: 'MONEY',
      accountId: null,
      amountBase: 'TOTAL',
    },
  ],
};

describe('PostingSuggestionBookService', () => {
  it('gom dòng quy tắc thành Nợ, thuế, Có và nạp tài khoản một lượt', async () => {
    const find = jest
      .fn()
      .mockResolvedValue([
        { id: 'exp', accountCode: '642', accountName: 'CP' },
      ]);
    const dataSource = { manager: { getRepository: () => ({ find }) } };
    const reader = { rules: jest.fn().mockResolvedValue([rule]) };
    const service = new PostingSuggestionBookService(
      dataSource as unknown as DataSource,
      reader as unknown as PostingRuleReaderService,
    );
    const book = await service.load('INVOICE', ['money']);
    expect(book.rules.get(ruleKey('IN', '*'))).toMatchObject({
      debitAccountId: 'exp',
      vatAccountId: 'vat',
      creditAccountId: null,
    });
    expect(book.accounts.get('exp')).toMatchObject({ code: '642' });
    expect(find).toHaveBeenCalledTimes(1);
  });
});
