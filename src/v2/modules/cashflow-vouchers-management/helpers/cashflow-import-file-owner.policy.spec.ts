import { NotFoundException } from '@nestjs/common';

import { FileCategory } from '@/v2/core/platform/file-attachments';

import { CashflowImportFileOwnerPolicy } from './cashflow-import-file-owner.policy';

describe('CashflowImportFileOwnerPolicy', () => {
  it('tự đăng ký, tối đa 5 file mỗi lần import, lô không có thì 404', async () => {
    const batches = { exists: jest.fn().mockResolvedValue(false) };
    const registry = { register: jest.fn() };
    const policy = new CashflowImportFileOwnerPolicy(
      batches as never,
      registry as never,
    );
    policy.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(policy);
    expect(policy.maxFilesPerOwner()).toBe(5);
    expect(policy.allowedCategories()).toEqual([FileCategory.KHAC]);
    await expect(policy.assertExists('b1')).rejects.toThrow(NotFoundException);
  });
});
