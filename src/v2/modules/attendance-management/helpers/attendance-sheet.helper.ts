import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  calendarWorkDays,
  dateOf,
  shiftMonth,
  vnMonth,
} from '@/v2/core/engines/payroll';
import { assertBranchExists } from '@/v2/core/platform/branches';
import { AttendanceSheet } from '../entities/attendance-sheet.entity';

/** Hệ thống nhận công từ tháng này. */
export const FIRST_MONTH = '2027-01';

export const viMonth = (month: string): string =>
  `${month.slice(5, 7)}/${month.slice(0, 4)}`;

export function requireBranch(branchId: string | undefined): string {
  if (!branchId) throw new BadRequestException('Hãy chọn chi nhánh');
  return branchId;
}

/** Nhận tháng từ 01/2027 tới hết tháng sau, để không gõ nhầm năm. */
export function assertMonth(month: string, current = vnMonth()): void {
  if (month < FIRST_MONTH) {
    throw new BadRequestException('Hệ thống chấm công từ tháng 01/2027');
  }
  if (month > shiftMonth(current, 1)) {
    throw new BadRequestException('Chưa tới tháng này, không chấm công được');
  }
}

/** Các thao tác ghi của một chi nhánh chạy lần lượt: sửa ô không chen vào lúc đang chốt. */
export async function lockBranch(
  m: EntityManager,
  branchId: string,
): Promise<void> {
  await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `attendance:${branchId}`,
  ]);
}

export function findSheet(
  m: EntityManager,
  branchId: string,
  month: string,
): Promise<AttendanceSheet | null> {
  return m.findOne(AttendanceSheet, {
    where: { branchId, period: dateOf(month, 1) },
  });
}

export function assertEditable(sheet: AttendanceSheet | null): void {
  if (sheet?.status === 'LOCKED') {
    throw new ConflictException(
      `Bảng công tháng ${viMonth(sheet.period)} đã chốt, hãy bỏ chốt trước khi sửa`,
    );
  }
}

/** Khóa chi nhánh rồi lấy bảng công để ghi; chưa có thì tạo với công chuẩn theo lịch. */
export async function openSheet(
  m: EntityManager,
  branchId: string,
  month: string,
  actorId: string | null,
): Promise<AttendanceSheet> {
  assertMonth(month);
  await assertBranchExists(m, branchId);
  await lockBranch(m, branchId);
  const found = await findSheet(m, branchId, month);
  assertEditable(found);
  return (
    found ??
    m.save(
      m.create(AttendanceSheet, {
        branchId,
        period: dateOf(month, 1),
        standardDays: calendarWorkDays(month),
        status: 'DRAFT',
        createdBy: actorId,
        extraData: {},
      }),
    )
  );
}
