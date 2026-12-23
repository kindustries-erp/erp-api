import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageModule } from '../cases-garage.module';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';
import { CasesGarageController } from './cases-garage.controller';
import { CasesGarageEinvoiceDraftsController } from './cases-garage-einvoice-drafts.controller';

const proto = CasesGarageEinvoiceDraftsController.prototype;
const draft = { id: 'd1', buyerRole: 'CUSTOMER', status: 'SENT' };

function setup(created: boolean) {
  const service = {
    list: jest.fn().mockResolvedValue({ items: [] }),
    preview: jest.fn().mockResolvedValue({ fileName: 'a.pdf', base64: 'x' }),
    create: jest.fn().mockResolvedValue({ created, draft }),
    pdf: jest.fn().mockResolvedValue({ fileName: 'a.pdf', base64: 'x' }),
    refresh: jest.fn().mockResolvedValue(draft),
    replace: jest.fn().mockResolvedValue({ created, draft }),
  };
  return {
    service,
    ctrl: new CasesGarageEinvoiceDraftsController(service as never),
  };
}

describe('CasesGarageEinvoiceDraftsController', () => {
  it.each([
    ['list', ErpAction.READ],
    ['preview', ErpAction.READ],
    ['pdf', ErpAction.READ],
    ['create', ErpAction.UPDATE],
    ['refresh', ErpAction.UPDATE],
    ['replace', ErpAction.UPDATE],
  ] as const)('%s: quyền GARAGE %s', (method, action) => {
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[method])).toEqual([
      { resource: ErpResource.GARAGE, action },
    ]);
  });

  it('tạo: audit CREATE_EINVOICE_DRAFT, truyền chi nhánh và người tạo', async () => {
    expect(Reflect.getMetadata(AUDIT_LOG_META_KEY, proto.create)).toEqual({
      module: 'cases-garage',
      actionType: 'CREATE_EINVOICE_DRAFT',
      entityType: 'GARAGE_CASE',
    });
    const { ctrl, service } = setup(true);
    const req: Record<string, unknown> = { user: { sub: 'u1' } };
    const out = await ctrl.create(
      'c1',
      { buyerRole: EinvoiceBuyerRole.INSURER },
      'b1',
      req,
    );
    expect(service.create).toHaveBeenCalledWith('b1', 'c1', 'INSURER', 'u1');
    expect(req.afterSnapshot).toEqual({ einvoiceDraft: draft });
    expect(out).toEqual({ created: true, draft });
  });

  it('đã có nháp: không ghi ảnh chụp sau', async () => {
    const { ctrl } = setup(false);
    const req: Record<string, unknown> = {};
    await ctrl.create(
      'c1',
      { buyerRole: EinvoiceBuyerRole.CUSTOMER },
      undefined,
      req,
    );
    expect(req.afterSnapshot).toBeNull();
  });

  it('xem trước, PDF, làm mới chuyển đúng tham số', async () => {
    const { ctrl, service } = setup(true);
    await ctrl.preview('c1', { buyerRole: EinvoiceBuyerRole.CUSTOMER }, 'b1');
    await ctrl.pdf('c1', 'd1', 'b1');
    await ctrl.refresh('c1', 'd1', 'b1');
    expect(service.preview).toHaveBeenCalledWith('b1', 'c1', 'CUSTOMER');
    expect(service.pdf).toHaveBeenCalledWith('b1', 'c1', 'd1');
    expect(service.refresh).toHaveBeenCalledWith('b1', 'c1', 'd1');
  });

  it('thay nháp: audit REPLACE_EINVOICE_DRAFT, ghi nháp cũ và nháp mới', async () => {
    expect(Reflect.getMetadata(AUDIT_LOG_META_KEY, proto.replace)).toEqual({
      module: 'cases-garage',
      actionType: 'REPLACE_EINVOICE_DRAFT',
      entityType: 'GARAGE_CASE',
    });
    const { ctrl, service } = setup(true);
    const req: Record<string, unknown> = { user: { sub: 'u1' } };
    await ctrl.replace('c1', 'd0', 'b1', req);
    expect(service.replace).toHaveBeenCalledWith('b1', 'c1', 'd0', 'u1');
    expect(req.beforeSnapshot).toEqual({ einvoiceDraftId: 'd0' });
    expect(req.afterSnapshot).toEqual({ einvoiceDraft: draft });
  });

  it('đăng ký trước controller có `GET :id`', () => {
    const list = Reflect.getMetadata(
      'controllers',
      CasesGarageModule,
    ) as unknown[];
    const at = list.indexOf(CasesGarageEinvoiceDraftsController);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(list.indexOf(CasesGarageController));
  });
});
