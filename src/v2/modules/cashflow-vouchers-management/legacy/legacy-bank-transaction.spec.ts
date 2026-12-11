import type { DataSource, EntityManager } from 'typeorm';

import { ManagementVoucherCodeService } from '../services/management-voucher-code.service';
import { LegacyBankTransactionMirrorService } from './legacy-bank-transaction-mirror.service';
import {
  isCashflowProjectorEnabled,
  LegacyBankTransactionProjectorService,
} from './legacy-bank-transaction-projector.service';
import {
  MIRROR_V2_TO_V1_SQL,
  PROJECT_V1_TO_V2_SQL,
  V1_IDS_BY_IMPORT_BATCH_SQL,
  V1_PROJECT_CANDIDATES_SQL,
} from './legacy-bank-transaction.sql';

describe('LegacyBankTransactionMirrorService (V2 → V1)', () => {
  it('upsert cùng id vào erp_bank_transactions trong manager của lệnh ghi, bỏ id trùng/rỗng', async () => {
    const manager = { query: jest.fn().mockResolvedValue([]) };
    await new LegacyBankTransactionMirrorService().mirror(
      manager as unknown as EntityManager,
      ['a', 'a', '', 'b'],
    );
    expect(manager.query).toHaveBeenCalledWith(MIRROR_V2_TO_V1_SQL, [
      ['a', 'b'],
    ]);
  });

  it('không có id thì không ghi', async () => {
    const manager = { query: jest.fn() };
    await new LegacyBankTransactionMirrorService().mirror(
      manager as unknown as EntityManager,
      [],
    );
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('SQL đổi thời điểm về UTC không tz như V1 và cập nhật khi trùng id', () => {
    expect(MIRROR_V2_TO_V1_SQL).toContain("m.transacted_at AT TIME ZONE 'UTC'");
    expect(MIRROR_V2_TO_V1_SQL).toContain('ON CONFLICT ("id") DO UPDATE');
    expect(MIRROR_V2_TO_V1_SQL).toContain(
      '"is_deleted" = EXCLUDED."is_deleted"',
    );
  });
});

describe('LegacyBankTransactionProjectorService (V1 → V2)', () => {
  const env = process.env.CASHFLOW_V2_PROJECTOR_ENABLED;
  afterEach(() => {
    process.env.CASHFLOW_V2_PROJECTOR_ENABLED = env;
  });

  function setup(candidates: unknown[]) {
    const manager = {
      query: jest.fn((sql: string) =>
        Promise.resolve(sql === V1_PROJECT_CANDIDATES_SQL ? candidates : []),
      ),
    };
    const dataSource = {
      query: jest.fn().mockResolvedValue([{ id: 'n1' }, { id: 'd1' }]),
      transaction: jest.fn(
        (fn: (m: unknown) => unknown): Promise<unknown> =>
          Promise.resolve(fn(manager)),
      ),
    };
    const codes = {
      next: jest
        .fn()
        .mockResolvedValueOnce('BNK-20261112-0007')
        .mockResolvedValueOnce('CSH-20261112-0001'),
    };
    const svc = new LegacyBankTransactionProjectorService(
      dataSource as unknown as DataSource,
      codes as unknown as ManagementVoucherCodeService,
    );
    return { svc, manager, codes, dataSource };
  }

  it('cấp mã cho dòng mới, giữ mã dòng đã có, upsert một lần trong transaction riêng', async () => {
    const { svc, manager, codes } = setup([
      { id: 'n1', sourceType: 'BANK', transDate: '2026-11-12', exists: false },
      { id: 'e1', sourceType: 'BANK', transDate: '2026-11-12', exists: true },
      { id: 'n2', sourceType: 'CASH', transDate: '2026-11-12', exists: false },
    ]);
    await expect(svc.project(['n1', 'e1', 'n2', 'n1'])).resolves.toBe(3);
    expect(manager.query).toHaveBeenCalledWith(V1_PROJECT_CANDIDATES_SQL, [
      ['n1', 'e1', 'n2'],
    ]);
    expect(codes.next).toHaveBeenCalledTimes(2);
    expect(manager.query).toHaveBeenLastCalledWith(PROJECT_V1_TO_V2_SQL, [
      ['n1', 'e1', 'n2'],
      ['BNK-20261112-0007', null, 'CSH-20261112-0001'],
    ]);
  });

  it('cờ CASHFLOW_V2_PROJECTOR_ENABLED=false thì không làm gì', async () => {
    process.env.CASHFLOW_V2_PROJECTOR_ENABLED = 'false';
    const { svc, dataSource } = setup([]);
    await expect(svc.project(['x'])).resolves.toBe(0);
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(isCashflowProjectorEnabled({})).toBe(true);
  });

  it('projectSafely nuốt lỗi để không làm hỏng lệnh V1 đã commit', async () => {
    const { svc, dataSource } = setup([]);
    dataSource.transaction.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.projectSafely(['x'])).resolves.toBeUndefined();
  });

  it('projectImportBatchSafely chiếu mọi dòng của lô (kể cả dòng đã xóa mềm)', async () => {
    const { svc, dataSource } = setup([]);
    const spy = jest.spyOn(svc, 'project').mockResolvedValue(2);
    await svc.projectImportBatchSafely('batch-1');
    expect(dataSource.query).toHaveBeenCalledWith(V1_IDS_BY_IMPORT_BATCH_SQL, [
      'batch-1',
    ]);
    expect(V1_IDS_BY_IMPORT_BATCH_SQL).not.toContain('is_deleted');
    expect(spy).toHaveBeenCalledWith(['n1', 'd1']);
  });

  it('projectImportBatchSafely nuốt lỗi', async () => {
    const { svc, dataSource } = setup([]);
    dataSource.query.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.projectImportBatchSafely('b')).resolves.toBeUndefined();
  });

  it('SQL giữ mã/trạng thái V2 khi đã có, ngày theo giờ VN', () => {
    expect(PROJECT_V1_TO_V2_SQL).toContain('COALESCE(c.code, e.voucher_code)');
    expect(PROJECT_V1_TO_V2_SQL).not.toMatch(/"voucher_code" = EXCLUDED/);
    expect(PROJECT_V1_TO_V2_SQL).not.toMatch(/"status" = EXCLUDED/);
    expect(PROJECT_V1_TO_V2_SQL).toContain(
      "AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date",
    );
  });
});

describe('ManagementVoucherCodeService', () => {
  it('đánh số tiếp theo trong ngày theo nguồn, bỏ mã đã có và mã đã cấp trong lô', async () => {
    const manager = {
      query: jest.fn((sql: string, params: unknown[]) => {
        if (sql.includes('count(*)')) return Promise.resolve([{ count: 2 }]);
        return Promise.resolve(params[0] === 'BNK-20261112-0003' ? [{}] : []);
      }),
    };
    const svc = new ManagementVoucherCodeService();
    const reserved = new Set(['BNK-20261112-0004']);
    await expect(
      svc.next(
        manager as unknown as EntityManager,
        'BANK',
        '2026-11-12',
        reserved,
      ),
    ).resolves.toBe('BNK-20261112-0005');
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('LIKE $1'),
      ['BNK-20261112-%'],
    );
    expect(reserved.has('BNK-20261112-0005')).toBe(true);
  });
});
