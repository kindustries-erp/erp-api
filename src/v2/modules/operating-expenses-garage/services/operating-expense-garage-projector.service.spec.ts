import type { DataSource } from 'typeorm';

import type { KgaraOperatingExpense } from '@/kgara-api-core/entities/kgara_operating_expense.entity';
import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import {
  OperatingExpenseGarageProjectorService,
  toMoney,
  toProjectedRow,
} from './operating-expense-garage-projector.service';

const PQ = '22222222-2222-4222-8222-222222222222';

const v1 = (over: Partial<KgaraOperatingExpense> = {}) =>
  ({
    id: 'k-1',
    periodYear: 2026,
    periodMonth: 2,
    categoryKey: 'CHI_PHI_TAI_CHINH_KHAC',
    categoryName: 'Phí ngân hàng',
    amount: '120000.5' as unknown as number,
    ojAmount: '0' as unknown as number,
    note: null,
    recurrenceType: 'monthly',
    recurrenceUntilYear: 2026,
    recurrenceUntilMonth: 6,
    recurrenceAnchorId: null,
    sourceCashflowVoucherId: 'v-9',
    createdBy: 'u-1',
    createdAt: new Date('2026-02-01T00:00:00Z'),
    updatedAt: new Date('2026-02-03T00:00:00Z'),
    ...over,
  }) as KgaraOperatingExpense;

describe('toProjectedRow', () => {
  it('giữ id, suy nhóm và ngày đầu kỳ, tiền 2 chữ số, nguồn KGARA_V1, chi nhánh mặc định', () => {
    expect(toProjectedRow(v1(), undefined, [PQ])).toMatchObject({
      id: 'k-1',
      periodStart: '2026-02-01',
      costGroup: OpexCostGroup.FINANCIAL,
      amount: '120000.50',
      ojAmount: '0.00',
      source: OpexSource.KGARA_V1,
      sourceCashflowVoucherId: 'v-9',
      branchIds: [PQ],
      isDeleted: false,
      createdAt: new Date('2026-02-01T00:00:00Z'),
    });
  });

  it('giữ chi nhánh và extraData đã có ở V2', () => {
    const row = toProjectedRow(
      v1(),
      { branchIds: ['b-x'], extraData: { k: 1 } },
      [PQ],
    );
    expect(row.branchIds).toEqual(['b-x']);
    expect(row.extraData).toEqual({ k: 1 });
  });

  it('toMoney xử lý giá trị lạ', () => {
    expect(toMoney('abc')).toBe('0.00');
    expect(toMoney(-5)).toBe('-5.00');
  });
});

function build(opts: {
  v1Rows?: KgaraOperatingExpense[];
  existing?: Array<{ id: string; source: OpexSource; branchIds?: string[] }>;
}) {
  const calls = { upsert: [] as unknown[], softDeleteIds: [] as unknown[] };
  const v2qb: Record<string, jest.Mock> = {};
  for (const n of ['select', 'where', 'andWhere', 'update', 'set']) {
    v2qb[n] = jest.fn((...args: unknown[]) => {
      if (n === 'where' && String(args[0]).startsWith('id IN')) {
        calls.softDeleteIds.push((args[1] as { ids: string[] }).ids);
      }
      return v2qb;
    });
  }
  v2qb.getMany = jest.fn().mockResolvedValue(opts.existing ?? []);
  v2qb.getRawMany = jest.fn().mockResolvedValue([]);
  v2qb.execute = jest.fn(() =>
    Promise.resolve({
      affected:
        (calls.softDeleteIds.at(-1) as string[] | undefined)?.length ?? 0,
    }),
  );
  const v1qb: Record<string, jest.Mock> = {};
  for (const n of ['where', 'andWhere', 'orderBy', 'take']) {
    v1qb[n] = jest.fn(() => v1qb);
  }
  v1qb.getMany = jest.fn().mockResolvedValue(opts.v1Rows ?? []);
  const manager = {
    getRepository: jest.fn((entity: { name: string }) =>
      entity.name === 'KgaraOperatingExpense'
        ? {
            createQueryBuilder: () => v1qb,
            find: jest.fn().mockResolvedValue(opts.v1Rows ?? []),
          }
        : {
            createQueryBuilder: () => v2qb,
            upsert: jest.fn((rows: unknown[]) => {
              calls.upsert.push(...rows);
              return Promise.resolve();
            }),
          },
    ),
    query: jest.fn().mockResolvedValue([{ id: PQ }]),
  };
  const dataSource = {
    transaction: jest.fn((fn: (m: typeof manager) => unknown) => fn(manager)),
  };
  const service = new OperatingExpenseGarageProjectorService(
    dataSource as unknown as DataSource,
  );
  return { service, calls };
}

describe('OperatingExpenseGarageProjectorService', () => {
  it('projectIds: upsert dòng V1 còn, xóa mềm id V1 đã mất', async () => {
    const { service, calls } = build({ v1Rows: [v1()] });
    const res = await service.projectIds(['k-1', 'k-gone', 'k-1']);
    expect(res).toEqual({ upserted: 1, deleted: 1 });
    expect(calls.upsert).toHaveLength(1);
    expect(calls.upsert[0]).toMatchObject({ id: 'k-1', branchIds: [PQ] });
    expect(calls.softDeleteIds).toEqual([['k-gone']]);
  });

  it('không ghi đè dòng NATIVE trùng id', async () => {
    const { service, calls } = build({
      v1Rows: [v1()],
      existing: [{ id: 'k-1', source: OpexSource.NATIVE }],
    });
    const res = await service.projectIds(['k-1']);
    expect(res.upserted).toBe(0);
    expect(calls.upsert).toHaveLength(0);
  });

  it('danh sách rỗng không mở transaction', async () => {
    const { service } = build({});
    await expect(service.projectIds([])).resolves.toEqual({
      upserted: 0,
      deleted: 0,
    });
  });
});
