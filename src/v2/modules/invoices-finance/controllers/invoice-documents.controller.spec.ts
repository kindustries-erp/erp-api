import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { InvoiceDocumentsController } from './invoice-documents.controller';

describe('InvoiceDocumentsController', () => {
  const documents = {
    journalEntry: jest.fn(async () => null),
    traceabilityGraph: jest.fn(async () => ({ nodes: [], edges: [] })),
  };
  const lines = { find: jest.fn(async () => ({ lines: [] })) };
  const ctrl = new InvoiceDocumentsController(documents as any, lines as any);
  const invoices = { resource: ErpResource.INVOICES, action: ErpAction.READ };

  it('bút toán cần thêm quyền đọc nhật ký kế toán', () => {
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl.journalEntry),
    ).toEqual([
      invoices,
      { resource: ErpResource.JOURNAL_ENTRIES, action: ErpAction.READ },
    ]);
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl.traceability),
    ).toEqual([invoices]);
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl.adjustedLines),
    ).toEqual([invoices]);
  });

  it('chuyển id hóa đơn và người dùng xuống service', async () => {
    await expect(ctrl.journalEntry('i1')).resolves.toMatchObject({
      data: null,
    });
    await ctrl.traceability('i1', { user: { sub: 'u1' } });
    expect(documents.traceabilityGraph).toHaveBeenCalledWith('i1', 'u1');
  });
});
