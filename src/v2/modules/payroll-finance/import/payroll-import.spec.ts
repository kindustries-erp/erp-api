import * as ExcelJS from 'exceljs';
import type { DataSource } from 'typeorm';
import type { PayrollSheet, ProfileListRow } from '../payroll.types';
import type { PayrollItemService } from '../services/payroll-item.service';
import type { PayrollProfileService } from '../services/payroll-profile.service';
import type { PayrollSheetService } from '../services/payroll-sheet.service';
import { PayrollItemImportService } from './payroll-item-import.service';
import { PayrollProfileImportService } from './payroll-profile-import.service';

const ctx = {
  month: '2027-02',
  branchId: 'dt',
  actor: { actorId: 'u1', allowedBranchIds: null },
};
const db = (latest: string | null = null) => {
  const m = { query: () => Promise.resolve([{ month: latest }]) };
  return {
    manager: m,
    transaction: (run: (x: unknown) => unknown) => run(m),
  } as unknown as DataSource;
};
async function fileOf(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  rows.forEach((r) => ws.addRow(r));
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    originalname: 'a.xlsx',
  };
}

const person = (
  code: string,
  over: Partial<ProfileListRow> = {},
): ProfileListRow => ({
  employeeId: code.toLowerCase(),
  employeeCode: code,
  fullName: code,
  employmentType: 'OFFICIAL',
  profile: null,
  paidBy: null,
  ...over,
});
const meal = {
  name: 'Tiền ăn',
  amount: 700_000,
  taxable: false,
  byWorkDays: true,
};
const people = [
  person('NV1', {
    profile: {
      id: 'p1',
      employeeId: 'nv1',
      branchId: 'dt',
      effectiveFrom: '2027-01',
      baseSalary: 10_000_000,
      insured: true,
      insuranceSalary: 6_000_000,
      allowances: [meal],
      dependents: 2,
      taxMethod: 'PROGRESSIVE',
      costSplits: [
        { branchId: 'dt', percent: 60 },
        { branchId: 'lvl', percent: 40 },
      ],
      note: 'giữ',
    },
  }),
  person('NV2'),
  person('NV3', { employmentType: 'APPRENTICE' }),
  person('NV4', { paidBy: 'Lê Văn Lương' }),
];
const HEADER = ['Mã NV', 'Họ tên', 'Lương tháng', 'Mức đóng BHXH', 'Tiền ăn'];

describe('nạp hồ sơ lương', () => {
  const setup = (latest: string | null = null) => {
    const write = jest.fn(() => Promise.resolve({ id: 'x' }));
    const service = new PayrollProfileImportService(db(latest), {
      list: () => Promise.resolve(people),
      write,
    } as unknown as PayrollProfileService);
    const inputs = () =>
      (write.mock.calls as unknown as unknown[][]).map((c) => c[1]);
    return { service, write, inputs };
  };

  it('ô trống giữ hồ sơ cũ, người mới lấy mặc định theo loại hợp đồng', async () => {
    const { service, inputs } = setup();
    const file = await fileOf([
      HEADER,
      ['nv1', 'A', 12_000_000, null, 800_000],
      ['NV2', 'B', 9_000_000],
      ['NV3', 'C', 5_000_000],
      ['NV4', 'D', 5_000_000],
    ]);
    const result = await service.import(file, false, ctx);
    expect(result).toMatchObject({ employees: 3, warningCount: 1 });
    expect(result.warnings[0].message).toContain('do Lê Văn Lương trả lương');
    expect(inputs()).toMatchObject([
      {
        employeeId: 'nv1',
        effectiveFrom: '2027-02',
        baseSalary: 12_000_000,
        insuranceSalary: 6_000_000,
        allowances: [{ ...meal, amount: 800_000 }],
        dependents: 2,
        costSplits: [{ percent: 60 }, { percent: 40 }],
        note: 'giữ',
      },
      {
        employeeId: 'nv2',
        insured: true,
        insuranceSalary: 9_000_000,
        taxMethod: 'PROGRESSIVE',
      },
      { employeeId: 'nv3', insured: false, taxMethod: 'FLAT' },
    ]);
  });

  it('mức đóng 0 là thôi tham gia; người mới thiếu lương thì báo lỗi', async () => {
    const { service, inputs } = setup();
    await service.import(
      await fileOf([HEADER, ['NV1', 'A', null, 0, 0]]),
      false,
      ctx,
    );
    expect(inputs()[0]).toMatchObject({
      baseSalary: 10_000_000,
      insured: false,
      allowances: [],
    });
    const preview = await service.import(
      await fileOf([HEADER, ['NV2', 'B', null]]),
      true,
      ctx,
    );
    expect(preview.errors[0].message).toContain('phải điền lương tháng');
  });

  it('tháng đã chốt lương thì không nhận file', async () => {
    const { service, write } = setup('2027-02');
    const file = await fileOf([HEADER, ['NV1', 'A', 1]]);
    await expect(service.import(file, true, ctx)).rejects.toThrow('Đã chốt');
    expect(write).not.toHaveBeenCalled();
  });

  it('file mẫu nạp lại được, không kèm người do nơi khác trả', async () => {
    const { service, inputs } = setup();
    const buffer = await service.template('2027-02', 'dt');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const codes = wb.worksheets[0].getColumn(1).values.map(String);
    expect(codes).toContain('NV1');
    expect(codes).not.toContain('NV4');
    const preview = await service.import(
      { buffer, originalname: 'mau.xlsx' },
      true,
      ctx,
    );
    expect(preview.errors.map((e) => e.row)).toHaveLength(2);
    expect(inputs()).toEqual([]);
  });
});

describe('nạp khoản phát sinh', () => {
  const lines = [
    {
      employeeId: 'nv1',
      employeeCode: 'NV1',
      fullName: 'A',
      items: [{ kind: 'BONUS', amount: 1_000_000, note: null }],
    },
  ] as unknown as PayrollSheet['lines'];

  it('ô trống bỏ qua, ô 0 gửi để xóa, người lạ chỉ cảnh báo', async () => {
    const save = jest.fn(() => Promise.resolve({ saved: 1, removed: 1 }));
    const service = new PayrollItemImportService(
      db(),
      {
        sheet: () => Promise.resolve({ lines }),
      } as unknown as PayrollSheetService,
      { save } as unknown as PayrollItemService,
    );
    const file = await fileOf([
      ['Mã NV', 'Họ tên', 'Hoa hồng', 'Thưởng', 'Tạm ứng'],
      ['nv1', 'A', 3_000_000, 0, null],
      ['NV9', 'Lạ', 1, 1, 1],
    ]);
    const result = await service.import(file, false, ctx);
    expect(result).toMatchObject({ employees: 1, warningCount: 1 });
    expect(save).toHaveBeenCalledWith(
      '2027-02',
      'dt',
      [
        { employeeId: 'nv1', kind: 'COMMISSION', amount: 3_000_000 },
        { employeeId: 'nv1', kind: 'BONUS', amount: 0 },
      ],
      'u1',
    );
  });
});
