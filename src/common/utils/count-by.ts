import type { ObjectLiteral, Repository } from 'typeorm';

/** Đếm bản ghi chưa xóa mềm theo giá trị của một cột (GROUP BY). */
export async function countBy<E extends ObjectLiteral>(
  repo: Repository<E>,
  field: keyof E & string,
): Promise<Record<string, number>> {
  const rows = await repo
    .createQueryBuilder('h')
    .select(`h.${field}`, 'key')
    .addSelect('COUNT(*)', 'count')
    .where('h.isDeleted = false')
    .groupBy(`h.${field}`)
    .getRawMany<{ key: string | null; count: string }>();
  return Object.fromEntries(
    rows.filter((r) => r.key).map((r) => [r.key as string, Number(r.count)]),
  );
}

/** Tổng một cột số của bản ghi chưa xóa, bỏ chứng từ đã hủy hoặc bị từ chối. */
export async function sumActive<E extends ObjectLiteral>(
  repo: Repository<E>,
  field: keyof E & string,
): Promise<number> {
  const row = await repo
    .createQueryBuilder('h')
    .select(`COALESCE(SUM(h.${field}), 0)`, 'total')
    .where('h.isDeleted = false')
    .andWhere('h.status NOT IN (:...dropped)', {
      dropped: ['CANCELLED', 'REJECTED'],
    })
    .getRawOne<{ total: string }>();
  return Number(row?.total ?? 0);
}
