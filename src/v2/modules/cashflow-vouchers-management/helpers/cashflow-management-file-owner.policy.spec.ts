import { NotFoundException } from '@nestjs/common';

import { FileOwnerRegistry } from '@/v2/core/platform/file-attachments';

import { CashflowManagementFileOwnerPolicy } from './cashflow-management-file-owner.policy';

describe('CashflowManagementFileOwnerPolicy', () => {
  const setup = (exists: boolean) => {
    const repo = { exists: jest.fn().mockResolvedValue(exists) };
    const registry = new FileOwnerRegistry();
    return {
      repo,
      registry,
      policy: new CashflowManagementFileOwnerPolicy(repo as never, registry),
    };
  };

  it('tự đăng ký CASHFLOW_MANAGEMENT_VOUCHER, tối đa 3 tệp, nhóm HOA_DON/KHAC', () => {
    const { policy, registry } = setup(true);
    policy.onModuleInit();
    expect(registry.get('CASHFLOW_MANAGEMENT_VOUCHER')).toBe(policy);
    expect(policy.maxFilesPerOwner()).toBe(3);
    expect(policy.allowedCategories()).toEqual(['HOA_DON', 'KHAC']);
  });

  it('dòng còn thì xem và sửa được tệp; đã xóa thì 404', async () => {
    const ok = setup(true);
    await expect(ok.policy.assertExists('v1')).resolves.toBeUndefined();
    await expect(ok.policy.assertCanModify('v1')).resolves.toBeUndefined();
    expect(ok.repo.exists).toHaveBeenCalledWith({
      where: { id: 'v1', isDeleted: false },
    });
    const gone = setup(false).policy;
    await expect(gone.assertExists('v1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(gone.assertCanModify('v1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
