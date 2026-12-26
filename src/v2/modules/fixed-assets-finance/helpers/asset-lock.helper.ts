import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FixedAsset } from '../entities/fixed-asset.entity';
import {
  addMonths,
  lastDayOf,
  monthOf,
  vnToday,
} from '../engines/period.engine';

const viMonth = (period: string) =>
  `${period.slice(5, 7)}/${period.slice(0, 4)}`;

export async function lockAsset(
  m: EntityManager,
  id: string,
): Promise<FixedAsset> {
  const asset = await m.findOne(FixedAsset, {
    where: { id, isDeleted: false },
    lock: { mode: 'pessimistic_write' },
  });
  if (!asset) throw new NotFoundException('Không tìm thấy tài sản');
  return asset;
}

/** Tuần tự hóa thao tác theo chi nhánh: chốt kỳ, đưa vào dùng và biến động không chen nhau. */
export async function lockBranches(
  m: EntityManager,
  branchIds: (string | null | undefined)[],
): Promise<void> {
  const ids = [...new Set(branchIds.filter((id): id is string => !!id))].sort();
  for (const id of ids) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `fixed-assets:${id}`,
    ]);
  }
}

/** Chi nhánh đã chốt kỳ từ tháng này trở đi thì không thêm tài sản vào tháng đó được nữa. */
export async function assertPeriodOpen(
  m: EntityManager,
  branchId: string,
  period: string,
): Promise<void> {
  const [run] = (await m.query(
    `SELECT to_char(max(period), 'YYYY-MM-DD') AS period FROM fixed_asset_runs_finance
      WHERE branch_id = $1 AND period >= $2 AND is_deleted = false`,
    [branchId, period],
  )) as { period: string | null }[];
  if (run?.period) {
    throw new ConflictException(
      `Chi nhánh đã chốt khấu hao tháng ${viMonth(run.period)}. Hãy bỏ chốt hoặc chọn tháng sau`,
    );
  }
}

/** Cho nhập trước tối đa tới hết tháng sau, để chuẩn bị số trước kỳ mà không gõ nhầm năm. */
export function assertNotTooFar(day: string, today = vnToday()): void {
  if (day > lastDayOf(addMonths(monthOf(today), 1))) {
    throw new BadRequestException('Ngày không được quá hết tháng sau');
  }
}

export { viMonth };
