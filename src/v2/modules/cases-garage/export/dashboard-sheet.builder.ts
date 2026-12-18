import type * as ExcelJS from 'exceljs';
import {
  DASHBOARD_COLUMNS,
  rowAfterCharts,
  setDashboardPrintArea,
  writeDashboardHeader,
  writeKpiCards,
  type DashboardKpi,
  type XlsxChartSpec,
} from '@/v2/core/engines/xlsx';
import type { CaseExportMeta, CaseExportRow } from './case-export.types';
import {
  CASES_SHEET_NAME,
  type CasesSheetSummary,
} from './cases-sheet.builder';
import { columnLetterOf, FIRST_DATA_ROW } from './excel-table';
import { buildDashboardCharts } from './dashboard-charts';
import {
  buildSeries,
  chooseBucketUnit,
  countVehicles,
  rankByRevenue,
  spanInDays,
  toDashboardRow,
  type DashboardRow,
} from './dashboard-data';

export const DASHBOARD_SHEET_NAME = 'Dashboard';
const TOP_CUSTOMERS = 10;

const BASIS_LABEL: Record<CaseExportMeta['dateBasis'], string> = {
  completion: 'ngày kết thúc',
  received: 'ngày tiếp nhận',
  issued: 'ngày phát sinh',
};

const FOOTNOTE =
  'Doanh thu, chi phí, lợi nhuận và còn phải thu chỉ tính cho phiếu hoàn thành. Đã thu, đã trả lấy từ cấn trừ gắn phiếu dịch vụ. Dự thu là phiếu thu dự kiến chưa thu; dự chi là phiếu chi chờ duyệt và đã duyệt; phiếu đã hủy không tính. Các số tính theo tập phiếu trong bảng kê nên có thể khác báo cáo kỳ theo ngày chứng từ thu chi.';

const day = (v: string | undefined) =>
  v ? v.split('-').reverse().join('/') : '...';

/** KPI là công thức tham chiếu sheet bảng kê; cột không được xuất thì ghi thẳng số. */
function buildKpis(
  rows: CaseExportRow[],
  dashboardRows: DashboardRow[],
  sheet: CasesSheetSummary,
): DashboardKpi[] {
  const range = (key: string) => {
    const i = sheet.columns.findIndex((c) => c.key === key);
    if (i < 0) return null;
    const letter = columnLetterOf(i + 1);
    return `'${CASES_SHEET_NAME}'!${letter}${FIRST_DATA_ROW}:${letter}${sheet.lastRow}`;
  };
  const total = (of: (r: CaseExportRow) => number | null) =>
    rows.reduce((s, r) => s + (of(r) ?? 0), 0);
  const kpi = (
    label: string,
    key: string,
    of: (r: CaseExportRow) => number | null,
  ): DashboardKpi => {
    const ref = range(key);
    const result = total(of);
    return {
      label,
      value: ref ? { formula: `SUM(${ref})`, result } : result,
    };
  };
  const revenue = total((r) => r.item.revenue);
  const ratio = revenue > 0 ? total((r) => r.item.profit) / revenue : 0;
  const revenueRef = range('revenue');
  const profitRef = range('profit');
  return [
    {
      label: `SỐ XE (${rows.length} lệnh)`,
      value: countVehicles(dashboardRows),
    },
    kpi('DOANH THU', 'revenue', (r) => r.item.revenue),
    kpi('CHI PHÍ', 'cost', (r) => r.item.cost),
    kpi('LỢI NHUẬN', 'profit', (r) => r.item.profit),
    {
      label: 'BIÊN LỢI NHUẬN',
      numFmt: '0.0%',
      value:
        revenueRef && profitRef
          ? {
              formula: `IF(SUM(${revenueRef})>0,SUM(${profitRef})/SUM(${revenueRef}),0)`,
              result: ratio,
            }
          : ratio,
    },
    kpi('ĐÃ THU', 'paidAmount', (r) => r.item.paidAmount),
    kpi('DỰ THU', 'expectedIn', (r) => r.extra.expectedIn),
    kpi('CÒN PHẢI THU', 'outstandingAmount', (r) => r.item.outstandingAmount),
    kpi('CÒN PHẢI TRẢ', 'remainingPayable', (r) => r.item.remainingPayable),
    kpi('DỰ CHI', 'plannedOut', (r) => r.extra.plannedOut),
  ];
}

/** Điền sheet Dashboard (đã tạo trước để đứng đầu file); trả về biểu đồ cần chèn sau khi ghi buffer. */
export function buildDashboardSheet(
  dashboard: ExcelJS.Worksheet,
  rows: CaseExportRow[],
  casesSheet: CasesSheetSummary,
  meta: CaseExportMeta,
): XlsxChartSpec[] {
  const data = rows.map((r) => toDashboardRow(r, meta.dateBasis));
  const period =
    meta.dateFrom || meta.dateTo
      ? `Kỳ: ${day(meta.dateFrom)} - ${day(meta.dateTo)}`
      : 'Kỳ: Tất cả';
  const kpiRow = writeDashboardHeader(
    dashboard,
    'Dashboard bảng kê phiếu dịch vụ',
    [
      period,
      `Chi nhánh: ${meta.branchLabel || 'Tất cả chi nhánh'}`,
      `Chế độ: ${meta.byCurrentFilter ? 'Theo bộ lọc hiện tại của bảng' : 'Theo kỳ'}`,
    ],
  );
  const chartsRow = writeKpiCards(
    dashboard,
    kpiRow,
    buildKpis(rows, data, casesSheet),
  );
  const footnoteRow = rowAfterCharts(chartsRow, 3);
  setDashboardPrintArea(dashboard, footnoteRow);
  if (!rows.length) return [];

  const dates = data.flatMap((r) => (r.date ? [r.date] : []));
  const unit = chooseBucketUnit(spanInDays(meta.dateFrom, meta.dateTo, dates));
  const charts = buildDashboardCharts(dashboard, {
    startRow: chartsRow,
    unit,
    basisLabel: BASIS_LABEL[meta.dateBasis],
    series: buildSeries(data, unit),
    classes: rankByRevenue(
      data,
      (r) => r.classification,
      (r) => r.classification,
    ),
    customers: rankByRevenue(
      data,
      (r) => r.customerKey,
      (r) => r.customerLabel,
    ).slice(0, TOP_CUSTOMERS),
  });

  dashboard.mergeCells(footnoteRow, 1, footnoteRow, DASHBOARD_COLUMNS);
  const note = dashboard.getCell(footnoteRow, 1);
  note.value = FOOTNOTE;
  note.font = {
    name: 'Calibri',
    size: 9,
    italic: true,
    color: { argb: 'FF64748B' },
  };
  note.alignment = { vertical: 'top', wrapText: true };
  dashboard.getRow(footnoteRow).height = 36;
  return charts;
}
