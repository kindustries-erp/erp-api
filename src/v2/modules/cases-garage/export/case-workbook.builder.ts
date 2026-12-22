import * as ExcelJS from 'exceljs';
import { createDashboardSheet, injectCharts } from '@/v2/core/engines/xlsx';
import type { CaseExportMeta, CaseExportRow } from './case-export.types';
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
  const casesSheet = buildCasesSheet(workbook, rows, selectedColumns);
  buildPnlSheet(workbook, rows);
  buildLineSheets(workbook, rows);
  const charts = buildDashboardSheet(dashboard, rows, casesSheet, meta);

  const buffer = await workbook.xlsx.writeBuffer();
  return injectCharts(Buffer.from(buffer), DASHBOARD_SHEET_NAME, charts);
}
