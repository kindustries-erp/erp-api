import * as ExcelJS from 'exceljs';

import { reconCase } from '../testing/reconciliation-garage.fixtures';
import {
  addReconciliationGarageInvoiceSheet,
  buildReconciliationGarageInvoiceSnapshot,
  RECONCILIATION_GARAGE_INVOICE_SHEET,
  readReconciliationGarageInvoiceSheet,
} from './reconciliation-garage-invoice-sheet.helper';

const link = {
  caseId: 'c1',
  linkId: 'l1',
  invoiceId: 'inv-1',
  linkType: 'IN' as const,
  serialNo: ' K26TBB ',
  invoiceNo: '0007',
  sellerTaxCode: '0101',
};

async function roundTrip(wb: ExcelJS.Workbook): Promise<ExcelJS.Workbook> {
  const out = new ExcelJS.Workbook();
  await out.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  return out;
}

const noteText = (cell: ExcelJS.Cell) =>
  typeof cell.note === 'string'
    ? cell.note
    : (cell.note?.texts ?? []).map((t) => t.text).join('');

describe('sheet Hóa đơn của file đối chiếu PDV', () => {
  it('ảnh chụp: mỗi hóa đơn đã gắn một dòng có khóa, chiều theo nhãn Ra/Vào', () => {
    const { invoices, sheet } = buildReconciliationGarageInvoiceSnapshot(
      [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
      [link],
    );
    expect(invoices).toEqual([
      {
        key: 1,
        caseId: 'c1',
        linkId: 'l1',
        invoiceId: 'inv-1',
        texts: {
          direction: 'Vào',
          serialNo: 'K26TBB',
          invoiceNo: '0007',
          sellerTaxCode: '0101',
        },
      },
    ]);
    expect(sheet).toEqual([
      expect.objectContaining({ caseCode: 'GR-PDV-001', rowKey: 1 }),
    ]);
  });

  it('tiêu đề có (*) và ghi chú, hàng 2 ví dụ được cố định, cột khóa ẩn, dropdown Chiều', async () => {
    const wb = new ExcelJS.Workbook();
    const { sheet } = buildReconciliationGarageInvoiceSnapshot(
      [reconCase()],
      [link],
    );
    addReconciliationGarageInvoiceSheet(wb, sheet);
    const ws = (await roundTrip(wb)).getWorksheet(
      RECONCILIATION_GARAGE_INVOICE_SHEET,
    )!;
    expect(ws.getCell('A1').value).toBe('Mã PDV (*)');
    expect(ws.getCell('B1').value).toBe('Chiều');
    expect(ws.getCell('C1').value).toBe('Ký hiệu (*)');
    expect(noteText(ws.getCell('E1'))).toMatch(/Bắt buộc với hóa đơn "Vào"/);
    expect(ws.getCell('G2').value).toBe('VD');
    expect(ws.getCell('A2').font?.italic).toBe(true);
    expect(ws.getCell('D3').value).toBe('0007');
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 2 });
    expect(ws.getColumn(7).hidden).toBe(true);
    expect(ws.getCell('B10').dataValidation).toMatchObject({ type: 'list' });
  });

  it('đọc sheet: bỏ dòng ví dụ, giữ dòng đã gắn và dòng mới; không có sheet hoặc thiếu cột thì null', async () => {
    const wb = new ExcelJS.Workbook();
    addReconciliationGarageInvoiceSheet(
      wb,
      buildReconciliationGarageInvoiceSnapshot([reconCase()], [link]).sheet,
    );
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_INVOICE_SHEET)!;
    ws.getCell('A4').value = 'GR-PDV-001';
    ws.getCell('C4').value = '1C26TAA';
    ws.getCell('D4').value = 123;
    const rows = readReconciliationGarageInvoiceSheet(await roundTrip(wb));
    expect(rows).toEqual([
      expect.objectContaining({
        rowNumber: 3,
        cells: expect.objectContaining({ rowKey: '1', direction: 'Vào' }),
      }),
      {
        rowNumber: 4,
        cells: {
          caseCode: 'GR-PDV-001',
          serialNo: '1C26TAA',
          invoiceNo: '123',
        },
      },
    ]);
    expect(
      readReconciliationGarageInvoiceSheet(new ExcelJS.Workbook()),
    ).toBeNull();
    ws.getCell('C1').value = 'Khác';
    expect(readReconciliationGarageInvoiceSheet(wb)).toBeNull();
  });
});
