import { ForbiddenException } from '@nestjs/common';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { ReconciliationGarageAccessService } from './reconciliation-garage-access.service';

const FULL = { invoices: true, bank: true, cash: true };
const exported = {
  id: 'b1',
  kind: 'EXPORT',
  snapshot: { work: { access: FULL } },
  changes: [],
} as unknown as ReconciliationBatchGarage;
const uploaded = {
  id: 'b2',
  kind: 'UPLOAD',
  parentId: 'b1',
  snapshot: {},
  changes: [
    { id: 'inv', debtId: 'd1', applied: true },
    { id: 'cash', applied: true },
  ],
} as unknown as ReconciliationBatchGarage;

function setup(access: Partial<typeof FULL>, canUpdate = true) {
  return new ReconciliationGarageAccessService(
    { hasAllPermissions: jest.fn().mockResolvedValue(canUpdate) } as never,
    {
      access: jest.fn().mockResolvedValue({ ...FULL, ...access }),
    } as never,
    { require: jest.fn().mockResolvedValue(exported) } as never,
  );
}

describe('ReconciliationGarageAccessService', () => {
  it.each(['invoices', 'bank', 'cash'] as const)(
    'tải lại file cần đủ quyền có lúc xuất: thiếu %s thì 403, kể cả file đã tải lên',
    async (key) => {
      const service = setup({ [key]: false });
      for (const batch of [exported, uploaded]) {
        await expect(
          service.assertCanReadFile('u1', batch),
        ).rejects.toBeInstanceOf(ForbiddenException);
      }
    },
  );

  it('đủ quyền, hoặc lô bản cũ không có phần này: tải được', async () => {
    await setup({}).assertCanReadFile('u1', uploaded);
    await setup({ invoices: false }).assertCanReadFile('u1', {
      ...exported,
      snapshot: {},
    });
  });

  it('gắn hoặc gỡ hóa đơn cần quyền sửa công nợ; lô chỉ có thu chi thì không cần', async () => {
    const service = setup({}, false);
    await expect(
      service.assertCanAllocate('u1', uploaded, ['inv']),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.assertCanAllocate('u1', uploaded),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await service.assertCanAllocate('u1', uploaded, ['cash']);
  });

  it('đổi hoặc gỡ sao kê đã gắn cần quyền sửa thu chi; gắn mới thì không', async () => {
    const batch = {
      ...uploaded,
      changes: [
        { id: 'add', kind: 'LINK_ADD', target: 'MANAGEMENT' },
        { id: 'off', kind: 'LINK_REMOVE', target: 'MANAGEMENT' },
      ],
    } as unknown as ReconciliationBatchGarage;
    const service = setup({}, false);
    await service.assertCanAllocate('u1', batch, ['add']);
    await expect(
      service.assertCanAllocate('u1', batch, ['off']),
    ).rejects.toThrow('sửa thu chi garage');
    await setup({}).assertCanAllocate('u1', batch, ['off']);
  });
});
