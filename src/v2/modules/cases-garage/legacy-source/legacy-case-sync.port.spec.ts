import { KgaraBulkSyncService } from '@/kgara-api-core/services/kgara-bulk-sync.service';
import { KgaraSyncService } from '@/kgara-api-core/kgara-sync.service';
import { DataSource } from 'typeorm';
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
  const branches = {
    find: jest.fn().mockResolvedValue([
      { externalId: 'DV1', accountKey: 'MAIN', name: 'CN 1', code: 'C1' },
      { externalId: 'DV1', accountKey: 'OJ', name: 'CN 1 OJ', code: 'C1' },
    ]),
  };
  services.set(DataSource, { getRepository: () => branches });
  const moduleRef = { get: jest.fn((token: unknown) => services.get(token)) };
  return {
    port: new LegacyCaseSync(moduleRef as never),
    bulk,
    sync,
    moduleRef,
    branches,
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

  it('tên chi nhánh khớp cả mã lẫn tài khoản', async () => {
    const t = setup();
    await expect(
      t.port.branchNames([{ branchExternalId: 'DV1', accountKey: 'OJ' }]),
    ).resolves.toEqual([
      {
        branchExternalId: 'DV1',
        accountKey: 'OJ',
        name: 'CN 1 OJ',
        code: 'C1',
      },
    ]);
  });

  it('không có chi nhánh nào thì không truy vấn', async () => {
    const t = setup();
    await expect(t.port.branchNames([])).resolves.toEqual([]);
    expect(t.branches.find).not.toHaveBeenCalled();
  });

  it('đồng bộ một phiếu đúng chi nhánh, mã KGara và tài khoản', async () => {
    const t = setup();
    await t.port.syncDetail('DV1', 'EXT1', 'OJ');
    expect(t.sync.syncCaseDetail).toHaveBeenCalledWith('DV1', 'EXT1', 'OJ');
  });
});
