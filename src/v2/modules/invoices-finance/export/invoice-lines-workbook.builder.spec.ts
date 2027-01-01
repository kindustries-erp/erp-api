import * as ExcelJS from 'exceljs';

import type { InvoiceLineItemDto } from '../dto/invoice-line-item.dto';
import type { InvoiceLineListItemDto } from '../dto/invoice-line-list.dto';
import { buildInvoiceLinesWorkbook } from './invoice-lines-workbook.builder';

const line = (over: Partial<InvoiceLineListItemDto>) =>
  ({
    id: 'l',
    invoiceId: 'i',
    invoiceNo: '00012',
    serialNo: 'C26T',
    invoiceDate: '2026-03-05',
    direction: 'OUT',
    isCounted: true,
    description: 'Lốp',
    quantity: 2,
    unitPrice: 50,
    preVatAmount: 100,
    vatRate: 0.08,
    vatAmount: 8,
    totalAmount: 108,
    computedFields: [],
    partner: 'Cty A',
    taxCode: '0300000001',
    taxInvoiceStatus: 1,
    branches: [{ id: 'b', code: 'PQ', name: 'Phổ Quang' }],
    ...over,
  }) as InvoiceLineListItemDto;

const item: InvoiceLineItemDto = {
  id: 'g',
  description: '+Lốp',
  quantity: 2,
  averageUnitPrice: 50,
  preVatAmount: 100,
  vatAmount: 8,
  totalAmount: 108,
  lineCount: 1,
};

async function open(lines: InvoiceLineListItemDto[], items = [item]) {
  const buffer = await buildInvoiceLinesWorkbook({
    items,
    lines,
    subtitle: 'MST đối tác: 01',
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  const sheet = (name: string) => {
    const ws = wb.getWorksheet(name)!;
    const headers = ws.getRow(3).values as string[];
    return {
      ws,
      cell: (row: number, header: string) =>
        ws.getRow(row).getCell(headers.indexOf(header)),
    };
  };
  return {
    overview: sheet('Tổng quan HHDV'),
    detail: sheet('Bảng kê HHDV'),
  };
}

describe('buildInvoiceLinesWorkbook', () => {
  it('hai sheet, dòng tổng không cộng hóa đơn bị thay thế', async () => {
    const { overview, detail } = await open([
      line({ computedFields: ['vatAmount'] }),
      line({ isCounted: false, totalAmount: 999 }),
      line({ preVatAmount: -10, vatAmount: 0, totalAmount: -10 }),
    ]);
    expect(overview.ws.getCell(2, 1).value).toBe('MST đối tác: 01');
    expect(overview.cell(5, 'Thành tiền').value).toMatchObject({
      formula: 'SUM(I4:I4)',
      result: 108,
    });
    expect(detail.cell(4, 'Ngày HĐ').value).toBe('05/03/2026');
    expect(detail.cell(4, 'Số HĐ').value).toBe('00012');
    expect(detail.cell(4, 'Thuế suất').value).toBe('8%');
    expect(detail.cell(4, 'Số tự tính').value).toBe('Thuế GTGT');
    expect(detail.cell(5, 'Tính vào tổng').value).toBe('Không');
    expect(detail.cell(7, 'Thành tiền').value).toMatchObject({
      formula: 'SUMIF(S4:S6,"Có",P4:P6)',
      result: 98,
    });
  });

  it.each(['=1+1', '+84', '-5', '@SUM(A1)'])(
    'diễn giải "%s" giữ dạng chữ',
    async (description) => {
      const { detail, overview } = await open([line({ description })]);
      const cell = detail.cell(4, 'Diễn giải');
      expect(cell.type).toBe(ExcelJS.ValueType.String);
      expect(cell.value).toBe(description);
      expect(overview.cell(4, 'Tên hàng hóa, dịch vụ').value).toBe('+Lốp');
    },
  );

  it('không có dòng nào vẫn ra file, tổng bằng 0', async () => {
    const { detail } = await open([], []);
    expect(detail.cell(4, 'Thành tiền').value).toBe(0);
  });

  it('sheet dòng hàng có đối tác, MST, trạng thái và chi nhánh', async () => {
    const { detail } = await open([line({})]);
    expect(detail.cell(4, 'Đối tác').value).toBe('Cty A');
    expect(detail.cell(4, 'MST').value).toBe('0300000001');
    expect(detail.cell(4, 'Trạng thái HĐ').value).toBe('Mới');
    expect(detail.cell(4, 'Chi nhánh').value).toBe('Phổ Quang');
  });
});
