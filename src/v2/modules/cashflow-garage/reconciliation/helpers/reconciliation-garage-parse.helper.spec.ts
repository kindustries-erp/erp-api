import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import {
  RECONCILIATION_GARAGE_COLUMNS,
  RECONCILIATION_GARAGE_META_SHEET,
  RECONCILIATION_GARAGE_SHEET,
} from './reconciliation-garage-columns';
import {
  RECONCILIATION_GARAGE_INVOICE_COLUMNS,
  RECONCILIATION_GARAGE_INVOICE_SHEET,
} from './reconciliation-garage-invoice-sheet.helper';
import { parseReconciliationGarageFile } from './reconciliation-garage-parse.helper';

type Line = Record<string, string | number>;

const fill = (
  ws: ExcelJS.Worksheet,
  columns: readonly { key: string }[],
  lines: Line[],
) => lines.forEach((l) => ws.addRow(columns.map((c) => l[c.key] ?? null)));

/** File của các bản trước: `above` là số hàng tổng và nhãn vùng đứng trên tiêu đề. */
function oldFile(lines: Line[], above = 0, invoices?: Line[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(RECONCILIATION_GARAGE_SHEET);
  for (let i = 0; i < above; i++) ws.addRow(['TỔNG']);
  ws.addRow(RECONCILIATION_GARAGE_COLUMNS.map((c) => `${c.header} (*)`));
  fill(ws, RECONCILIATION_GARAGE_COLUMNS, lines);
  wb.addWorksheet(RECONCILIATION_GARAGE_META_SHEET).getCell('A1').value =
    'batch-1';
  if (invoices) {
    const sheet = wb.addWorksheet(RECONCILIATION_GARAGE_INVOICE_SHEET);
    sheet.addRow(RECONCILIATION_GARAGE_INVOICE_COLUMNS.map((c) => c.header));
    fill(sheet, RECONCILIATION_GARAGE_INVOICE_COLUMNS, invoices);
  }
  return wb;
}
const parse = async (wb: ExcelJS.Workbook) =>
  parseReconciliationGarageFile(Buffer.from(await wb.xlsx.writeBuffer()));

const voucher: Line = {
  caseCode: 'GR-PDV-001',
  type: 'Thu',
  date: '2026-12-02',
  amount: 300,
  voucherCode: 'PT-001',
  rowKey: 1,
};

/** Chỉ còn dùng để dựng lại file kết quả của lô Excel cũ. */
describe('đọc lại file đối soát của lô cũ', () => {
  it.each([0, 3])(
    'tiêu đề dưới %i hàng: bỏ dòng ví dụ và dòng PDV, giữ dòng phiếu và dòng đã điền',
    async (above) => {
      const parsed = await parse(
        oldFile(
          [
            { ...voucher, rowKey: 'VD' },
            { caseCode: 'GR-PDV-001', rowKey: 'CASE:c1' },
            voucher,
            { caseCode: 'GR-PDV-001', type: 'Chi', amount: 50, rowKey: 2 },
            { caseCode: 'GR-PDV-001', rowKey: 3 },
          ],
          above,
        ),
      );
      expect(parsed).toMatchObject({
        batchId: 'batch-1',
        invoiceRows: null,
        workRows: null,
      });
      expect(parsed.rows).toEqual([
        { rowNumber: above + 4, cells: voucher },
        {
          rowNumber: above + 5,
          cells: { caseCode: 'GR-PDV-001', type: 'Chi', amount: 50, rowKey: 2 },
        },
      ]);
    },
  );

  it('đọc theo tên cột, cột lạ xen giữa không ảnh hưởng', async () => {
    const wb = oldFile([voucher]);
    wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!.spliceColumns(
      2,
      0,
      ['Biển số', '30A-1'],
      ['Khách hàng', 'Anh A'],
    );
    expect((await parse(wb)).rows).toEqual([{ rowNumber: 2, cells: voucher }]);
  });

  it('sheet Hóa đơn: bỏ dòng ví dụ; thiếu cột thì coi như không có sheet', async () => {
    const line = {
      caseCode: 'GR-PDV-001',
      serialNo: '1C26TAA',
      invoiceNo: 123,
    };
    const wb = oldFile([voucher], 0, [{ ...line, rowKey: 'VD' }, line]);
    expect((await parse(wb)).invoiceRows).toEqual([
      { rowNumber: 3, cells: { ...line, invoiceNo: '123' } },
    ]);
    wb.getWorksheet(RECONCILIATION_GARAGE_INVOICE_SHEET)!.getCell('C1').value =
      'Khác';
    expect((await parse(wb)).invoiceRows).toBeNull();
  });

  it('file không phải của hệ thống, hoặc thiếu cột: 400', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet(RECONCILIATION_GARAGE_SHEET);
    await expect(parse(wb)).rejects.toBeInstanceOf(BadRequestException);
    wb.addWorksheet(RECONCILIATION_GARAGE_META_SHEET).getCell('A1').value = 'b';
    await expect(parse(wb)).rejects.toThrow(/thiếu cột/);
  });
});
