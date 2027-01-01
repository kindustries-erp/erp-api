import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { dateOf, shiftMonth, vnMonth } from '@/v2/core/engines/payroll';

export const FIRST_MONTH = '2027-01';

export const viMonth = (month: string): string =>
  `${month.slice(5, 7)}/${month.slice(0, 4)}`;

export function requireBranch(branchId: string | undefined): string {
  if (!branchId) throw new BadRequestException('Hãy chọn chi nhánh');
  return branchId;
}

export function assertMonth(month: string, current = vnMonth()): void {
  if (month < FIRST_MONTH) {
    throw new BadRequestException('Hệ thống tính lương từ tháng 01/2027');
  }
  if (month > shiftMonth(current, 12)) {
    throw new BadRequestException('Tháng này còn quá xa');
  }
}

/** Khóa theo chi nhánh, luôn theo thứ tự id để hai người không chờ nhau mãi. */
export async function lockBranches(
  m: EntityManager,
  scope: 'payroll' | 'attendance',
  branchIds: (string | null | undefined)[],
): Promise<void> {
  const ids = [...new Set(branchIds.filter((id): id is string => !!id))].sort();
  for (const id of ids) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `${scope}:${id}`,
    ]);
  }
}

/** Tháng chốt lương mới nhất của các chi nhánh, `YYYY-MM`. */
export async function latestLocked(
  m: EntityManager,
  branchIds: string[],
): Promise<string | null> {
  const [row] = (await m.query(
    `SELECT to_char(max(period), 'YYYY-MM') AS month FROM payroll_runs_finance
      WHERE branch_id = ANY($1::uuid[]) AND is_deleted = false`,
    [branchIds],
  )) as { month: string | null }[];
  return row?.month ?? null;
}

/** Từ tháng này trở đi chi nhánh chưa chốt lương thì mới được sửa hồ sơ và khoản phát sinh. */
export async function assertOpenFrom(
  m: EntityManager,
  branchIds: string[],
  month: string,
): Promise<void> {
  const latest = await latestLocked(m, branchIds);
  if (latest && latest >= month) {
    throw new ConflictException(
      `Đã chốt lương tháng ${viMonth(latest)}. Hãy bỏ chốt, hoặc chọn từ tháng ${viMonth(shiftMonth(latest, 1))}`,
    );
  }
}

export const firstDay = (month: string): string => dateOf(month, 1);
