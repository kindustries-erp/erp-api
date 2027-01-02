import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { PayrollRun, PayrollRunLine } from '../entities/payroll-run.entity';
import { assertMonth, firstDay } from '../helpers/payroll-period.helper';
import { buildSheet } from '../helpers/payroll-sheet.builder';
import {
  loadAttendanceSheet,
  loadBranches,
  loadDisputed,
  loadEmployees,
  loadItems,
  loadPayEntries,
  loadProfiles,
  loadRunJournal,
  loadSetting,
} from '../helpers/payroll.sql';
import type { PayrollBranch, PayrollSheet } from '../payroll.types';

/** Bảng lương của một chi nhánh: chưa chốt thì tính ngay lúc xem, đã chốt thì đọc bản đã lưu. */
@Injectable()
export class PayrollSheetService {
  constructor(private readonly dataSource: DataSource) {}

  async sheet(month: string, branchId: string): Promise<PayrollSheet> {
    assertMonth(month);
    const m = this.dataSource.manager;
    const [branch] = await loadBranches(m, branchId);
    if (!branch) throw new NotFoundException('Không tìm thấy chi nhánh');
    return (
      (await this.locked(m, month, branch)) ?? this.draft(m, month, branch)
    );
  }

  /** Mỗi chi nhánh một dòng; cộng lại là tổng công ty. */
  async overview(month: string, branchId?: string) {
    assertMonth(month);
    const m = this.dataSource.manager;
    const branches = await loadBranches(m, branchId);
    const sheets: PayrollSheet[] = [];
    for (const b of branches) {
      sheets.push(
        (await this.locked(m, month, b)) ?? (await this.draft(m, month, b)),
      );
    }
    return {
      period: month,
      branches: sheets.map((s) => ({
        branch: s.branch,
        runId: s.runId,
        status: s.status,
        lockedAt: s.lockedAt,
        missing: s.missing.length,
        blockers: s.blockers,
        ...s.totals,
      })),
    };
  }

  /** Tính lại từ hồ sơ, công và khoản phát sinh. Lúc chốt gọi trong transaction đã khóa. */
  async draft(
    m: EntityManager,
    month: string,
    branch: PayrollBranch,
  ): Promise<PayrollSheet> {
    // Gọi lần lượt: trong transaction các câu lệnh dùng chung một kết nối
    const setting = await loadSetting(m, month);
    if (!setting) {
      throw new NotFoundException('Chưa khai mức pháp định cho tháng này');
    }
    const sheet = await loadAttendanceSheet(m, month, branch.id);
    const profiles = await loadProfiles(m, month);
    const branches = await loadBranches(m);
    const paid = profiles.filter((p) => p.branchId === branch.id);
    const employees = await loadEmployees(
      m,
      month,
      branch.id,
      paid.map((p) => p.employeeId),
    );
    const ids = employees.map((e) => e.employeeId);
    const entries = await loadPayEntries(m, month, ids);
    const items = await loadItems(m, month, ids);
    const disputed = await loadDisputed(m, month);
    return buildSheet({
      month,
      branch,
      branchNames: new Map(branches.map((b) => [b.id, b.name])),
      setting,
      sheet,
      employees,
      profiles: new Map(profiles.map((p) => [p.employeeId, p])),
      entries,
      items,
      disputed,
    });
  }

  private async locked(
    m: EntityManager,
    month: string,
    branch: PayrollBranch,
  ): Promise<PayrollSheet | null> {
    const run = await m.findOne(PayrollRun, {
      where: { branchId: branch.id, period: firstDay(month), isDeleted: false },
    });
    if (!run) return null;
    const lines = await m.find(PayrollRunLine, { where: { runId: run.id } });
    return {
      period: month,
      branch,
      runId: run.id,
      status: 'LOCKED',
      lockedAt: run.lockedAt,
      standardDays: run.standardDays,
      rules: run.rules,
      lines: lines
        .map((l) => l.detail)
        .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode)),
      missing: [],
      blockers: [],
      totals: run.totals,
      journal: await loadRunJournal(m, run.id),
    };
  }
}
