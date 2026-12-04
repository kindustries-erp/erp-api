import type { EntityManager } from 'typeorm';

import { KgaraOperatingExpense } from '@/kgara-api-core/entities/kgara_operating_expense.entity';
import type { Period } from '../rules/recurrence.rules';

/** Khoảng kỳ (gồm hai đầu); thiếu đầu nào thì không giới hạn đầu đó. */
export interface OpexPeriodRange {
  from?: Period;
  to?: Period;
}

/**
 * Cửa duy nhất đọc bảng V1 `kgara_operating_expenses` trong module V2. Chỉ đọc.
 * Module V2 không import V1 ở chỗ khác, để sau này tắt V1 chỉ phải gỡ thư mục này.
 */
export class LegacyOpexReader {
  constructor(private readonly manager: EntityManager) {}

  findByIds(ids: string[]): Promise<KgaraOperatingExpense[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.repo()
      .createQueryBuilder('k')
      .where('k.id IN (:...ids)', { ids })
      .getMany();
  }

  findByVoucher(voucherId: string): Promise<KgaraOperatingExpense[]> {
    return this.repo().find({
      where: { sourceCashflowVoucherId: voucherId },
    });
  }

  /** Một trang dòng V1 trong khoảng kỳ, sắp theo id để phân trang ổn định. */
  findPage(
    range: OpexPeriodRange,
    afterId: string | null,
    limit: number,
  ): Promise<KgaraOperatingExpense[]> {
    const qb = this.repo().createQueryBuilder('k').orderBy('k.id', 'ASC');
    applyRange(qb, range);
    if (afterId) qb.andWhere('k.id > :afterId', { afterId });
    return qb.take(limit).getMany();
  }

  private repo() {
    return this.manager.getRepository(KgaraOperatingExpense);
  }
}

/** Lọc khoảng kỳ trên cặp cột năm/tháng (`alias.periodYear`, `alias.periodMonth`). */
export function applyRange(
  qb: { andWhere: (sql: string, params?: object) => unknown },
  range: OpexPeriodRange,
  alias = 'k',
): void {
  const idx = `(${alias}.periodYear * 12 + ${alias}.periodMonth - 1)`;
  if (range.from) {
    qb.andWhere(`${idx} >= :fromIdx`, {
      fromIdx: range.from.year * 12 + range.from.month - 1,
    });
  }
  if (range.to) {
    qb.andWhere(`${idx} <= :toIdx`, {
      toIdx: range.to.year * 12 + range.to.month - 1,
    });
  }
}
