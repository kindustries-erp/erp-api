import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { AttendanceBranch, AttendanceGrid } from '../attendance.types';
import { buildGrid } from '../helpers/attendance-grid.helper';
import { assertMonth, findSheet } from '../helpers/attendance-sheet.helper';
import {
  loadBranches,
  loadEntries,
  loadMembers,
} from '../helpers/attendance.sql';

/** Đọc bảng công: lưới một chi nhánh và tổng hợp các chi nhánh. */
@Injectable()
export class AttendanceQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async grid(month: string, branchId: string): Promise<AttendanceGrid> {
    assertMonth(month);
    const m = this.dataSource.manager;
    const [branch] = await loadBranches(m, branchId);
    if (!branch) throw new NotFoundException('Không tìm thấy chi nhánh');
    return this.gridOf(m, month, branch);
  }

  /** Mỗi chi nhánh một dòng. Người làm nhiều nơi chỉ đếm một lần ở tổng số người. */
  async overview(month: string, branchId?: string) {
    assertMonth(month);
    const m = this.dataSource.manager;
    const branches = await loadBranches(m, branchId);
    const grids = await Promise.all(
      branches.map((branch) => this.gridOf(m, month, branch)),
    );
    const people = new Set(
      grids.flatMap((g) => g.members.map((r) => r.employeeId)),
    );
    return {
      period: month,
      employeeTotal: people.size,
      unassigned: branchId ? 0 : await this.unassigned(m),
      branches: grids.map((g) => ({
        branch: g.branch,
        sheetId: g.sheetId,
        status: g.status,
        lockedAt: g.lockedAt,
        standardDays: g.standardDays,
        employeeCount: g.members.length,
        ...g.totals,
      })),
    };
  }

  private async gridOf(
    m: EntityManager,
    month: string,
    branch: AttendanceBranch,
  ): Promise<AttendanceGrid> {
    const [sheet, members] = await Promise.all([
      findSheet(m, branch.id, month),
      loadMembers(m, month, branch.id),
    ]);
    const entries = await loadEntries(
      m,
      month,
      members.map((r) => r.employeeId),
    );
    return buildGrid(month, branch, sheet, members, entries);
  }

  /** Nhân viên đang làm chưa gán chi nhánh nào nên không nằm trong bảng công nào. */
  private async unassigned(m: EntityManager): Promise<number> {
    const [row] = (await m.query(
      `SELECT count(*)::int AS count FROM employees_management
        WHERE is_deleted = false AND status = 'ACTIVE' AND cardinality(branch_ids) = 0`,
    )) as { count: number }[];
    return row?.count ?? 0;
  }
}
