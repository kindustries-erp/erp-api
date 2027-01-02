import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import { ReconciliationFinanceWebService } from './reconciliation-finance-web.service';

const caller = { userId: 'u1', branchId: 'b1' };
const DTO = {
  sourceType: 'CASH' as const,
  dateFrom: '2026-08-01',
  dateTo: '2026-08-31',
};

function setup(
  session: object | null = { sourceType: 'BANK', branchId: null },
) {
  const access = {
    assertSource: jest.fn(),
    assertInvoiceUpdate: jest.fn(),
    allowedSources: jest.fn().mockResolvedValue(['BANK']),
    visibleVouchers: jest.fn().mockResolvedValue([{ id: 's1' }]),
  };
  const sessions = {
    open: jest.fn(),
    list: jest.fn(),
    get: jest.fn(),
    saveDraft: jest.fn(),
    refresh: jest.fn(),
    preview: jest.fn(),
  };
  const service = new ReconciliationFinanceWebService(
    { findOne: jest.fn().mockResolvedValue(session) } as never,
    access as never,
    sessions as never,
  );
  return { service, access, sessions };
}

describe('ReconciliationFinanceWebService', () => {
  it('mở phiên lấy mọi chi nhánh dù đang chọn một chi nhánh, sau khi kiểm quyền đúng nguồn', async () => {
    const { service, access, sessions } = setup();
    await service.open(caller, DTO);
    expect(access.assertSource).toHaveBeenCalledWith(
      caller,
      'CASH',
      ErpAction.READ,
    );
    expect(sessions.open).toHaveBeenCalledWith(
      { ...DTO, branchId: null },
      'u1',
    );
    await expect(
      service.open(caller, { ...DTO, dateFrom: '2026-09-01' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('xem cần READ, lưu và kiểm tra cần UPDATE', async () => {
    const { service, access } = setup();
    await service.get(caller, 'x');
    await service.refresh(caller, 'x', 1);
    await service.saveDraft(caller, 'x', { version: 1, rows: [] });
    await service.preview(caller, 'x', 1);
    expect(access.assertSource.mock.calls.map((c: unknown[]) => c[2])).toEqual([
      ErpAction.READ,
      ErpAction.READ,
      ErpAction.UPDATE,
      ErpAction.UPDATE,
    ]);
  });

  it('nháp có ô của hóa đơn thì cần quyền sửa hóa đơn', async () => {
    const { service, access, sessions } = setup();
    const save = (kind: string) =>
      service.saveDraft(caller, 'x', { version: 1, rows: [{ kind }] } as never);
    await save('LINK');
    expect(access.assertInvoiceUpdate).not.toHaveBeenCalled();
    access.assertInvoiceUpdate.mockRejectedValue(new ForbiddenException());
    await expect(save('INVOICE')).rejects.toThrow(ForbiddenException);
    expect(sessions.saveDraft).toHaveBeenCalledTimes(1);
  });

  it('phiên cũ theo một chi nhánh hoặc không có thì 404', async () => {
    for (const session of [null, { sourceType: 'BANK', branchId: 'b1' }]) {
      const { service, sessions } = setup(session);
      await expect(service.get(caller, 'x')).rejects.toThrow(NotFoundException);
      expect(sessions.get).not.toHaveBeenCalled();
    }
  });
});
