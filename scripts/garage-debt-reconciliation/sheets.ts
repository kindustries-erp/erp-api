import * as ExcelJS from 'exceljs';
import { getExcelColumnLetter } from '../../src/v2/modules/cases-garage/export/excel/excel-layout.helper';
import {
  WORK_COLUMNS,
  WORK_FIRST_ROW,
  WORK_SHEETS,
  WORK_SPLIT_BY,
  type WorkColumn,
  type WorkSheetKey,
} from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work-columns';
import { addReconciliationGarageWorkSheets } from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work-sheets.helper';
import type {
  WorkCase,
  WorkRow,
  WorkSources,
} from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work.types';
import { mask } from './match';
import type { WorkDocuments } from './work';

export type SheetValue = string | number | null;
export interface SheetColumn {
  key: string;
  /** Chữ cái cột như trong file Excel, để dò sang file. */
  letter: string;
  header: string;
  width: number;
  format: WorkColumn['format'] | 'pick' | 'memo';
  tone?: WorkColumn['tone'];
  sum?: boolean;
}
export interface Sheet {
  key: WorkSheetKey;
  name: string;
  columns: SheetColumn[];
  rows: SheetValue[][];
  /** Cột tách Tổng thu, Tổng chi theo ba chữ đầu; không có thì một hàng tổng. */
  split?: string;
}

/** Cột chỉ để điền rồi tải lên hệ thống: trang này để xem nên bỏ. */
const FILL_ONLY = ['newDate', 'newAmount', 'newMethod', 'upload'];
/** Rộng hơn file Excel để đọc đủ mã và phương thức. */
const WIDER: Record<string, number> = { voucherCode: 24, method: 20 };
const shownColumns = (key: WorkSheetKey) =>
  WORK_COLUMNS[key]
    .map((c, at) => ({ c, at }))
    .filter(({ c }) => !c.hidden && !FILL_ONLY.includes(c.key));

/** Kết quả ghi sẵn của ô. Đọc từ `model` vì `value` bỏ mất kết quả 0, không phân biệt được với ô trống. */
function plain(cell: ExcelJS.Cell): SheetValue {
  const value = cell.formula ? cell.model.result : cell.value;
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === 'number' ? value : String(value);
}

/**
 * Sáu sheet của file Excel, đọc lại từ chính hàm tạo file nên cột, thứ tự và số giống nhau. Chỉ dựng trong bộ nhớ,
 * không lưu lô đối soát vào DB. Khác Excel: "Đã dùng" tính trên cả DB, phương thức thẻ giữ tên gốc.
 */
export function buildSheets(data: {
  cases: WorkCase[];
  rows: WorkRow[];
  sources: WorkSources;
  documents: WorkDocuments;
}): Sheet[] {
  const { cases, rows, sources, documents } = data;
  const wb = new ExcelJS.Workbook();
  addReconciliationGarageWorkSheets(wb, {
    cases,
    rows,
    sources,
    access: { invoices: true, bank: true, cash: true },
  });
  const bills = (d: 'IN' | 'OUT') =>
    documents.invoices.filter((i) => i.direction === d);
  const counts: Record<WorkSheetKey, number> = {
    work: rows.length,
    info: cases.length,
    cash: documents.vouchers.length,
    out: bills('OUT').length,
    in: bills('IN').length,
    bank: documents.statements.length,
  };
  const methods = new Map(documents.vouchers.map((v) => [v.code, v.method]));
  const used = (
    d: { used: number; left: number; cases: string[] },
    none = 'Chưa gắn',
  ) => ({ used: d.used, left: d.left, usedBy: d.cases.join(', ') || none });
  // Ghi đè theo thứ tự hàng: các sheet nguồn giữ đúng thứ tự của `sources`
  const patches: Partial<
    Record<WorkSheetKey, (i: number) => Record<string, SheetValue>>
  > = {
    work: (i): Record<string, SheetValue> => {
      const method = methods.get(rows[i].voucherCode ?? '');
      return method === undefined ? {} : { method };
    },
    cash: (i) => {
      const v = documents.vouchers[i];
      return {
        method: v.method,
        content: v.text,
        cases: v.cases.join(', ') || null,
        ...used(v, 'Chưa gắn phiếu'),
      };
    },
    out: (i) => used(bills('OUT')[i]),
    in: (i) => used(bills('IN')[i]),
    bank: (i) => {
      const s = documents.statements[i];
      return { content: s.content, party: mask(s.party), ...used(s) };
    },
  };
  return (Object.keys(WORK_SHEETS) as WorkSheetKey[]).map((key) => {
    const ws = wb.getWorksheet(WORK_SHEETS[key])!;
    const columns = shownColumns(key);
    return {
      key,
      name: WORK_SHEETS[key],
      split: WORK_SPLIT_BY[key],
      columns: columns.map(({ c, at }) => ({
        key: c.key,
        letter: getExcelColumnLetter(at + 1),
        header: c.header,
        width: Math.max(c.width, WIDER[c.key] ?? 0),
        format: c.format,
        tone: c.tone === 'fill' ? undefined : c.tone,
        sum: c.sum,
      })),
      rows: Array.from({ length: counts[key] }, (_, i) => {
        const row = ws.getRow(WORK_FIRST_ROW + i);
        const patch = patches[key]?.(i) ?? {};
        return columns.map(({ c, at }) =>
          c.key in patch ? patch[c.key] : plain(row.getCell(at + 1)),
        );
      }),
    };
  });
}
