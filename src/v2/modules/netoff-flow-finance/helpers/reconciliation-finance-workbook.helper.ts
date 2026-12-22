import * as ExcelJS from 'exceljs';

import { CASHFLOW_PURPOSES_BY_CLASSIFICATION } from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';
import { CASHFLOW_CLASSIFICATIONS } from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';
import { buildImportTemplate } from '@/v2/core/engines/xlsx';

import {
  RECON_COLUMNS,
  RECON_LIST_SHEET,
  RECON_META_SHEET,
  RECON_SHEET,
  RECON_SPARE_ROWS,
  reconColumnLetter as col,
  type ReconColumnKey,
  type ReconSheetRow,
} from './reconciliation-finance-columns';
import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';

export interface ReconWorkbookData {
  batchId: string;
  rows: ReconSheetRow[];
  /** Hóa đơn cho dòng thu (HĐ bán) và dòng chi (HĐ mua). */
  invoices: { IN: string[]; OUT: string[] };
  partners: string[];
  branches: string[];
}

const LOCKED_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFEDEDED' },
};
const MONEY = ['moneyIn', 'moneyOut', 'netted', 'remaining', 'amount'] as const;

/** Cột tra cứu trên sheet danh mục + named range trỏ tới nó (rỗng thì trỏ một ô trống). */
function addList(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  column: string,
  name: string,
  values: string[],
): void {
  values.forEach((v, i) => (ws.getCell(`${column}${i + 1}`).value = v));
  const last = Math.max(values.length, 1);
  wb.definedNames.add(
    `'${RECON_LIST_SHEET}'!$${column}$1:$${column}$${last}`,
    name,
  );
}

function addLists(wb: ExcelJS.Workbook, data: ReconWorkbookData): void {
  const ws = wb.addWorksheet(RECON_LIST_SHEET, { state: 'hidden' });
  addList(wb, ws, 'A', 'hd_thu', data.invoices.IN);
  addList(wb, ws, 'B', 'hd_chi', data.invoices.OUT);
  addList(wb, ws, 'C', 'doi_tac', data.partners);
  addList(wb, ws, 'D', 'chi_nhanh', data.branches);
  const codes = [...CASHFLOW_CLASSIFICATIONS];
  addList(
    wb,
    ws,
    'E',
    'phan_loai',
    codes.map((c) => RECON_CLASSIFICATION_LABELS[c]),
  );
  codes.forEach((code, i) => (ws.getCell(`F${i + 1}`).value = code));
  wb.definedNames.add(
    `'${RECON_LIST_SHEET}'!$E$1:$F$${codes.length}`,
    'phan_loai_map',
  );
  codes.forEach((code, i) =>
    addList(
      wb,
      ws,
      String.fromCharCode('G'.charCodeAt(0) + i),
      `muc_dich_${code}`,
      CASHFLOW_PURPOSES_BY_CLASSIFICATION[code].map(
        (p) => RECON_PURPOSE_LABELS[p],
      ),
    ),
  );
}

/** Dropdown theo cột; công thức tính theo từng dòng để chép dòng vẫn đúng. */
function validationFor(
  key: ReconColumnKey,
  row: number,
): ExcelJS.DataValidation | null {
  const list = (formula: string, strict = true): ExcelJS.DataValidation => ({
    type: 'list',
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: strict,
    errorTitle: 'Giá trị không hợp lệ',
    error: 'Chọn trong danh sách thả xuống',
  });
  switch (key) {
    case 'invoice':
      // Không chặn gõ tay: hóa đơn phát hành sau khi tải gõ "ký hiệu-số".
      return list(`IF(N($${col('moneyOut')}${row})>0,hd_chi,hd_thu)`, false);
    case 'partner':
      return list('doi_tac');
    case 'classification':
      return list('phan_loai');
    case 'purpose':
      return list(
        `INDIRECT("muc_dich_"&VLOOKUP($${col('classification')}${row},phan_loai_map,2,FALSE))`,
      );
    case 'branch':
      return list('chi_nhanh');
    case 'amount':
      return {
        type: 'decimal',
        operator: 'greaterThanOrEqual',
        allowBlank: true,
        formulae: [0],
        showErrorMessage: true,
        errorTitle: 'Số tiền',
        error: 'Nhập số từ 0 trở lên',
      };
    default:
      return null;
  }
}

function decorate(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  data: ReconWorkbookData,
): void {
  addLists(wb, data);
  wb
    .addWorksheet(RECON_META_SHEET, { state: 'veryHidden' })
    .getCell('A1').value = data.batchId;
  const last = data.rows.length + 1 + RECON_SPARE_ROWS;
  for (const column of RECON_COLUMNS) {
    const letter = col(column.key);
    for (let row = 2; row <= last; row++) {
      const cell = ws.getCell(`${letter}${row}`);
      if (column.locked && row <= data.rows.length + 1) {
        cell.fill = LOCKED_FILL;
      }
      const validation = validationFor(column.key, row);
      if (validation) cell.dataValidation = validation;
    }
  }
  MONEY.forEach((key) => (ws.getColumn(col(key)).numFmt = '#,##0.##'));
  ws.getColumn(col('rowKey')).hidden = true;
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  ws.autoFilter = `A1:${col('note')}1`;
}

export function buildReconciliationWorkbook(
  data: ReconWorkbookData,
): Promise<Buffer> {
  return buildImportTemplate<ReconSheetRow>(
    {
      columns: RECON_COLUMNS.map((c) => ({
        key: c.key,
        header: c.header,
        width: c.width,
        type: 'string' as const,
      })),
    },
    {
      sheetName: RECON_SHEET,
      exampleRows: data.rows,
      decorate: (wb, ws) => decorate(wb, ws, data),
    },
  );
}
