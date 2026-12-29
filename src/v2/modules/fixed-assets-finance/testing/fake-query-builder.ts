import type { DataSource } from 'typeorm';
import { fakeManager } from './fake-manager';

/** Query builder giả: mọi hàm nối chuỗi trả về chính nó, kết quả lấy từ `rows`. */
export function fakeListSource(
  rows: unknown[],
  related: Parameters<typeof fakeManager>[0] = {},
  sql: Parameters<typeof fakeManager>[1] = [],
) {
  const db = fakeManager(related, sql);
  const wheres: [unknown, unknown][] = [];
  const chain = (record?: boolean) =>
    jest.fn((text?: unknown, params?: unknown) => {
      if (record) wheres.push([text, params]);
      return qb;
    });
  const qb: Record<string, jest.Mock> = {
    where: chain(true),
    andWhere: chain(true),
    orderBy: chain(),
    addOrderBy: chain(),
    skip: chain(),
    take: chain(),
    getMany: jest.fn().mockResolvedValue(rows),
    getManyAndCount: jest.fn().mockResolvedValue([rows, 41]),
  };
  const dataSource = {
    ...db.dataSource,
    manager: db.manager,
    query: (text: string) => db.manager.query(text),
    getRepository: (entity: { name: string }) => ({
      createQueryBuilder: () => qb,
      find: (options: never) => db.manager.find(entity as never, options),
    }),
  };
  return { dataSource: dataSource as unknown as DataSource, qb, wheres };
}
