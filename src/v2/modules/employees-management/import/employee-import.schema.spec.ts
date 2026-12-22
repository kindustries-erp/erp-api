import * as ExcelJS from 'exceljs';

import { ImportErrorCode, parseImportRows } from '@/v2/core/engines/xlsx';

import { EMPLOYEE_IMPORT_SCHEMA } from './employee-import.schema';

/** Bố cục giống file nhân sự BHXH: 3 dòng tiêu đề, dòng nhóm cột, header ở dòng 5. */
function bhxhSheet(dataRows: unknown[][]): ExcelJS.Worksheet {
  const ws = new ExcelJS.Workbook().addWorksheet('DS nhan su 2025-2026');
  ws.addRow(['CÔNG TY CỔ PHẦN ABC']);
  ws.addRow(['DANH SÁCH TẤT CẢ NHÂN SỰ']);
  ws.addRow([]);
  ws.addRow(Array(11).fill('THÔNG TIN NHÂN SỰ'));
  ws.addRow([
    'STT',
    'Họ và tên',
    'Số CCCD (đã đối chiếu)',
    'Ngày sinh',
    'Giới tính',
    'Mã số BHXH',
    'Nơi làm việc',
    'Chức vụ',
    'Ngày vào làm',
    'Ngày nghỉ việc',
    'Tình trạng (10/2026)',
    'HĐ học việc (số – ngày – lương)',
    'HĐ thử việc (số – ngày – lương)',
    'HĐLĐ (số – ngày – lương)',
    'File HĐ/CCCD trong thư mục 3.2',
    'HỒ SƠ CẦN BỔ SUNG',
  ]);
  dataRows.forEach((r) => ws.addRow(r));
  return ws;
}

describe('EMPLOYEE_IMPORT_SCHEMA', () => {
  it('nhận header ở dòng 5 và đọc đủ cột của file BHXH', () => {
    const ws = bhxhSheet([
      [
        1,
        'Trần Văn A',
        '001090000001',
        '01/06/1993',
        'Nam',
        '8300000001',
        'ĐT',
        'KTV',
        '10/09/2025',
        null,
        'Đang làm',
        null,
        null,
        'HĐLĐ-01 – 10/09/2025 – 5,000',
        'CCCD;HDLD',
        'Đủ',
      ],
    ]);
    const res = parseImportRows(ws, EMPLOYEE_IMPORT_SCHEMA);
    expect(res.headerRow).toBe(5);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.rows[0].data).toMatchObject({
      fullName: 'Trần Văn A',
      nationalId: '001090000001',
      gender: 'Nam',
      socialInsuranceNo: '8300000001',
      branchCode: 'ĐT',
      jobTitle: 'KTV',
      statusText: 'Đang làm',
      contractLabor: 'HĐLĐ-01 – 10/09/2025 – 5,000',
      documentFiles: 'CCCD;HDLD',
      missingDocuments: 'Đủ',
      leaveDate: null,
    });
    expect(res.rows[0].data.startDate?.toISOString()).toBe(
      '2025-09-09T17:00:00.000Z',
    );
  });

  it('dữ liệu bẩn: cảnh báo và để trống, không chặn', () => {
    const ws = bhxhSheet([
      [
        1,
        'Lê B',
        '[CẦN BỔ SUNG: CCCD]',
        '02/07/1993',
        'nam',
        null,
        'LVL/ĐT',
        'TP',
        '45900',
        'Đã nghỉ 22/07',
        'Đã nghỉ (30/06/26)',
      ],
      [
        2,
        'Phạm C',
        '083 093 007 232',
        null,
        'X',
        '12345',
        'ĐT',
        null,
        '26//11/2025',
      ],
    ]);
    const res = parseImportRows(ws, EMPLOYEE_IMPORT_SCHEMA);
    expect(res.errors).toEqual([]);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].data).toMatchObject({
      nationalId: null,
      gender: 'Nam',
      leaveDate: null,
    });
    expect(res.rows[0].invalid).toEqual({
      nationalId: '[CẦN BỔ SUNG: CCCD]',
      leaveDate: 'Đã nghỉ 22/07',
    });
    expect(res.rows[1].data.nationalId).toBe('083093007232');
    expect(res.rows[1].data.startDate?.toISOString()).toBe(
      '2025-11-25T17:00:00.000Z',
    );
    expect(res.warnings.map((w) => [w.row, w.column])).toEqual([
      [6, 'Số CCCD'],
      [6, 'Ngày nghỉ việc'],
      [7, 'Giới tính'],
      [7, 'Mã số BHXH'],
    ]);
    expect(res.warnings.every((w) => w.severity === 'warning')).toBe(true);
  });

  it('chặn khi thiếu họ tên hoặc trùng CCCD trong file', () => {
    const ws = bhxhSheet([
      [1, '', '001090000001'],
      [2, 'A', '001090000002'],
      [3, 'B', '001090000002'],
    ]);
    const res = parseImportRows(ws, EMPLOYEE_IMPORT_SCHEMA);
    expect(res.errors.map((e) => [e.row, e.code])).toEqual([
      [6, ImportErrorCode.REQUIRED],
      [8, ImportErrorCode.DUPLICATE],
    ]);
  });

  it('mã số BHXH nhận 10 số (cũ) hoặc 12 số (mới), số khác thì cảnh báo', () => {
    const ws = bhxhSheet([
      [1, 'A', null, null, null, '8321745997'],
      [2, 'B', null, null, null, '083093007232'],
      [3, 'C', null, null, null, '83217459'],
    ]);
    const res = parseImportRows(ws, EMPLOYEE_IMPORT_SCHEMA);
    expect(res.rows.map((r) => r.data.socialInsuranceNo)).toEqual([
      '8321745997',
      '083093007232',
      null,
    ]);
    expect(res.warnings.map((w) => [w.row, w.key])).toEqual([
      [8, 'socialInsuranceNo'],
    ]);
  });
});
