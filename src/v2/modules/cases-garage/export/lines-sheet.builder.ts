import type * as ExcelJS from 'exceljs';
import type { CaseServiceResponse } from '../dto/case-response.types';
import { lineCost } from '../rules/case-export.rules';
import { isLaborUnit } from '../rules/case-labor-unit.rules';
import {
  type CaseExportRow,
  isCancelledRow,
  UNCOUNTED_LABEL,
} from './case-export.types';
import { text } from './case-export.format';
import { type ExcelColumn, money, writeTable } from './excel-table';

export const LINE_SHEET_NAMES = {
  main: 'Chi tiết DV & Phụ tùng',
  mainLabor: 'Chi tiết Công',
  oj: 'Chi tiết DV & PT (OJ)',
  ojLabor: 'Chi tiết Công (OJ)',
} as const;

export type LineSheetKey = keyof typeof LINE_SHEET_NAMES;

const OJ_CODES = new Set(['OJ', 'OJ_NGOAI']);

/** Xe ngoài: tài khoản KGara OJ, hoặc phiếu được phân loại OJ trên ERP. */
const isOj = ({ item }: CaseExportRow): boolean =>
  item.accountKey.toUpperCase() === 'OJ' ||
  OJ_CODES.has(item.classification ?? '');

export function lineSheetKeyOf(
  row: CaseExportRow,
  line: Pick<CaseServiceResponse, 'unitName'>,
): LineSheetKey {
  const labor = isLaborUnit(line.unitName);
  if (isOj(row)) return labor ? 'ojLabor' : 'oj';
  return labor ? 'mainLabor' : 'main';
}

export interface ExportLine {
  parent: CaseExportRow;
  line: CaseServiceResponse;
}

type Column = ExcelColumn<ExportLine>;

const plain = (
  key: string,
  header: string,
  width: number,
  value: Column['value'],
  align: Column['align'] = 'left',
): Column => ({ key, header, width, align, value });

const price = (
  key: string,
  header: string,
  value: (l: ExportLine) => number | null,
): Column => ({ ...money(key, header, value, 18), sum: false });

const costOf = ({ parent, line }: ExportLine) =>
  lineCost(line, parent.item.origin);

/** Thuế suất lưu theo phần trăm hoặc phân số; ô Excel nhận phân số. */
const taxRate = (v: number | null) => (v === null ? null : v > 1 ? v / 100 : v);

export const LINE_COLUMNS: Column[] = [
  plain('index', 'STT', 8, (_l, i) => i + 1, 'center'),
  plain('caseCode', 'Số phiếu DV', 18, (l) => text(l.parent.item.caseCode)),
  plain(
    'licensePlate',
    'Biển số xe',
    14,
    (l) => text(l.parent.item.licensePlate),
    'center',
  ),
  plain(
    'lineType',
    'Phân loại',
    14,
    (l) => (l.line.productTypeCode === 'PT' ? 'Phụ tùng' : 'Dịch vụ'),
    'center',
  ),
  plain('productCode', 'Mã SKU / Mã DV', 18, (l) => text(l.line.productCode)),
  plain('productName', 'Tên sản phẩm / Công việc', 34, (l) =>
    text(l.line.productName ?? l.line.description),
  ),
  plain('description', 'Nội dung chi tiết', 30, (l) =>
    text(l.line.description),
  ),
  plain('unitName', 'ĐVT', 10, (l) => text(l.line.unitName), 'center'),
  money('quantity', 'Số lượng', (l) => l.line.quantity, 12),
  price('unitPrice', 'Đơn giá (VNĐ)', (l) => l.line.unitPrice),
  money(
    'amountBeforeTax',
    'Thành tiền trước thuế (VNĐ)',
    (l) => l.line.amountBeforeTax,
    22,
  ),
  {
    key: 'taxRate',
    header: 'Thuế suất',
    width: 12,
    align: 'center',
    numFmt: '0.0%',
    value: (l) => taxRate(l.line.taxRate),
  },
  money(
    'amountWithTax',
    'Thành tiền có thuế (VNĐ)',
    (l) => l.line.amountWithTax,
    22,
  ),
  money('laborHours', 'Giờ công', (l) => l.line.laborHours, 12),
  money('serviceAmount', 'Tiền công DV (VNĐ)', (l) => l.line.serviceAmount, 18),
  money('partsAmount', 'Tiền phụ tùng (VNĐ)', (l) => l.line.partsAmount, 18),
  price('unitCost', 'Đơn giá vốn (VNĐ)', (l) => costOf(l).unit),
  money('totalCost', 'Tổng vốn (VNĐ)', (l) => costOf(l).total, 18),
  money(
    'lineDiscountAmount',
    'Chiết khấu (VNĐ)',
    (l) => l.line.lineDiscountAmount,
    16,
  ),
  plain(
    'warehouseCode',
    'Mã kho',
    14,
    (l) => text(l.line.warehouseCode),
    'center',
  ),
  plain('surcharge', 'Phụ phí', 20, (l) =>
    l.line.surchargeAmount ? `Phụ phí: ${l.line.surchargeAmount}` : '—',
  ),
];

/** Mỗi dòng thuộc đúng một sheet. Sheet chính luôn có; ba sheet còn lại chỉ tạo khi có dòng. */
export function buildLineSheets(
  workbook: ExcelJS.Workbook,
  rows: CaseExportRow[],
  skipCancelled = false,
): void {
  const groups: Record<LineSheetKey, ExportLine[]> = {
    main: [],
    mainLabor: [],
    oj: [],
    ojLabor: [],
  };
  for (const parent of rows) {
    for (const line of parent.lines) {
      groups[lineSheetKeyOf(parent, line)].push({ parent, line });
    }
  }
  for (const key of Object.keys(LINE_SHEET_NAMES) as LineSheetKey[]) {
    if (key !== 'main' && groups[key].length === 0) continue;
    writeTable(
      workbook.addWorksheet(LINE_SHEET_NAMES[key]),
      LINE_COLUMNS,
      groups[key],
      {
        labelKey: 'productName',
        ...(skipCancelled && {
          uncounted: {
            label: UNCOUNTED_LABEL,
            is: (l: ExportLine) => isCancelledRow(l.parent),
          },
        }),
      },
    );
  }
}
//Mode
