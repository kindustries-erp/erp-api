import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import { NetoffAccessService } from './netoff-access.service';

const caller = { userId: 'u1', branchId: 'b1' };

function setup(options: { visible?: string[]; invoices?: boolean } = {}) {
  const vouchers = {
    readVouchers: jest.fn(async () =>
      (options.visible ?? ['v1']).map((id) => ({ id, sourceType: 'BANK' })),
    ),
  };
  const access = {
    assertSource: jest.fn(),
    allowedSources: jest.fn(async (): Promise<string[]> => ['BANK']),
  };
  const rbac = {
    hasAllPermissions: jest.fn(async () => options.invoices ?? true),
  };
  const service = new NetoffAccessService(
    { manager: 'm' } as never,
    vouchers as never,
    access as never,
    rbac as never,
  );
  return { service, vouchers, access };
}

describe('NetoffAccessService', () => {
  it('kiểm quyền theo nguồn và chi nhánh đang chọn, bỏ id trùng', async () => {
    const { service, vouchers, access } = setup();
    await service.assertVouchers(caller, ['v1', 'v1'], ErpAction.UPDATE);
    expect(vouchers.readVouchers).toHaveBeenCalledWith('m', ['v1'], 'b1');
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'BANK',
      ErpAction.UPDATE,
    );
  });

  it('dòng tiền không thấy được thì 404', async () => {
    const { service } = setup({ visible: [] });
    await expect(
      service.assertVouchers(caller, ['v1'], ErpAction.READ),
    ).rejects.toThrow(NotFoundException);
  });

  it('không có quyền xem hóa đơn thì 403', async () => {
    const { service } = setup({ invoices: false });
    await expect(
      service.assertSource(caller, 'BANK', ErpAction.READ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('sửa mục đích, ghi chú hóa đơn cần quyền sửa hóa đơn', async () => {
    await expect(
      setup({ invoices: false }).service.assertInvoiceUpdate(caller),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      setup().service.assertInvoiceUpdate(caller),
    ).resolves.toBeUndefined();
  });

  it('không có nguồn nào được phép thì 403', async () => {
    const { service, access } = setup();
    access.allowedSources.mockResolvedValueOnce([]);
    await expect(service.allowedSources(caller)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.allowedSources(caller)).resolves.toEqual(['BANK']);
  });
});
