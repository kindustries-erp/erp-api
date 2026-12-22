import * as ExcelJS from 'exceljs';

import { locateHeader, normalizeHeaderText } from './header-locator.helper';
import { ImportColumnDef } from './xlsx-import.types';

type Row = {
  sku: string;
  qty: number;
  notes: string;
  transDate: Date;
  debit: number;
};

const bomColumns: ImportColumnDef<Row>[] = [
  {
    key: 'sku',
    header: 'Mã linh kiện',
    aliases: ['SKU'],
    type: 'string',
    required: true,
  },
  { key: 'qty', header: 'Số lượng', type: 'number', required: true },
  { key: 'notes', header: 'Ghi chú', type: 'string' },
];

describe('header-locator.helper', () => {
  it('normalizeHeaderText bỏ dấu, (*), hoa thường, khoảng trắng', () => {
    expect(normalizeHeaderText('  Mã linh kiện (*) ')).toBe('ma linh kien');
    expect(normalizeHeaderText('SỐ   LƯỢNG*:')).toBe('so luong');
    expect(normalizeHeaderText('Đơn\nvị')).toBe('don vi');
    expect(normalizeHeaderText('Số CCCD (đã đối chiếu)')).toBe('so cccd');
    expect(normalizeHeaderText('Tình trạng (10/2026)')).toBe('tinh trang');
  });

  it('header ở dòng 1, khớp cả alias và cột lệch thứ tự', () => {
    const ws = new ExcelJS.Workbook().addWorksheet('T');
    ws.addRow(['Ghi chú', 'Số lượng (*)', 'sku']);
    const loc = locateHeader(ws, bomColumns);
    expect(loc.headerRow).toBe(1);
    expect(loc.colIndex).toEqual({ notes: 1, qty: 2, sku: 3 });
    expect(loc.missingRequired).toEqual([]);
  });

  it('header ở dòng 9 kiểu sao kê, bỏ qua các dòng tiêu đề phía trên', () => {
    const cols: ImportColumnDef<Row>[] = [
      {
        key: 'transDate',
        header: 'Ngày giao dịch',
        aliases: ['Ngày GD'],
        type: 'date',
        required: true,
      },
      {
        key: 'debit',
        header: 'Phát sinh nợ',
        aliases: ['Ghi nợ'],
        type: 'number',
      },
      { key: 'notes', header: 'Diễn giải', type: 'string' },
    ];
    const ws = new ExcelJS.Workbook().addWorksheet('S');
    ws.addRow(['NGÂN HÀNG ĐẦU TƯ VÀ PHÁT TRIỂN']);
    for (let i = 0; i < 6; i++) ws.addRow([`Thông tin ${i}`, 'Diễn giải tạm']);
    ws.addRow([]);
    ws.addRow(['STT', 'Ngày GD', 'Ghi nợ', 'Diễn giải']);
    const loc = locateHeader(ws, cols);
    expect(loc.headerRow).toBe(9);
    expect(loc.colIndex).toEqual({ transDate: 2, debit: 3, notes: 4 });
  });

  it('báo cột bắt buộc còn thiếu', () => {
    const ws = new ExcelJS.Workbook().addWorksheet('T');
    ws.addRow(['Mã linh kiện', 'Ghi chú']);
    const loc = locateHeader(ws, bomColumns);
    expect(loc.missingRequired.map((c) => c.key)).toEqual(['qty']);
  });

  it('không có dòng nào khớp thì headerRow = 0', () => {
    const ws = new ExcelJS.Workbook().addWorksheet('T');
    ws.addRow(['foo', 'bar']);
    const loc = locateHeader(ws, bomColumns, { scanRows: 5 });
    expect(loc.headerRow).toBe(0);
    expect(loc.missingRequired).toHaveLength(2);
  });
});
