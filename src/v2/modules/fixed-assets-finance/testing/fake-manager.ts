import type { DataSource, EntityManager } from 'typeorm';
import type { FixedAsset } from '../entities/fixed-asset.entity';

type Row = Record<string, any>;
type EntityClass = { name: string };

/** Kho giả trong bộ nhớ cho spec: `rows` theo tên entity, `sql` theo đoạn chữ có trong câu lệnh. */
export function fakeManager(
  rows: Record<string, Row[]> = {},
  sql: [string, unknown[]][] = [],
) {
  const saved: Row[] = [];
  const inserted: Row[] = [];
  const matches = (row: Row, where: Row) =>
    Object.entries(where).every(
      ([key, want]) =>
        row[key] === want ||
        (Array.isArray(want?.value) && want.value.includes(row[key])),
    );
  const of = (entity: EntityClass, where: Row) =>
    (rows[entity.name] ?? []).filter((r) => matches(r, where));
  const manager = {
    findOne: jest.fn((e: EntityClass, o: { where: Row }) =>
      Promise.resolve(of(e, o.where)[0] ?? null),
    ),
    find: jest.fn((e: EntityClass, o: { where: Row }) =>
      Promise.resolve(of(e, o.where)),
    ),
    create: jest.fn((_e: EntityClass, row: Row) => ({ ...row })),
    save: jest.fn((first: Row, second?: Row | Row[]) => {
      const target = second ?? first;
      for (const row of Array.isArray(target) ? target : [target]) {
        row.id ??= 'new-id';
        saved.push(row);
      }
      return Promise.resolve(target);
    }),
    insert: jest.fn((_e: EntityClass, list: Row[]) => {
      inserted.push(...list);
      return Promise.resolve();
    }),
    update: jest.fn((e: EntityClass, where: Row) =>
      Promise.resolve({ affected: of(e, where).length }),
    ),
    delete: jest.fn(() => Promise.resolve()),
    query: jest.fn((text: string) =>
      Promise.resolve(sql.find(([part]) => text.includes(part))?.[1] ?? []),
    ),
  };
  const dataSource = {
    manager,
    query: manager.query,
    transaction: (work: (m: unknown) => unknown) => work(manager),
  };
  return {
    manager: manager as unknown as EntityManager,
    dataSource: dataSource as unknown as DataSource,
    queries: () => manager.query.mock.calls.map(([text]) => text),
    saved,
    inserted,
  };
}

/** Thẻ 1.200.000, 12 tháng, đang dùng từ 01/2027, chưa trích. */
export const assetRow = (over: Partial<FixedAsset> = {}): FixedAsset =>
  ({
    id: 'a1',
    assetCode: 'TSCD-1',
    name: 'Máy nén',
    assetClass: 'FIXED_ASSET',
    branchId: 'pq',
    status: 'IN_USE',
    sourceType: 'PURCHASE',
    invoiceFlag: 1,
    originalCost: 1_200_000,
    accumulated: 0,
    months: 12,
    monthlyAmount: 100_000,
    chargedMonths: 0,
    chargedThrough: null,
    startPeriod: '2027-01-01',
    inUseDate: '2027-01-05',
    assetAccountId: 'tk211',
    accumulatedAccountId: 'tk214',
    expenseAccountId: 'tk6424',
    holderName: null,
    location: null,
    isDeleted: false,
    ...over,
  }) as FixedAsset;
