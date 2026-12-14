import { CashflowRuleQueryService } from './cashflow-rule-query.service';

describe('CashflowRuleQueryService', () => {
  it('chỉ đọc quy tắc phạm vi CASHFLOW', async () => {
    const rules = { findAndCount: jest.fn().mockResolvedValue([[], 0]) };
    const service = new CashflowRuleQueryService(rules as never, {} as never);
    const page = await service.findAll({});
    expect(rules.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scope: 'CASHFLOW', isDeleted: false },
      }),
    );
    expect(page.items).toEqual([]);
  });
});
