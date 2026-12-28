import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CashflowVoucherCommandsController } from './cashflow-voucher-commands.controller';
import { DebtAllocationsController } from './debt-allocations.controller';

const req = { user: { sub: 'u1' } };
const ID = '11111111-1111-4111-8111-111111111111';

function makeVoucher() {
  const flow = {
    recordVoucher: jest.fn().mockResolvedValue({}),
    updateVoucher: jest.fn().mockResolvedValue({}),
    changeVoucherStatus: jest.fn().mockResolvedValue({}),
  };
  const lines = { assertCanSave: jest.fn().mockResolvedValue(undefined) };
  return {
    c: new CashflowVoucherCommandsController(flow as never, lines as never),
    flow,
    lines,
  };
}
function makeAlloc() {
  const flow = {
    allocate: jest.fn().mockResolvedValue({}),
    reverseAllocation: jest.fn().mockResolvedValue({}),
  };
  return { c: new DebtAllocationsController(flow as never), flow };
}
const meta = (Cls: { prototype: object }, name: string, key: string) =>
  Reflect.getMetadata(key, (Cls.prototype as Record<string, () => void>)[name]);

describe('CashflowVoucherCommandsController', () => {
  it('RBAC: tạo CREATE, sửa/duyệt UPDATE, hủy DELETE trên GARAGE_CASHFLOW; mọi lệnh ghi có audit', () => {
    const want: Record<string, ErpAction> = {
      create: ErpAction.CREATE,
      update: ErpAction.UPDATE,
      changeStatus: ErpAction.UPDATE,
      cancel: ErpAction.DELETE,
    };
    for (const [name, action] of Object.entries(want)) {
      expect(
        meta(CashflowVoucherCommandsController, name, RBAC_PERMISSIONS_KEY),
      ).toEqual([{ resource: ErpResource.GARAGE_CASHFLOW, action }]);
      expect(
        meta(CashflowVoucherCommandsController, name, AUDIT_LOG_META_KEY),
      ).toMatchObject({
        module: 'GARAGE_CASHFLOW',
      });
    }
  });

  const metaOf = (over: object = {}) => ({
    actorId: 'u1',
    idempotencyKey: 'k',
    dryRun: false,
    note: null,
    ...over,
  });

  it('tạo, sửa: tách dryRun khỏi nội dung phiếu, ghi chú của phiếu không thành ghi chú lệnh', async () => {
    const { c, flow } = makeVoucher();
    const dto = { amount: 1, note: 'ghi chú phiếu', dryRun: true } as never;
    const input = { amount: 1, note: 'ghi chú phiếu' };
    await c.create(dto, 'k', undefined, req);
    expect(flow.recordVoucher).toHaveBeenCalledWith(
      undefined,
      input,
      metaOf({ dryRun: true }),
    );
    await c.update(ID, dto, 'k', 'B1', req);
    expect(flow.updateVoucher).toHaveBeenCalledWith(
      'B1',
      ID,
      input,
      metaOf({ dryRun: true }),
    );
  });

  it('kèm dòng sao kê: kiểm quyền nguồn trước, thiếu quyền thì không ghi phiếu', async () => {
    const { c, flow, lines } = makeVoucher();
    const dto = { amount: 1, managementVoucherId: 'm1' } as never;
    await c.create(dto, 'k', 'B1', req);
    expect(lines.assertCanSave).toHaveBeenCalledWith('u1', 'B1', null, 'm1');
    await c.update(ID, dto, 'k', 'B1', req);
    expect(lines.assertCanSave).toHaveBeenLastCalledWith('u1', 'B1', ID, 'm1');
    flow.recordVoucher.mockClear();
    lines.assertCanSave.mockRejectedValue(new Error('403'));
    await expect(c.create(dto, 'k', 'B1', req)).rejects.toThrow('403');
    expect(flow.recordVoucher).not.toHaveBeenCalled();
  });

  it('đổi trạng thái, hủy: note là lý do; hủy dùng trạng thái CANCELLED', async () => {
    const { c, flow } = makeVoucher();
    await c.cancel(ID, { note: ' nhập trùng ' }, 'k', 'B1', req);
    expect(flow.changeVoucherStatus).toHaveBeenCalledWith(
      'B1',
      ID,
      'CANCELLED',
      metaOf({ note: 'nhập trùng' }),
    );
    await c.changeStatus(ID, { status: 'PAID' }, 'k', undefined, {});
    expect(flow.changeVoucherStatus).toHaveBeenLastCalledWith(
      undefined,
      ID,
      'PAID',
      metaOf({ actorId: null }),
    );
  });
});

describe('DebtAllocationsController', () => {
  it('RBAC GARAGE_DEBTS:UPDATE và audit cho phân bổ và đảo', () => {
    for (const name of ['allocate', 'reverse']) {
      expect(
        meta(DebtAllocationsController, name, RBAC_PERMISSIONS_KEY),
      ).toEqual([
        { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
      ]);
      expect(
        meta(DebtAllocationsController, name, AUDIT_LOG_META_KEY),
      ).toMatchObject({ module: 'GARAGE_DEBTS' });
    }
  });

  const metaOf = (over: object = {}) => ({
    actorId: 'u1',
    idempotencyKey: 'k',
    dryRun: false,
    note: null,
    ...over,
  });

  it('phân bổ: tách dryRun, note khỏi nội dung; chi nhánh không bắt buộc', async () => {
    const { c, flow } = makeAlloc();
    await c.allocate(
      { debtId: ID, amount: 5, dryRun: true, note: ' bù ' },
      'k',
      undefined,
      req,
    );
    expect(flow.allocate).toHaveBeenCalledWith(
      undefined,
      { debtId: ID, amount: 5 },
      metaOf({ dryRun: true, note: 'bù' }),
    );
  });

  it('đảo: chuyển khóa, chi nhánh, người thao tác, lý do xuống flow', async () => {
    const { c, flow } = makeAlloc();
    await c.reverse(ID, { note: 'nhầm' }, 'k', 'B1', req);
    expect(flow.reverseAllocation).toHaveBeenCalledWith(
      'B1',
      ID,
      metaOf({ note: 'nhầm' }),
    );
  });
});
