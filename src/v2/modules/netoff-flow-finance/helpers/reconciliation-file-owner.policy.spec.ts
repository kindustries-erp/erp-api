import { NotFoundException } from '@nestjs/common';

import { FileCategory } from '@/v2/core/platform/file-attachments';

import { ReconciliationFileOwnerPolicy } from './reconciliation-file-owner.policy';

describe('ReconciliationFileOwnerPolicy', () => {
  it('tự đăng ký, một file mỗi lô, lô không có thì 404', async () => {
    const batches = { exists: jest.fn(async () => false) };
    const registry = { register: jest.fn() };
    const policy = new ReconciliationFileOwnerPolicy(
      batches as never,
      registry as never,
    );
    policy.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(policy);
    expect(policy.maxFilesPerOwner()).toBe(1);
    expect(policy.allowedCategories()).toEqual([FileCategory.KHAC]);
    await expect(policy.assertExists('b1')).rejects.toThrow(NotFoundException);
  });
});
