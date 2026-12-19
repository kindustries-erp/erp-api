import { NotFoundException } from '@nestjs/common';

import { FileOwnerRegistry } from '@/v2/core/platform/file-attachments';

import { GarageReconFileOwnerPolicy } from './garage-recon-file-owner.policy';

describe('GarageReconFileOwnerPolicy', () => {
  const setup = (exists: boolean) => {
    const repo = { exists: jest.fn().mockResolvedValue(exists) };
    const registry = new FileOwnerRegistry();
    const policy = new GarageReconFileOwnerPolicy(repo as never, registry);
    return { policy, repo, registry };
  };

  it('tự đăng ký GARAGE_CASE_RECONCILIATION, hai tệp (gốc + kết quả), nhóm KHAC', () => {
    const { policy, registry } = setup(true);
    policy.onModuleInit();
    expect(registry.get('GARAGE_CASE_RECONCILIATION')).toBe(policy);
    expect(policy.maxFilesPerOwner()).toBe(2);
    expect(policy.allowedCategories()).toEqual(['KHAC']);
  });

  it('lô còn thì qua, không có thì 404', async () => {
    await expect(
      setup(true).policy.assertExists('b1'),
    ).resolves.toBeUndefined();
    await expect(setup(false).policy.assertExists('b1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
