import { InvoiceRuleQueryService } from './invoice-rule-query.service';

describe('InvoiceRuleQueryService', () => {
  it('chỉ đọc quy tắc phạm vi INVOICE', async () => {
    const rules = { findAndCount: jest.fn().mockResolvedValue([[], 0]) };
    const service = new InvoiceRuleQueryService(rules as never, {} as never);
    const page = await service.findAll({});
    expect(rules.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scope: 'INVOICE', isDeleted: false },
      }),
    );
    expect(page.items).toEqual([]);
  });
});
