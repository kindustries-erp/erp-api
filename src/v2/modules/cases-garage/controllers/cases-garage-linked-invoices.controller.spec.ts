import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageModule } from '../cases-garage.module';
import { CasesGarageController } from './cases-garage.controller';
import { CasesGarageLinkedInvoicesController } from './cases-garage-linked-invoices.controller';

const proto = CasesGarageLinkedInvoicesController.prototype;
const row = { id: 'l1', invoiceId: 'inv1', linkType: 'OUT' };

function setup(excludeFromDebt: boolean | null) {
  const service = {
    link: jest.fn().mockResolvedValue({
      data: { created: [row], skippedInvoiceIds: [], excludeFromDebt },
    }),
    unlink: jest
      .fn()
      .mockResolvedValue({ data: { removed: row, excludeFromDebt } }),
  };
  return {
    service,
    ctrl: new CasesGarageLinkedInvoicesController(service as never),
  };
}

describe('CasesGarageLinkedInvoicesController', () => {
  it.each([
    ['link', ErpAction.UPDATE, 'LINK_INVOICE'],
    ['unlink', ErpAction.DELETE, 'UNLINK_INVOICE'],
  ] as const)('%s: quyền GARAGE %s, audit %s', (method, action, actionType) => {
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[method])).toEqual([
      { resource: ErpResource.GARAGE, action },
    ]);
    expect(Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[method])).toEqual({
      module: 'cases-garage',
      actionType,
      entityType: 'GARAGE_CASE',
    });
  });

  it('gắn: truyền chi nhánh; audit ghi dòng mới và cờ khi đổi', async () => {
    const { ctrl, service } = setup(false);
    const req: Record<string, unknown> = { user: { sub: 'u1' } };
    const dto = { items: [{ invoiceId: 'inv1' }] };
    const out = await ctrl.link('c1', dto, 'k1', 'b1', req);
    expect(service.link).toHaveBeenCalledWith(
      'b1',
      'c1',
      dto.items,
      expect.objectContaining({ idempotencyKey: 'k1', actorId: 'u1' }),
    );
    expect(req).toMatchObject({
      beforeSnapshot: null,
      afterSnapshot: { linkedInvoices: [row], excludeFromDebt: false },
    });
    expect(out.data.created).toEqual([row]);
  });

  it('gắn mà cờ không đổi: audit không có cờ', async () => {
    const { ctrl } = setup(null);
    const req: Record<string, unknown> = {};
    await ctrl.link(
      'c1',
      { items: [{ invoiceId: 'inv1' }] },
      'k1',
      undefined,
      req,
    );
    expect(req.afterSnapshot).toEqual({ linkedInvoices: [row] });
  });

  it('gỡ: ảnh chụp trước giữ liên kết đã gỡ', async () => {
    const { ctrl, service } = setup(true);
    const req: Record<string, unknown> = {};
    await ctrl.unlink('c1', 'l1', 'k1', 'b1', req);
    expect(service.unlink).toHaveBeenCalledWith(
      'b1',
      'c1',
      'l1',
      expect.objectContaining({ idempotencyKey: 'k1', dryRun: false }),
    );
    expect(req).toEqual({
      beforeSnapshot: { linkedInvoice: row },
      afterSnapshot: { excludeFromDebt: true },
    });
    const kept = setup(null);
    const req2: Record<string, unknown> = {};
    await kept.ctrl.unlink('c1', 'l1', 'k1', undefined, req2);
    expect(req2.afterSnapshot).toBeNull();
  });

  it('đăng ký trước controller có `GET :id`', () => {
    const list = Reflect.getMetadata(
      'controllers',
      CasesGarageModule,
    ) as unknown[];
    const at = list.indexOf(CasesGarageLinkedInvoicesController);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(list.indexOf(CasesGarageController));
  });
});
