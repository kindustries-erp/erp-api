import type { BaseAccountClassificationRuleEntity } from '../entities/base-account-classification-rule.entity';
import type { BaseChartOfAccountEntity } from '../entities/base-chart-of-account.entity';
import { ruleKey } from '../helpers/suggested-accounting.helper';
import { AbstractClassificationRuleQueryService } from './abstract-classification-rule-query.service';

class TestRuleQueryService extends AbstractClassificationRuleQueryService<
  BaseAccountClassificationRuleEntity,
  BaseChartOfAccountEntity
> {
  protected readonly scope = 'CASHFLOW' as const;
}

describe('AbstractClassificationRuleQueryService', () => {
  const rule = {
    direction: 'OUT',
    classificationCode: 'OPERATING:RENT',
    debitAccountId: 'a1',
    creditAccountId: null,
    vatAccountId: null,
  };
  const rules = {
    find: jest.fn().mockResolvedValue([rule]),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
  };
  const accounts = {
    find: jest
      .fn()
      .mockResolvedValue([
        { id: 'a1', accountCode: '6427', accountName: 'Thuê' },
      ]),
  };
  const service = new TestRuleQueryService(rules as never, accounts as never);

  it('sổ gợi ý chỉ nạp quy tắc đang bật của scope, kèm tài khoản tiền', async () => {
    const book = await service.loadSuggestionBook(['money', null]);
    expect(rules.find).toHaveBeenCalledWith({
      where: { scope: 'CASHFLOW', isDeleted: false, isActive: true },
    });
    expect(book.rules.get(ruleKey('OUT', 'OPERATING:RENT'))).toBe(rule);
    expect(book.accounts.get('a1')).toEqual({
      id: 'a1',
      code: '6427',
      name: 'Thuê',
    });
  });

  it('chặn trang quá lớn và thoát ký tự đại diện khi tìm', async () => {
    await service.findAll({ pageSize: 1000, search: 'A_%' });
    const [options] = rules.findAndCount.mock.calls[0] as [
      { take: number; where: { classificationCode: { value: string } } },
    ];
    expect(options.take).toBe(200);
    expect(options.where.classificationCode.value).toBe('%A\\_\\%%');
  });
});
