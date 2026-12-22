import { NotFoundException } from '@nestjs/common';

import { FileCategory } from '@/v2/core/platform/file-attachments';

import { ReconciliationFinanceFileOwnerPolicy } from './reconciliation-finance-file-owner.policy';

describe('ReconciliationFinanceFileOwnerPolicy', () => {
  it('tự đăng ký, file gốc + file kết quả, lô không có thì 404', async () => {
    const batches = { exists: jest.fn(async () => false) };
    const registry = { register: jest.fn() };
    const policy = new ReconciliationFinanceFileOwnerPolicy(
      batches as never,
      registry as never,
    );
    policy.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(policy);
    expect(policy.maxFilesPerOwner()).toBe(2);
    expect(policy.allowedCategories()).toEqual([FileCategory.KHAC]);
    await expect(policy.assertExists('b1')).rejects.toThrow(NotFoundException);
  });
});
