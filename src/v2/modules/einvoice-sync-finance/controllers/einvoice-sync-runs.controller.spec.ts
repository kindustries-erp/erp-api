import { firstValueFrom, take, toArray } from 'rxjs';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { EinvoiceSyncProgress } from '../services/einvoice-sync-progress.service';
import type { EinvoiceSyncRunsQuery } from '../services/einvoice-sync-runs.query';
import { EinvoiceSyncRunsController } from './einvoice-sync-runs.controller';

describe('EinvoiceSyncRunsController', () => {
  const runs = {
    list: jest.fn().mockResolvedValue({ items: [], pagination: {} }),
    findOne: jest.fn().mockResolvedValue({ id: 'r1' }),
    lines: jest.fn().mockResolvedValue({ items: [], pagination: {} }),
  };
  const progress = new EinvoiceSyncProgress();
  const ctrl = new EinvoiceSyncRunsController(
    runs as unknown as EinvoiceSyncRunsQuery,
    progress,
  );

  it('route V2 đúng chuẩn và mọi handler cần quyền invoices:read', () => {
    expect(Reflect.getMetadata('path', EinvoiceSyncRunsController)).toBe(
      'api/v2/einvoice-sync-finance',
    );
    for (const name of ['list', 'stream', 'findOne', 'lines'] as const) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl[name])).toEqual([
        { resource: ErpResource.INVOICES, action: ErpAction.READ },
      ]);
    }
  });

  it('ủy quyền list/findOne/lines cho query service', async () => {
    await ctrl.list({ status: 'running' });
    await ctrl.findOne('r1');
    await ctrl.lines('r1', { afterSeq: 3 });
    expect(runs.list).toHaveBeenCalledWith({ status: 'running' });
    expect(runs.findOne).toHaveBeenCalledWith('r1');
    expect(runs.lines).toHaveBeenCalledWith('r1', { afterSeq: 3 });
  });

  it('stream: dòng Connected rồi chuyển tiếp sự kiện có seq', async () => {
    const events = firstValueFrom(ctrl.stream().pipe(take(2), toArray()));
    progress.emit({
      type: 'bulk',
      runId: 'r1',
      total: 1,
      current: 1,
      message: 'x',
      completed: false,
    });
    const [connected, ev] = await events;
    expect(JSON.parse(connected.data as string).message).toBe('Connected');
    expect(JSON.parse(ev.data as string)).toMatchObject({
      runId: 'r1',
      seq: 1,
    });
  });
});
