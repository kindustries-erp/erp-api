import * as ExcelJS from 'exceljs';

import { workFixture } from '../testing/reconciliation-garage-work.fixtures';
import {
  WORK_COLUMNS,
  WORK_SHEETS,
  WORK_SPARE_ROWS,
  workColumnLetter,
  type WorkSheetKey,
} from './reconciliation-garage-work-columns';
import {
  createWorkFormulas,
  formulaColumns,
} from './reconciliation-garage-work-formulas.helper';
import { buildWorkRows } from './reconciliation-garage-work-rows.helper';
import { addReconciliationGarageWorkSheets } from './reconciliation-garage-work-sheets.helper';
import type { WorkAccess } from './reconciliation-garage-work.types';

const ALL: WorkAccess = { invoices: true, bank: true, cash: true };
function build(access = ALL) {
  const { cases, sources } = workFixture();
  if (!access.invoices) {
    sources.invoices = [];
    sources.invoiceShares = [];
    sources.invoiceLinks = [];
  }
  const rows = buildWorkRows(cases, sources);
  const wb = new ExcelJS.Workbook();
  addReconciliationGarageWorkSheets(wb, { cases, rows, sources, access });
  const cell = (sheet: WorkSheetKey, key: string, row: number) =>
    wb
      .getWorksheet(WORK_SHEETS[sheet])!
      .getCell(`${workColumnLetter(sheet, key)}${row}`);
  return { wb, rows, cell };
}
const result = (cell: ExcelJS.Cell) =>
  (cell.value as ExcelJS.CellFormulaValue).result;

describe('addReconciliationGarageWorkSheets', () => {
  it('đủ sáu sheet đúng thứ tự', () => {
    expect(build().wb.worksheets.map((w) => w.name)).toEqual([
      'Đối soát',
      'Thông tin phiếu',
      'Thu chi',
      'HĐ đầu ra',
      'HĐ đầu vào',
      'Sao kê',
    ]);
  });

  it('cột tô màu công thức đều có công thức; cột khác thì không', () => {
    const counts = { work: 5, info: 5, cash: 5, out: 5, in: 5, bank: 5 };
    const set = createWorkFormulas(counts, { statement: true, invoice: true });
    const keys: Record<WorkSheetKey, string[]> = {
      work: Object.keys(set.work(4)),
      info: Object.keys(set.info(4)),
      cash: Object.keys(set.cash(4)),
      out: Object.keys(set.invoice('out', 4)),
      in: Object.keys(set.invoice('in', 4)),
      bank: Object.keys(set.bank(4)),
    };
    for (const sheet of Object.keys(WORK_COLUMNS) as WorkSheetKey[]) {
      expect(keys[sheet].sort()).toEqual(formulaColumns(sheet).sort());
    }
  });

  it('công thức chỉ quét vùng có dữ liệu, không quét cả cột', () => {
    const { wb } = build();
    wb.eachSheet((ws) =>
      ws.eachRow((row) =>
        row.eachCell((c) => {
          if (c.formula) expect(c.formula).not.toMatch(/\$?[A-Z]+:\$?[A-Z]+/);
        }),
      ),
    );
  });

  it('tổng thu, tổng chi tách riêng; phiếu hủy không cộng vào tổng Thông tin phiếu', () => {
    const { cell } = build();
    expect(result(cell('work', 'amount', 1))).toBe(11_000_000);
    expect(result(cell('work', 'amount', 2))).toBe(3_300_000);
    expect(result(cell('info', 'total', 1))).toBe(32_400_000);
    // Chỉ phiếu hoàn thành mới có lợi nhuận.
    expect(result(cell('info', 'profit', 1))).toBe(10_000_000);
  });

  it('cuối sheet Đối soát có hàng trống sẵn công thức và danh sách chọn', () => {
    const { rows, cell } = build();
    const last = 3 + rows.length + WORK_SPARE_ROWS;
    expect(cell('work', 'verdict', last).formula).toBeTruthy();
    expect(cell('work', 'verdict', last + 1).formula).toBeFalsy();
  });

  it('thiếu quyền hóa đơn: sheet ghi Không có quyền xem, không báo thiếu', () => {
    const { rows, cell } = build({ ...ALL, invoices: false });
    expect(cell('out', 'code', 4).value).toBe('Không có quyền xem');
    rows.forEach((_, i) =>
      expect(result(cell('work', 'verdict', 4 + i)) ?? '').not.toContain(
        'Thiếu hóa đơn',
      ),
    );
  });
});
