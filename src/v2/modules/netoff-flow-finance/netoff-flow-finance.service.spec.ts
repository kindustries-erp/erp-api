import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { requireNetoffKey } from './controllers/netoff.controller';
import { NetoffFlowFinanceService } from './netoff-flow-finance.service';
import { NetoffAccessService } from './services/netoff-access.service';

function setup(options: {
  vouchers?: object[];
  invoiceRead?: boolean;
  reversed?: object[];
}) {
  const flow = {
    execute: jest.fn(async () => ({ created: [] })),
    preview: jest.fn(async () => ({ created: [] })),
  };
  const access = { assertSource: jest.fn() };
  const guard = new NetoffAccessService(
    { manager: {} } as never,
    {
      readVouchers: async () => options.vouchers ?? [{ sourceType: 'BANK' }],
    } as never,
    access as never,
    { hasAllPermissions: async () => options.invoiceRead ?? true } as never,
  );
  const service = new NetoffFlowFinanceService(
    { manager: {} } as never,
    flow as never,
    {} as never,
    { findByIds: async () => options.reversed ?? [] } as never,
    guard,
    {} as never,
  );
  return { service, flow, access };
}

const caller = { userId: 'u1', branchId: undefined };
const dto = {
  lines: [{ sourceId: 'v1', targetType: 'INVOICE', targetId: 'i1', amount: 1 }],
};

describe('NetoffFlowFinanceService (quyền)', () => {
  it('kiểm quyền sửa theo nguồn thật rồi mới ghi', async () => {
    const { service, flow, access } = setup({});
    await service.allocate(caller, dto, 'k');
    expect(access.assertSource).toHaveBeenCalledWith('u1', 'BANK', 'update');
    expect(flow.execute).toHaveBeenCalled();
  });

  it('dòng ngoài phạm vi chi nhánh thì 404, không ghi', async () => {
    const { service, flow } = setup({ vouchers: [] });
    await expect(service.allocate(caller, dto, 'k')).rejects.toThrow(
      NotFoundException,
    );
    expect(flow.execute).not.toHaveBeenCalled();
  });

  it('không có quyền xem hóa đơn thì 403', async () => {
    const { service } = setup({ invoiceRead: false });
    await expect(service.preview(caller, dto)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('đảo phân bổ không tồn tại hoặc của nguồn khác thì 404', async () => {
    await expect(setup({}).service.reverse(caller, 'a1')).rejects.toThrow(
      NotFoundException,
    );
    const other = setup({ reversed: [{ sourceType: 'OTHER' }] });
    await expect(other.service.reverse(caller, 'a1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('Idempotency-Key bắt buộc và tối đa 80 ký tự', () => {
    expect(requireNetoffKey(' k ')).toBe('k');
    expect(() => requireNetoffKey(undefined)).toThrow('Idempotency-Key');
    expect(() => requireNetoffKey('x'.repeat(81))).toThrow('Idempotency-Key');
  });
});
