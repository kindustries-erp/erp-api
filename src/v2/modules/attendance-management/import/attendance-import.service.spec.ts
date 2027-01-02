import * as ExcelJS from 'exceljs';
import type { DataSource } from 'typeorm';
import type { AttendanceGrid } from '../attendance.types';
import type { AttendanceQueryService } from '../services/attendance-query.service';
import { AttendanceImportService } from './attendance-import.service';

const grid = {
  members: [
    { employeeId: 'e1', employeeCode: 'NV1', fullName: 'An', cells: [] },
    {
      employeeId: 'e2',
      employeeCode: 'NV2',
      fullName: 'Bình',
      cells: [
        { day: 2, code: 'X', overtimeHours: 0, elsewhere: 'Lê Văn Lương' },
        { day: 3, code: 'X', overtimeHours: 1.5 },
      ],
    },
  ],
} as unknown as AttendanceGrid;

const ctx = { month: '2027-02', branchId: 'dt', actorId: 'u1' };

function setup() {
  const query = jest.fn((text: string, params: unknown[] = []) => {
    if (text.includes('FROM employees_management e'))
      return Promise.resolve(grid.members);
    if (text.includes('INSERT INTO'))
      return Promise.resolve(
        (params[1] as string[]).map((id, i) => ({
          employee_id: id,
          day: Number((params[2] as string[])[i].slice(8)),
        })),
      );
    return Promise.resolve([{ ok: 1 }]);
  });
  const m = {
    query,
    findOne: () =>
      Promise.resolve({
        id: 's1',
        branchId: 'dt',
        period: '2027-02-01',
        status: 'DRAFT',
      }),
  };
  const dataSource = {
    manager: m,
    transaction: (run: (x: unknown) => unknown) => run(m),
  };
  return {
    query,
    service: new AttendanceImportService(
      dataSource as unknown as DataSource,
      {
        grid: () => Promise.resolve(grid),
      } as unknown as AttendanceQueryService,
    ),
  };
}

async function fileOf(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('T02');
  ws.addRow(['BẢNG CHẤM CÔNG']);
  ws.addRow(['Mã NV', 'Họ tên', 1, 2, 3, 30]);
  rows.forEach((r) => ws.addRow(r));
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    originalname: 'cong.xlsx',
  };
}

describe('AttendanceImportService', () => {
  it('đọc tiêu đề là số ngày; người lạ chỉ cảnh báo và không được nạp', async () => {
    const { service, query } = setup();
    const file = await fileOf([
      ['nv1', 'An', 'X+2', 0.5, 'P'],
      ['NV9', 'Lạ', 'X', 'X', 'X'],
    ]);
    const preview = await service.import(file, true, ctx);
    expect(preview).toMatchObject({
      errorCount: 0,
      warningCount: 1,
      employees: 1,
      cells: 3,
    });
    expect(preview.warnings[0].message).toContain('NV9');

    await service.import(file, false, ctx);
    const insert = query.mock.calls.find(([t]) => t.includes('INSERT INTO'))!;
    expect(insert[1]!.slice(1, 7)).toEqual([
      ['e1', 'e1', 'e1'],
      ['2027-02-01', '2027-02-02', '2027-02-03'],
      ['X', 'N', 'P'],
      [1, 0.5, 1],
      [2, 0, 0],
      ['X+2', '0.5', 'P'],
    ]);
  });

  it('ký hiệu lạ, ngày không có trong tháng, ngày đã chấm nơi khác: báo lỗi và không ghi', async () => {
    const { service, query } = setup();
    const file = await fileOf([
      ['NV1', 'An', 'ZZ'],
      ['NV2', 'Bình', 'X', 'X', null, 'X'],
    ]);
    const { errors } = await service.import(file, true, ctx);
    expect(errors.map((e) => e.message).join('\n')).toMatch(
      /không hiểu "ZZ"[\s\S]*Đã chấm ở Lê Văn Lương[\s\S]*không có ngày đó/,
    );
    await expect(service.import(file, false, ctx)).rejects.toThrow();
    expect(query.mock.calls.some(([t]) => t.includes('INSERT'))).toBe(false);
  });

  it('file mẫu điền sẵn nhân viên và công đã có, nạp lại được ngay', async () => {
    const { service } = setup();
    const buffer = await service.template('2027-02', 'dt');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Cham_cong')!;
    expect(ws.getRow(3).getCell(1).value).toBe('NV2');
    expect(ws.getRow(3).getCell(4).value).toBeNull();
    expect(ws.getRow(3).getCell(5).value).toBe('X+1.5');
    const again = await service.import(
      { buffer, originalname: 'mau.xlsx' },
      true,
      ctx,
    );
    expect(again).toMatchObject({ errorCount: 0, cells: 1 });
  });
});
