import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FileOwnerRegistry } from '@/v2/core/platform/file-attachments';
import { CashflowVoucherFileOwnerPolicy } from './cashflow-voucher-file-owner.policy';

describe('CashflowVoucherFileOwnerPolicy', () => {
  const setup = (exists: boolean, status: string | null = 'PAID') => {
    const repo = {
      exists: jest.fn().mockResolvedValue(exists),
      findOne: jest
        .fn()
        .mockResolvedValue(status ? { id: 'v1', status } : null),
    };
    const registry = new FileOwnerRegistry();
    const policy = new CashflowVoucherFileOwnerPolicy(repo as never, registry);
    return { policy, repo, registry };
  };

  it('tự đăng ký GARAGE_CASHFLOW_VOUCHER, tối đa 3 tệp, nhóm HOA_DON/KHAC', () => {
    const { policy, registry } = setup(true);
    policy.onModuleInit();
    expect(registry.get('GARAGE_CASHFLOW_VOUCHER')).toBe(policy);
    expect(policy.maxFilesPerOwner()).toBe(3);
    expect(policy.allowedCategories()).toEqual(['HOA_DON', 'KHAC']);
  });

  it('phiếu còn thì qua, đã xóa hoặc không có thì 404', async () => {
    const ok = setup(true);
    await expect(ok.policy.assertExists('v1')).resolves.toBeUndefined();
    expect(ok.repo.exists).toHaveBeenCalledWith({
      where: { id: 'v1', isDeleted: false },
    });
    await expect(setup(false).policy.assertExists('v1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('phiếu hủy không sửa được tệp; phiếu dự kiến/đã chi thì được', async () => {
    await expect(
      setup(true, 'CANCELLED').policy.assertCanModify('v1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup(true, 'PENDING').policy.assertCanModify('v1'),
    ).resolves.toBeUndefined();
    await expect(
      setup(true, null).policy.assertCanModify('v1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
