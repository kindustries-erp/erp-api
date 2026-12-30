import * as ExcelJS from 'exceljs';
import { createDashboardSheet, injectCharts } from '@/v2/core/engines/xlsx';
import {
  type CaseExportMeta,
  type CaseExportRow,
  isCancelledRow,
} from './case-export.types';
import { buildCasesSheet } from './cases-sheet.builder';
import {
  buildDashboardSheet,
  DASHBOARD_SHEET_NAME,
} from './dashboard-sheet.builder';
import { buildLineSheets } from './lines-sheet.builder';
import { buildPnlSheet } from './pnl-sheet.builder';

/** Ghép workbook: Dashboard, bảng kê, lãi lỗ, chi tiết hạng mục. */
export async function buildCaseWorkbook(
  rows: CaseExportRow[],
  meta: CaseExportMeta,
  selectedColumns?: string[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ERP';
  workbook.lastModifiedBy = 'ERP';
  workbook.created = new Date();

  // Tạo trước để đứng đầu file; điền sau khi biết cột của bảng kê.
  const dashboard = createDashboardSheet(workbook, DASHBOARD_SHEET_NAME);
  // Xuất theo bộ lọc phải khớp dòng tổng của bảng: phiếu hủy không cộng.
  const skipCancelled = meta.byCurrentFilter;
  const casesSheet = buildCasesSheet(
    workbook,
    rows,
    selectedColumns,
    skipCancelled,
  );
  buildPnlSheet(workbook, rows, skipCancelled);
  buildLineSheets(workbook, rows, skipCancelled);
  const charts = buildDashboardSheet(
    dashboard,
    skipCancelled ? rows.filter((r) => !isCancelledRow(r)) : rows,
    casesSheet,
    meta,
  );

  const buffer = await workbook.xlsx.writeBuffer();
  return injectCharts(Buffer.from(buffer), DASHBOARD_SHEET_NAME, charts);
}
