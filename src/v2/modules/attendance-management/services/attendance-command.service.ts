import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { vnMonth } from '@/v2/core/engines/payroll';
import type { CellInput } from '../attendance.types';
import { AttendanceSheet } from '../entities/attendance-sheet.entity';
import { writeCells } from '../helpers/attendance-cells.helper';
import {
  lockBranch,
  openSheet,
  viMonth,
} from '../helpers/attendance-sheet.helper';

/** Sửa ô công, công chuẩn; chốt và bỏ chốt bảng công của một chi nhánh. */
@Injectable()
export class AttendanceCommandService {
  constructor(private readonly dataSource: DataSource) {}

  saveCells(
    month: string,
    branchId: string,
    cells: CellInput[],
    actorId: string | null,
  ): Promise<{ saved: number; removed: number }> {
    return this.dataSource.transaction(async (m) => {
      const sheet = await openSheet(m, branchId, month, actorId);
      return writeCells(m, sheet, cells, { actorId, source: 'MANUAL' });
    });
  }

  setStandardDays(
    month: string,
    branchId: string,
    standardDays: number,
    actorId: string | null,
  ): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const sheet = await openSheet(m, branchId, month, actorId);
      sheet.standardDays = standardDays;
      await m.save(sheet);
      return { id: sheet.id };
    });
  }

  /** Chốt công. Tháng trước còn mở thì phải chốt trước, để kỳ lương chạy theo thứ tự. */
  lock(
    month: string,
    branchId: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    if (month > vnMonth()) {
      throw new BadRequestException('Chưa tới tháng này, không chốt được');
    }
    return this.dataSource.transaction(async (m) => {
      const sheet = await openSheet(m, branchId, month, actorId);
      const [{ entries, earlier }] = (await m.query(
        `SELECT (SELECT count(*)::int FROM attendance_entries_management WHERE sheet_id = $1) AS entries,
                (SELECT to_char(min(s.period), 'YYYY-MM-DD') FROM attendance_sheets_management s
                  WHERE s.branch_id = $2 AND s.period < $3::date AND s.status = 'DRAFT'
                    AND EXISTS (SELECT 1 FROM attendance_entries_management a WHERE a.sheet_id = s.id)) AS earlier`,
        [sheet.id, branchId, sheet.period],
      )) as { entries: number; earlier: string | null }[];
      if (!entries) {
        throw new BadRequestException('Bảng công chưa có ô nào để chốt');
      }
      if (earlier) {
        throw new ConflictException(
          `Hãy chốt bảng công tháng ${viMonth(earlier)} trước`,
        );
      }
      Object.assign(sheet, {
        status: 'LOCKED',
        lockedBy: actorId,
        lockedAt: new Date(),
      });
      await m.save(sheet);
      return { id: sheet.id };
    });
  }

  /** Bỏ chốt: chỉ tháng mới nhất đã chốt của chi nhánh, bắt buộc lý do. */
  reopen(
    id: string,
    reason: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const found = await this.findById(m, id);
      await lockBranch(m, found.branchId);
      const sheet = await this.findById(m, id);
      if (sheet.status !== 'LOCKED') {
        throw new ConflictException('Bảng công này chưa chốt');
      }
      const [{ later }] = (await m.query(
        `SELECT count(*)::int AS later FROM attendance_sheets_management
          WHERE branch_id = $1 AND period > $2::date AND status = 'LOCKED'`,
        [sheet.branchId, sheet.period],
      )) as { later: number }[];
      if (later) {
        throw new ConflictException('Chỉ bỏ chốt được tháng mới nhất');
      }
      const [{ paid }] = (await m.query(
        `SELECT count(*)::int AS paid FROM payroll_run_lines_finance l
           JOIN payroll_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
          WHERE l.period = $2::date AND (r.branch_id = $1 OR EXISTS (
            SELECT 1 FROM attendance_entries_management a
             WHERE a.sheet_id = $3 AND a.employee_id = l.employee_id))`,
        [sheet.branchId, sheet.period, sheet.id],
      )) as { paid: number }[];
      if (paid) {
        throw new ConflictException(
          `Lương tháng ${viMonth(sheet.period)} đã chốt theo bảng công này, hãy bỏ chốt lương trước`,
        );
      }
      Object.assign(sheet, {
        status: 'DRAFT',
        lockedBy: null,
        lockedAt: null,
        reopenedBy: actorId,
        reopenedAt: new Date(),
        reopenReason: reason.trim(),
      });
      await m.save(sheet);
      return { id };
    });
  }

  private async findById(
    m: EntityManager,
    id: string,
  ): Promise<AttendanceSheet> {
    const sheet = await m.findOne(AttendanceSheet, { where: { id } });
    if (!sheet) throw new NotFoundException('Không tìm thấy bảng công');
    return sheet;
  }
}
