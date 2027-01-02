import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { daysInMonth, parseAttendanceCell } from '@/v2/core/engines/payroll';
import {
  AbstractXlsxImportService,
  ImportErrorCode,
  type ImportParsedRow,
  type ImportRowError,
  type ImportUploadedFile,
} from '@/v2/core/engines/xlsx';
import type { AttendanceGrid, CellInput } from '../attendance.types';
import { writeCells } from '../helpers/attendance-cells.helper';
import {
  assertEditable,
  assertMonth,
  findSheet,
  openSheet,
} from '../helpers/attendance-sheet.helper';
import { AttendanceQueryService } from '../services/attendance-query.service';
import {
  ATTENDANCE_SCHEMA,
  dayKey,
  IMPORT_DAYS,
  LEGEND_SHEET,
  TEMPLATE_SHEET,
  templateRowOf,
  type AttendanceImportRow,
} from './attendance-import.schema';

export interface AttendanceImportCtx {
  month: string;
  branchId: string;
  actorId: string | null;
}

type Row = ImportParsedRow<AttendanceImportRow>;

/** Nạp bảng công từ Excel: mỗi nhân viên một dòng, mỗi ngày một cột. Nạp lại thì ghi đè đúng ô. */
@Injectable()
export class AttendanceImportService extends AbstractXlsxImportService<
  AttendanceImportRow,
  AttendanceImportCtx,
  { saved: number; employees: number }
> {
  protected readonly schema = ATTENDANCE_SCHEMA;

  constructor(
    private readonly dataSource: DataSource,
    private readonly query: AttendanceQueryService,
  ) {
    super();
  }

  async import(
    file: ImportUploadedFile,
    dryRun: boolean,
    ctx: AttendanceImportCtx,
  ) {
    assertMonth(ctx.month);
    assertEditable(
      await findSheet(this.dataSource.manager, ctx.branchId, ctx.month),
    );
    const outcome = await this.run(file, { dryRun, ctx });
    const preview = 'result' in outcome ? outcome.preview : outcome;
    return {
      dryRun: preview.dryRun,
      totalRows: preview.totalRows,
      errorCount: preview.errorCount,
      warningCount: preview.warningCount,
      errors: preview.errors,
      warnings: preview.warnings,
      employees: preview.summary?.employees ?? 0,
      cells: preview.summary?.cells ?? 0,
    };
  }

  async template(month: string, branchId: string): Promise<Buffer> {
    const grid = await this.query.grid(month, branchId);
    return this.buildTemplate({
      sheetName: TEMPLATE_SHEET,
      exampleRows: grid.members.map(templateRowOf),
      referenceSheets: [LEGEND_SHEET],
    });
  }

  protected async validateBusiness(
    rows: Row[],
    ctx: AttendanceImportCtx,
  ): Promise<ImportRowError[]> {
    const grid = await this.query.grid(ctx.month, ctx.branchId);
    const members = new Map(
      grid.members.map((m) => [m.employeeCode.toUpperCase(), m]),
    );
    const last = daysInMonth(ctx.month);
    return rows.flatMap(({ rowNumber, data }) => {
      const issue = (
        key: string,
        column: string,
        message: string,
        severity: 'error' | 'warning' = 'error',
      ): ImportRowError => ({
        row: rowNumber,
        key,
        column,
        code: ImportErrorCode.BUSINESS,
        message,
        severity,
      });
      const member = members.get(data.employeeCode);
      if (!member) {
        return [
          issue(
            'employeeCode',
            'Mã nhân viên',
            `${data.employeeCode} không có trong Nhân sự của chi nhánh, dòng này sẽ không được nạp`,
            'warning',
          ),
        ];
      }
      const elsewhere = new Map(
        member.cells.flatMap((c) =>
          c.elsewhere ? [[c.day, c.elsewhere]] : [],
        ),
      );
      return IMPORT_DAYS.filter((day) => data[dayKey(day)]).flatMap((day) => {
        if (day > last) {
          return [
            issue(dayKey(day), String(day), 'Tháng này không có ngày đó'),
          ];
        }
        const branch = elsewhere.get(day);
        return branch
          ? [issue(dayKey(day), String(day), `Đã chấm ở ${branch}`)]
          : [];
      });
    });
  }

  protected async summarize(
    rows: Row[],
    ctx: AttendanceImportCtx,
  ): Promise<Record<string, number>> {
    const grid = await this.query.grid(ctx.month, ctx.branchId);
    const cells = toCells(rows, grid);
    return {
      employees: new Set(cells.map((c) => c.employeeId)).size,
      cells: cells.length,
    };
  }

  protected async commit(
    rows: Row[],
    ctx: AttendanceImportCtx,
  ): Promise<{ saved: number; employees: number }> {
    const grid = await this.query.grid(ctx.month, ctx.branchId);
    const cells = toCells(rows, grid);
    return this.dataSource.transaction(async (m) => {
      const sheet = await openSheet(m, ctx.branchId, ctx.month, ctx.actorId);
      const { saved } = await writeCells(m, sheet, cells, {
        actorId: ctx.actorId,
        source: 'IMPORT',
      });
      return { saved, employees: new Set(cells.map((c) => c.employeeId)).size };
    });
  }
}

/** Đổi các dòng của file thành ô công; bỏ qua người không thuộc chi nhánh và ô trống. */
export function toCells(rows: Row[], grid: AttendanceGrid): CellInput[] {
  const ids = new Map(
    grid.members.map((m) => [m.employeeCode.toUpperCase(), m.employeeId]),
  );
  return rows.flatMap(({ data }) => {
    const employeeId = ids.get(data.employeeCode);
    if (!employeeId) return [];
    return IMPORT_DAYS.flatMap((day) => {
      const raw = data[dayKey(day)];
      const cell = raw ? parseAttendanceCell(raw) : null;
      return cell ? [{ employeeId, day, ...cell, rawValue: raw }] : [];
    });
  });
}
