import { InvoiceRuleCommandService } from './invoice-rule-command.service';

describe('InvoiceRuleCommandService', () => {
  it('ghi quy tắc đúng phạm vi INVOICE', async () => {
    const rules = {
      create: jest.fn((row: object) => row),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn((row: object) => Promise.resolve(row)),
    };
    const accounts = { count: jest.fn().mockResolvedValue(1) };
    const query = {
      loadAccounts: jest.fn().mockResolvedValue(new Map()),
      toResponse: jest.fn((row: object) => row),
    };
    const service = new InvoiceRuleCommandService(
      rules as never,
      accounts as never,
      query as never,
    );
    await service.create({
      direction: 'IN',
      classificationCode: 'X',
      debitAccountId: 'a1',
    });
    expect(rules.save).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'INVOICE' }),
    );
  });
});
