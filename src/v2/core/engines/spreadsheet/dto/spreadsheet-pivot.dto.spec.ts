import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SpreadsheetSheetDto } from './spreadsheet-sheet.dto';

const field = { col: 1, title: 'Đối tượng' };
const pivot = {
  sourceSheetId: 's1',
  range: { minRow: 0, maxRow: 4999, minCol: 0, maxCol: 4 },
  rows: [field],
  cols: [{ col: 0, title: 'Ngày', dateGroup: 'month' }],
  values: [{ col: 4, title: 'Số tiền', aggregate: 'sum' }],
  filters: [{ col: 2, title: 'Loại', excluded: ['thu', ''] }],
  options: {
    showAs: 'value',
    sort: 'label_asc',
    grandTotal: true,
    subtotal: false,
  },
  collapsed: ['["thợ sơn a"]'],
};

const errors = (patch: object | null) =>
  validateSync(
    plainToInstance(SpreadsheetSheetDto, {
      id: 'p1',
      name: 'Pivot 1',
      rowCount: 10,
      colCount: 6,
      cells: { A1: { raw: 'Đối tượng' } },
      pivot: patch && { ...pivot, ...patch },
    }),
    { whitelist: true, forbidNonWhitelisted: true },
  );

describe('SpreadsheetPivotDto', () => {
  it('nhận đủ mọi trường web gửi lên', () => {
    expect(errors({})).toHaveLength(0);
  });

  it('nhận tùy chọn trình bày; pivot cũ thiếu các trường này vẫn hợp lệ', () => {
    const options = {
      ...pivot.options,
      layout: 'compact',
      subtotalPosition: 'top',
      grandTotalScope: 'right_column',
      repeatLabels: true,
      blankRows: true,
    };
    expect(errors({ options })).toHaveLength(0);
  });

  it('nhận vùng chọn một phần bảng và nhãn thụt lề', () => {
    expect(errors({ range: { ...pivot.range, exact: true } })).toHaveLength(0);
    const sheet = plainToInstance(SpreadsheetSheetDto, {
      id: 'p1',
      name: 'Pivot 1',
      rowCount: 10,
      colCount: 6,
      cells: { A2: { raw: 'Thợ sơn A', style: { align: 'left', indent: 1 } } },
    });
    expect(
      validateSync(sheet, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
  });

  it.each([
    ['quá 3 cột ở Hàng', { rows: [field, field, field, field] }],
    ['quá 2 cột ở Cột', { cols: [field, field, field] }],
    ['phép tính lạ', { values: [{ ...field, aggregate: 'median' }] }],
    ['nhóm ngày lạ', { rows: [{ ...field, dateGroup: 'week' }] }],
    ['vị trí cột vượt giới hạn', { rows: [{ ...field, col: 52 }] }],
    ['trường không khai báo', { chart: true }],
    ['kiểu bảng lạ', { options: { ...pivot.options, layout: 'grid' } }],
    ['thiếu tùy chọn', { options: undefined }],
    ['thiếu vùng nguồn', { range: undefined }],
  ])('từ chối: %s', (_name, patch) => {
    expect(errors(patch).map((e) => e.property)).toEqual(['pivot']);
  });

  it('sheet thường không có pivot vẫn hợp lệ', () => {
    expect(errors(null)).toHaveLength(0);
  });
});
