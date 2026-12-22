import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { EinvoiceDetailSyncController } from './einvoice-detail-sync.controller';

describe('EinvoiceDetailSyncController', () => {
  const service = { sync: jest.fn(async (id: string) => ({ id })) };
  const ctrl = new EinvoiceDetailSyncController(service as any);

  it('cần quyền sửa hóa đơn và ghi nhật ký theo hóa đơn', () => {
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl.syncDetail)).toEqual([
      { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
    ]);
    expect(
      Reflect.getMetadata(AUDIT_LOG_META_KEY, ctrl.syncDetail),
    ).toMatchObject({ entityType: 'INVOICE' });
  });

  it('trả kết quả trong khung message/data', async () => {
    await expect(ctrl.syncDetail('i1')).resolves.toEqual({
      message: 'INVOICE_DETAIL_SYNCED',
      data: { id: 'i1' },
    });
  });
});
