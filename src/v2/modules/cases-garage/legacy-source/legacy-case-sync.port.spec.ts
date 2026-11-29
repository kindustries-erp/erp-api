import { KgaraBulkSyncService } from '@/kgara-api-core/services/kgara-bulk-sync.service';
import { KgaraSyncService } from '@/kgara-api-core/kgara-sync.service';
import { LegacyCaseSync } from './legacy-case-sync.port';

function setup() {
  const bulk = {
    start: jest.fn().mockReturnValue({ status: 'running' }),
    getStatus: jest.fn().mockReturnValue({ status: 'idle' }),
  };
  const sync = { syncCaseDetail: jest.fn().mockResolvedValue({}) };
  const services = new Map<unknown, unknown>([
    [KgaraBulkSyncService, bulk],
    [KgaraSyncService, sync],
  ]);
  const moduleRef = { get: jest.fn((token: unknown) => services.get(token)) };
  return {
    port: new LegacyCaseSync(moduleRef as never),
    bulk,
    sync,
    moduleRef,
  };
}

describe('LegacyCaseSync', () => {
  it('chuyển lệnh đồng bộ hàng loạt và trạng thái sang V1, tra toàn app', () => {
    const t = setup();
    expect(t.port.startAll({ scope: 'cases' })).toEqual({ status: 'running' });
    expect(t.port.status()).toEqual({ status: 'idle' });
    expect(t.bulk.start).toHaveBeenCalledWith({ scope: 'cases' });
    expect(t.moduleRef.get).toHaveBeenCalledWith(KgaraBulkSyncService, {
      strict: false,
    });
  });

  it('đồng bộ một phiếu đúng chi nhánh, mã KGara và tài khoản', async () => {
    const t = setup();
    await t.port.syncDetail('DV1', 'EXT1', 'OJ');
    expect(t.sync.syncCaseDetail).toHaveBeenCalledWith('DV1', 'EXT1', 'OJ');
  });
});
