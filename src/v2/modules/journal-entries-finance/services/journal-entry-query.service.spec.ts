import type { Repository } from 'typeorm';

import type { JournalEntryEntity } from '../entities/journal-entry.entity';
import { JournalEntryQueryService } from './journal-entry-query.service';

/** Query builder giả: ghi lại điều kiện lọc, mọi lệnh khác trả lại chính nó. */
function setup() {
  const wheres: { sql: string; params?: Record<string, unknown> }[] = [];
  const qb: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_target, key: string) => {
        if (key === 'then') return undefined;
        if (key === 'andWhere' || key === 'where') {
          return (sql: unknown, params?: Record<string, unknown>) => {
            if (typeof sql === 'string') wheres.push({ sql, params });
            return qb;
          };
        }
        if (key.startsWith('get')) return () => Promise.resolve([]);
        return () => qb;
      },
    },
  );
  const repo = { createQueryBuilder: jest.fn(() => qb) };
  const service = new JournalEntryQueryService(
    repo as unknown as Repository<JournalEntryEntity>,
  );
  const branchClause = () =>
    wheres.find(({ sql }) => sql.includes('e.branchIds'));
  return { service, branchClause };
}

const run = (
  service: JournalEntryQueryService,
  branchId: string | undefined,
  strict: boolean,
) =>
  service
    .findColumnOptions('status', undefined, 1, 20, undefined, branchId, strict)
    .catch(() => undefined);

describe('JournalEntryQueryService: lọc theo chi nhánh', () => {
  it('mặc định kèm bút toán chưa gán chi nhánh', async () => {
    const { service, branchClause } = setup();
    await run(service, 'b-dt', false);
    expect(branchClause()).toEqual({
      sql: '(cardinality(e.branchIds) = 0 OR :branchId = ANY(e.branchIds))',
      params: { branchId: 'b-dt' },
    });
  });

  it('lọc chặt (trang trong nhóm đơn vị, quyền giới hạn) chỉ lấy đúng chi nhánh', async () => {
    const { service, branchClause } = setup();
    await run(service, 'b-dt', true);
    expect(branchClause()).toEqual({
      sql: ':branchId = ANY(e.branchIds)',
      params: { branchId: 'b-dt' },
    });
  });

  it('không có chi nhánh thì không lọc', async () => {
    const { service, branchClause } = setup();
    await run(service, undefined, true);
    expect(branchClause()).toBeUndefined();
  });
});
