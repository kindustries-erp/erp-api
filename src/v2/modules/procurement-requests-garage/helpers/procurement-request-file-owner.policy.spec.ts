import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FileOwnerRegistry } from '@/v2/core/platform/file-attachments';
import {
  GARAGE_PR_MAX_FILES,
  GarageProcurementRequestFileOwnerPolicy,
} from './procurement-request-file-owner.policy';

describe('GarageProcurementRequestFileOwnerPolicy', () => {
  const setup = (exists: boolean, status: string | null = 'DRAFT') => {
    const repo = {
      exists: jest.fn().mockResolvedValue(exists),
      findOne: jest
        .fn()
        .mockResolvedValue(status ? { id: 'pr1', status } : null),
    };
    const registry = new FileOwnerRegistry();
    const policy = new GarageProcurementRequestFileOwnerPolicy(
      repo as never,
      registry,
    );
    return { policy, repo, registry };
  };

  it('tự đăng ký GARAGE_PROCUREMENT_REQUEST, tối đa 5 tệp, nhóm HOA_DON/BANG_KE/HOP_DONG/KHAC', () => {
    const { policy, registry } = setup(true);
    policy.onModuleInit();
    expect(registry.get('GARAGE_PROCUREMENT_REQUEST')).toBe(policy);
    expect(GARAGE_PR_MAX_FILES).toBe(5);
    expect(policy.maxFilesPerOwner()).toBe(5);
    expect(policy.allowedCategories()).toEqual([
      'HOA_DON',
      'BANG_KE',
      'HOP_DONG',
      'KHAC',
    ]);
  });

  it('đề nghị còn thì qua, đã xóa hoặc không có thì 404', async () => {
    const ok = setup(true);
    await expect(ok.policy.assertExists('pr1')).resolves.toBeUndefined();
    expect(ok.repo.exists).toHaveBeenCalledWith({
      where: { id: 'pr1', isDeleted: false },
    });
    await expect(
      setup(false).policy.assertExists('pr1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'])(
    'trạng thái %s sửa được tệp',
    async (status) => {
      await expect(
        setup(true, status).policy.assertCanModify('pr1'),
      ).resolves.toBeUndefined();
    },
  );

  it.each(['CANCELLED', 'CLOSED'])(
    'trạng thái %s không sửa được tệp',
    async (status) => {
      await expect(
        setup(true, status).policy.assertCanModify('pr1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('không tìm thấy đề nghị khi sửa tệp thì 404', async () => {
    await expect(
      setup(true, null).policy.assertCanModify('pr1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
