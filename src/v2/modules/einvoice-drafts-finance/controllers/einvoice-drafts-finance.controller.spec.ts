import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { EinvoiceDraftsFinanceController } from './einvoice-drafts-finance.controller';

const proto = EinvoiceDraftsFinanceController.prototype;

describe('EinvoiceDraftsFinanceController', () => {
  it.each([
    ['findAll', ErpAction.READ],
    ['pdf', ErpAction.READ],
    ['previewManual', ErpAction.CREATE],
    ['createManual', ErpAction.CREATE],
    ['refresh', ErpAction.UPDATE],
    ['replace', ErpAction.UPDATE],
  ] as const)('%s: quyền INVOICES %s', (method, action) => {
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[method])).toEqual([
      { resource: ErpResource.INVOICES, action },
    ]);
  });

  it('thay nháp: ghi audit nháp cũ và nháp mới, chỉ khi có tạo', async () => {
    const draft = { id: 'd2' };
    const replace = jest.fn().mockResolvedValue({ created: true, draft });
    const ctrl = new EinvoiceDraftsFinanceController(
      {} as never,
      { replace } as never,
    );
    const req: Record<string, unknown> = { user: { sub: 'u1' } };
    await ctrl.replace('d1', {}, 'b1', req);
    expect(replace).toHaveBeenCalledWith('b1', 'd1', undefined, 'u1');
    expect(req.beforeSnapshot).toEqual({ einvoiceDraftId: 'd1' });
    expect(req.afterSnapshot).toEqual({ einvoiceDraft: draft });
    replace.mockResolvedValue({ created: false, draft });
    await ctrl.replace('d1', {}, 'b1', req);
    expect(req.afterSnapshot).toBeNull();
  });
});
