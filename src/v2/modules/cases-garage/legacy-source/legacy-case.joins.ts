import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { KgaraBranch } from '@/kgara-api-core/entities/kgara_branch.entity';

/**
 * Nối chi nhánh KGara (alias `b`) cho truy vấn có vụ việc alias `c`.
 * Một `external_id` có một dòng chi nhánh cho mỗi `account_key` (MAIN, OJ): join đủ hai cột.
 */
export const joinLegacyBranch = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
): SelectQueryBuilder<T> =>
  qb.leftJoin(
    KgaraBranch,
    'b',
    'b.external_id = c.branch_external_id AND b.account_key = c.account_key',
  );
