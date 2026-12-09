import { countBy, sumActive } from './count-by';

const repoWith = (rows: unknown[], one?: unknown) => {
  const qb: Record<string, jest.Mock> = {};
  for (const name of ['select', 'addSelect', 'where', 'andWhere', 'groupBy'])
    qb[name] = jest.fn(() => qb);
  qb.getRawMany = jest.fn().mockResolvedValue(rows);
  qb.getRawOne = jest.fn().mockResolvedValue(one);
  return { createQueryBuilder: jest.fn(() => qb) } as never;
};

describe('count-by', () => {
  it('countBy đổi hàng GROUP BY thành map số, bỏ khóa rỗng', async () => {
    const repo = repoWith([
      { key: 'DRAFT', count: '2' },
      { key: null, count: '1' },
    ]);
    await expect(countBy(repo, 'status' as never)).resolves.toEqual({
      DRAFT: 2,
    });
  });

  it('sumActive trả số, không có dữ liệu là 0', async () => {
    await expect(
      sumActive(repoWith([], { total: '150.5' }), 'amount' as never),
    ).resolves.toBe(150.5);
    await expect(sumActive(repoWith([]), 'amount' as never)).resolves.toBe(0);
  });
});
