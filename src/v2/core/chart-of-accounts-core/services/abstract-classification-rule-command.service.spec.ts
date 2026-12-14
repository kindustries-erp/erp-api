import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { BaseAccountClassificationRuleEntity } from '../entities/base-account-classification-rule.entity';
import type { BaseChartOfAccountEntity } from '../entities/base-chart-of-account.entity';
import { AbstractClassificationRuleCommandService } from './abstract-classification-rule-command.service';

class TestRuleCommandService extends AbstractClassificationRuleCommandService<
  BaseAccountClassificationRuleEntity,
  BaseChartOfAccountEntity
> {
  protected readonly scope = 'INVOICE' as const;
}

describe('AbstractClassificationRuleCommandService', () => {
  const dto = {
    direction: 'IN' as const,
    classificationCode: ' OPEX_ADMIN ',
    debitAccountId: 'a1',
    creditAccountId: 'a2',
  };
  let rules: {
    create: jest.Mock;
    findOne: jest.Mock;
    save: jest.Mock;
    manager: { transaction: jest.Mock };
  };
  let accounts: { find: jest.Mock };
  let service: TestRuleCommandService;

  beforeEach(() => {
    rules = {
      create: jest.fn((row: object) => row),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn((row: object) => Promise.resolve(row)),
      manager: {
        transaction: jest.fn((work: (m: unknown) => unknown) =>
          work({ withRepository: (repo: unknown) => repo }),
        ),
      },
    };
    accounts = { find: jest.fn().mockResolvedValue([{}, {}]) };
    const query = {
      loadAccounts: jest.fn().mockResolvedValue(new Map()),
      toResponse: jest.fn((row: object) => row),
    };
    service = new TestRuleCommandService(
      rules as never,
      accounts as never,
      query as never,
    );
  });

  it('tạo quy tắc với scope của module và mã đã cắt khoảng trắng', async () => {
    await service.create(dto);
    expect(rules.save).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'INVOICE',
        classificationCode: 'OPEX_ADMIN',
      }),
    );
  });

  it('từ chối phân loại đã có quy tắc', async () => {
    rules.findOne.mockResolvedValue({ id: 'other' });
    await expect(service.create(dto)).rejects.toThrow(ConflictException);
    expect(rules.save).not.toHaveBeenCalled();
  });

  it('từ chối quy tắc không có tài khoản nào', async () => {
    await expect(
      service.create({ direction: 'IN', classificationCode: 'X' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('từ chối tài khoản không tồn tại hoặc đã ngừng', async () => {
    accounts.find.mockResolvedValue([{}]);
    await expect(service.create(dto)).rejects.toThrow(BadRequestException);
    expect(accounts.find).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_read' } }),
    );
  });

  it('tắt được quy tắc dù tài khoản đã ngừng dùng', async () => {
    rules.findOne
      .mockResolvedValueOnce({
        id: 'r1',
        direction: 'IN',
        classificationCode: 'X',
        debitAccountId: 'inactive',
        isActive: true,
      })
      .mockResolvedValue(null);
    await service.update('r1', { isActive: false } as never);
    expect(accounts.find).not.toHaveBeenCalled();
    expect(rules.save).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: false }),
    );
  });

  it('PATCH null vào cột bắt buộc giữ giá trị cũ', async () => {
    rules.findOne
      .mockResolvedValueOnce({
        id: 'r1',
        direction: 'IN',
        classificationCode: 'X',
        debitAccountId: 'a1',
        isActive: true,
      })
      .mockResolvedValue(null);
    await service.update('r1', {
      direction: null,
      classificationCode: null,
      isActive: null,
    } as never);
    expect(rules.save).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: 'IN',
        classificationCode: 'X',
        isActive: true,
      }),
    );
  });

  it('không sửa, xóa được quy tắc ngoài scope', async () => {
    await expect(service.remove('cashflow-rule')).rejects.toThrow(
      NotFoundException,
    );
    expect(rules.findOne).toHaveBeenCalledWith({
      where: { id: 'cashflow-rule', scope: 'INVOICE', isDeleted: false },
    });
  });
});
