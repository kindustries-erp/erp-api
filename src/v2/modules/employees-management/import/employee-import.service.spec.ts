import { BadRequestException, ConflictException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { DataSource, QueryFailedError } from 'typeorm';

import { ImportPreview } from '@/v2/core/engines/xlsx';

import { EmployeeImportRow } from './employee-import.schema';
import { EmployeeImportService } from './employee-import.service';

const NOW = new Date('2026-12-01T00:00:00Z');
const BRANCHES = [
  { id: 'b-dt', code: 'ĐT', name: 'Đào Trí' },
  { id: 'b-lvl', code: 'LVL', name: 'Lê Văn Lương' },
];

/** Nhân viên đã có trong DB: NV-001 có CCCD ...0001, NV-002 đã xóa mềm (mã vẫn tính khi sinh mã). */
function existingEmployee() {
  return {
    id: 'e1',
    employeeCode: 'NV-001',
    nationalId: '001090000001',
    fullName: 'Tên cũ',
    jobTitle: 'Cũ',
    status: 'ACTIVE',
    extraData: { keep: 1, gender: 'Nữ' },
  };
}

function fakeDataSource(opts: { saveError?: Error } = {}) {
  const e1 = existingEmployee();
  const saved: unknown[][] = [];
  const qb: Record<string, jest.Mock> = {};
  for (const m of ['select', 'where', 'andWhere']) qb[m] = jest.fn(() => qb);
  qb.getMany = jest.fn(async () => [e1]);
  qb.getRawMany = jest.fn(async () => [{ code: 'NV-001' }, { code: 'NV-002' }]);
  const repo = {
    createQueryBuilder: jest.fn(() => qb),
    findBy: jest.fn(async () => [e1]),
    create: jest.fn((x: object) => ({ ...x })),
    save: jest.fn(async (list: unknown[]) => {
      if (opts.saveError) throw opts.saveError;
      saved.push(list);
      return list;
    }),
  };
  const manager = {
    query: jest.fn(async (sql: string) =>
      sql.includes('branches_management')
        ? BRANCHES
        : sql.includes('banks_management')
          ? [
              {
                id: 'bank-vcb',
                code: 'VCB',
                short_name: 'Vietcombank',
                name: 'NH Ngoại thương',
                aliases: [],
              },
            ]
          : [],
    ),
    getRepository: jest.fn(() => repo),
  };
  const dataSource = {
    manager,
    transaction: jest.fn(async (cb: (m: typeof manager) => Promise<unknown>) =>
      cb(manager),
    ),
  } as unknown as DataSource;
  return { dataSource, manager, repo, saved, e1 };
}

async function fileOf(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('DS');
  ws.addRow(['DANH SÁCH NHÂN SỰ']);
  ws.addRow([
    'STT',
    'Họ và tên',
    'Số CCCD',
    'Nơi làm việc',
    'Chức vụ',
    'Ngày sinh',
    'Tình trạng',
    'Giới tính',
  ]);
  rows.forEach((r) => ws.addRow(r));
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    originalname: 'nhan-su.xlsx',
  };
}

const GOOD_ROWS = [
  [
    1,
    'Nguyễn Văn Mới',
    '001090000005',
    'ĐT',
    'KTV',
    '01/01/1995',
    'Đang làm',
    'Nam',
  ],
  [
    2,
    'Tên Đã Có',
    '001090000001',
    'LVL',
    'Trưởng nhóm',
    null,
    'Đã nghỉ (01/05/2026)',
    null,
  ],
  [
    3,
    'Chưa Có CCCD',
    '[CẦN BỔ SUNG: CCCD]',
    'LVL/ĐT',
    null,
    null,
    'Đang làm',
    null,
  ],
];

describe('EmployeeImportService', () => {
  it('xem trước: summary tạo/cập nhật, cảnh báo CCCD và chi nhánh, không ghi DB', async () => {
    const { dataSource, repo } = fakeDataSource();
    const service = new EmployeeImportService(dataSource);
    const res = (await service.run(await fileOf(GOOD_ROWS), {
      dryRun: true,
      ctx: { now: NOW },
    })) as ImportPreview<EmployeeImportRow>;
    expect(res).toMatchObject({
      dryRun: true,
      totalRows: 3,
      validCount: 3,
      errorCount: 0,
      summary: { toCreate: 2, toUpdate: 1 },
    });
    // "LVL/ĐT" khớp cả 2 chi nhánh nên không còn cảnh báo nơi làm
    expect(res.warnings.map((w) => [w.row, w.column])).toEqual([
      [5, 'Số CCCD'],
    ]);
    expect(repo.save).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('lỗi nghiệp vụ (ngày sinh tương lai) chặn chạy thật', async () => {
    const { dataSource, repo } = fakeDataSource();
    const service = new EmployeeImportService(dataSource);
    const file = await fileOf([
      [1, 'Bé Tương Lai', null, 'ĐT', null, '01/01/2030', 'Đang làm'],
    ]);
    const err = await service.run(file, { ctx: { now: NOW } }).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().errors).toEqual([
      expect.objectContaining({ row: 3, severity: 'error' }),
    ]);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('chạy thật: khóa, sinh mã nối tiếp, khớp CCCD chỉ điền ô trống', async () => {
    const { dataSource, manager, saved, e1 } = fakeDataSource();
    const service = new EmployeeImportService(dataSource);
    const res = await service.run(await fileOf(GOOD_ROWS), {
      ctx: { now: NOW },
    });
    expect(res).toMatchObject({
      result: { created: 2, updated: 1, unchanged: 0 },
    });
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['employees_management_import'],
    );
    const list = saved[0] as Array<Record<string, unknown>>;
    expect(list.map((e) => e.employeeCode)).toEqual([
      'NV-003',
      'NV-001',
      'NV-004',
    ]);
    expect(list[0]).toMatchObject({
      fullName: 'Nguyễn Văn Mới',
      branchIds: ['b-dt'],
      status: 'ACTIVE',
      isDeleted: false,
      extraData: expect.objectContaining({ gender: 'Nam' }),
    });
    // bản ghi cũ: không ghi đè giá trị trong DB, chỉ điền ô trống (chi nhánh, khóa extra_data mới)
    expect(e1).toMatchObject({
      employeeCode: 'NV-001',
      fullName: 'Tên cũ',
      jobTitle: 'Cũ',
      branchIds: ['b-lvl'],
      status: 'ACTIVE',
      extraData: expect.objectContaining({
        keep: 1,
        gender: 'Nữ',
        statusText: 'Đã nghỉ (01/05/2026)',
      }),
    });
    expect(e1).not.toHaveProperty('leaveDate');
    expect(list[2]).toMatchObject({
      branchIds: ['b-lvl', 'b-dt'],
      extraData: expect.objectContaining({
        importRaw: { nationalId: '[CẦN BỔ SUNG: CCCD]' },
      }),
    });
    expect(list[2]).not.toHaveProperty('nationalId');
  });

  it('trùng unique khi ghi (đua ghi) → 409', async () => {
    const dbError = new QueryFailedError('INSERT', [], new Error('dup'));
    (dbError as unknown as { driverError: { code: string } }).driverError = {
      code: '23505',
    };
    const { dataSource } = fakeDataSource({ saveError: dbError });
    const service = new EmployeeImportService(dataSource);
    await expect(
      service.run(await fileOf(GOOD_ROWS), { ctx: { now: NOW } }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('template có sheet nhập liệu và sheet tra cứu chi nhánh', async () => {
    const { dataSource } = fakeDataSource();
    const service = new EmployeeImportService(dataSource);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await service.buildEmployeeTemplate()) as unknown as ArrayBuffer,
    );
    expect(wb.getWorksheet('Nhân viên')?.getCell('B1').value).toBe(
      'Họ và tên (*)',
    );
    expect(wb.getWorksheet('Ngân hàng')?.getRow(2).values).toEqual([
      undefined,
      'VCB',
      'Vietcombank',
      'NH Ngoại thương',
    ]);
    expect(wb.getWorksheet('Chi nhánh')?.getRow(2).values).toEqual([
      undefined,
      'ĐT',
      'Đào Trí',
    ]);
  });

  it('overrides: vá CCCD dòng trùng thì hết lỗi và commit; bỏ qua dòng thì không ghi', async () => {
    const { dataSource, saved } = fakeDataSource();
    const service = new EmployeeImportService(dataSource);
    const file = await fileOf([
      [1, 'Người Một', '001090000007', 'ĐT', null, null, 'Đang làm'],
      [2, 'Người Hai', '001090000007', 'ĐT', null, null, 'Đang làm'],
      [3, 'Người Ba', null, 'ĐT', null, null, 'Đang làm'],
    ]);
    const before = (await service.run(file, {
      dryRun: true,
      ctx: { now: NOW },
    })) as ImportPreview<EmployeeImportRow>;
    expect(before.errors).toEqual([
      expect.objectContaining({ row: 4, key: 'nationalId', column: 'Số CCCD' }),
    ]);
    expect(before.issueRows).toEqual([
      expect.objectContaining({
        rowNumber: 4,
        values: expect.objectContaining({ nationalId: '001090000007' }),
      }),
    ]);

    const overrides = {
      cells: { 4: { nationalId: '001090000008' } },
      skipRows: [5],
    };
    const res = await service.run(file, { ctx: { now: NOW }, overrides });
    expect(res).toMatchObject({ result: { created: 2, updated: 0 } });
    const list = saved[0] as Array<Record<string, unknown>>;
    expect(list.map((e) => [e.fullName, e.nationalId])).toEqual([
      ['Người Một', '001090000007'],
      ['Người Hai', '001090000008'],
    ]);
  });
});
