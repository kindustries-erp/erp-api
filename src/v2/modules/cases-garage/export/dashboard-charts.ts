import type * as ExcelJS from 'exceljs';
import {
  CHART_PALETTE,
  CHART_TINT,
  chartAnchor,
  DASHBOARD_DATA_START_COL,
  writeDataTable,
  type XlsxChartSpec,
} from '@/v2/core/engines/xlsx';
import type { BucketUnit, NamedAmount, SeriesPoint } from './dashboard-data';

const MONEY = '#,##0';

const BUCKET_LABEL: Record<BucketUnit, string> = {
  day: 'ngày',
  week: 'tuần',
  month: 'tháng',
};

export interface DashboardChartData {
  startRow: number;
  unit: BucketUnit;
  basisLabel: string;
  series: SeriesPoint[];
  classes: NamedAmount[];
  customers: NamedAmount[];
}

/** Một bảng số (bên phải vùng in) và các cột số của nó dưới dạng series biểu đồ. */
function tableWithSeries<T>(
  sheet: ExcelJS.Worksheet,
  options: {
    startRow: number;
    startCol: number;
    title: string;
    labelHeader: string;
    labelWidth: number;
    items: T[];
    labelOf: (item: T) => string;
    columns: { name: string; color: string; of: (item: T) => number }[];
  },
) {
  const { items, columns } = options;
  const table = writeDataTable(sheet, {
    startRow: options.startRow,
    startCol: options.startCol,
    columnWidths: [options.labelWidth, ...columns.map(() => 16)],
    title: `Dữ liệu biểu đồ: ${options.title}`,
    headers: [options.labelHeader, ...columns.map((c) => c.name)],
    rows: items.map((i) => [
      options.labelOf(i),
      ...columns.map((c) => c.of(i)),
    ]),
    numFmts: [undefined, ...columns.map(() => MONEY)],
  });
  return {
    categoriesRef: table.ref(0),
    categories: items.map(options.labelOf),
    series: columns.map((c, i) => ({
      name: c.name,
      color: c.color,
      valuesRef: table.ref(i + 1),
      values: items.map(c.of),
    })),
  };
}

export function buildDashboardCharts(
  sheet: ExcelJS.Worksheet,
  data: DashboardChartData,
): XlsxChartSpec[] {
  const { startRow, basisLabel, series, classes, customers } = data;
  const by = BUCKET_LABEL[data.unit];
  const col = DASHBOARD_DATA_START_COL;
  const label = (p: { label: string }) => p.label;

  const time = tableWithSeries<SeriesPoint>(sheet, {
    startRow,
    startCol: col,
    title: `Theo ${by}`,
    labelHeader: 'Kỳ',
    labelWidth: 16,
    items: series,
    labelOf: label,
    columns: [
      { name: 'Doanh thu', color: CHART_PALETTE[0], of: (p) => p.revenue },
      { name: 'Chi phí', color: CHART_PALETTE[1], of: (p) => p.cost },
      { name: 'Lợi nhuận', color: CHART_PALETTE[3], of: (p) => p.profit },
    ],
  });
  const byClass = tableWithSeries<NamedAmount>(sheet, {
    startRow,
    startCol: col + 5,
    title: 'Doanh thu theo phân loại',
    labelHeader: 'Phân loại',
    labelWidth: 22,
    items: classes,
    labelOf: label,
    columns: [
      { name: 'Doanh thu', color: CHART_PALETTE[0], of: (c) => c.revenue },
    ],
  });
  const byCustomer = tableWithSeries<NamedAmount>(sheet, {
    startRow,
    startCol: col + 8,
    title: 'Top khách hàng',
    labelHeader: 'Khách hàng · tài khoản',
    labelWidth: 36,
    items: customers,
    labelOf: label,
    columns: [
      { name: 'Doanh thu', color: CHART_PALETTE[0], of: (c) => c.revenue },
      { name: 'Lợi nhuận', color: CHART_PALETTE[3], of: (c) => c.profit },
    ],
  });
  const cash = tableWithSeries<SeriesPoint>(sheet, {
    startRow,
    startCol: col + 12,
    title: `Dòng tiền theo ${by}`,
    labelHeader: 'Kỳ',
    labelWidth: 16,
    items: series,
    labelOf: label,
    columns: [
      { name: 'Đã thu', color: CHART_PALETTE[0], of: (p) => p.received },
      { name: 'Dự thu', color: CHART_TINT.emerald, of: (p) => p.expected },
      { name: 'Đã trả', color: CHART_PALETTE[3], of: (p) => p.paid },
      { name: 'Dự chi', color: CHART_TINT.rose, of: (p) => p.planned },
    ],
  });

  const charts: XlsxChartSpec[] = [];
  if (series.length) {
    charts.push(
      {
        ...time,
        // Lợi nhuận vẽ đường trên cột doanh thu và chi phí.
        series: time.series.map((s, i) =>
          i === 2 ? { ...s, kind: 'line' as const } : s,
        ),
        type: 'combo',
        title: `Doanh thu - Chi phí - Lợi nhuận theo ${by} (${basisLabel})`,
        anchor: chartAnchor(startRow, 0, { fullWidth: true }),
      },
      {
        ...cash,
        type: 'column',
        title: `Đã thu - Dự thu - Đã trả - Dự chi theo ${by} (${basisLabel})`,
        anchor: chartAnchor(startRow, 4, { fullWidth: true }),
      },
    );
  }
  if (classes.length) {
    charts.push({
      ...byClass,
      type: 'doughnut',
      title: 'Cơ cấu doanh thu theo phân loại',
      anchor: chartAnchor(startRow, 2),
    });
  }
  if (customers.length) {
    charts.push({
      ...byCustomer,
      type: 'bar',
      title: 'Top khách hàng theo doanh thu',
      anchor: chartAnchor(startRow, 3),
      reverseCategories: true,
    });
  }
  return charts;
}
