import type { DataSource } from 'typeorm';
import type { PayrollSheetService } from '@/v2/modules/payroll-finance';
import { buildInsuranceWorkbook } from '../export/insurance-workbook.builder';
import { C12ImportService } from '../import/c12-import.service';
import type { C12Row } from '../social-insurance.types';
import { SocialInsuranceService } from './social-insurance.service';

const line = (employeeId: string, base: number) => ({
  employeeId,
  employeeCode: employeeId.toUpperCase(),
  fullName: `Người ${employeeId}`,
  result: {
    insurance: {
      base,
      employeeTotal: base * 0.1,
      employerTotal: base * 0.22,
      employer: { union: base * 0.02 },
    },
  },
});

function setup(
  months: Record<string, ReturnType<typeof line>[]>,
  rows: C12Row[] | null = null,
  owner: object | null = null,
  extraData: object = {},
) {
  const writes: unknown[][] = [];
  const manager = {
    query: (text: string, params: unknown[]) => {
      if (text.includes('INSERT')) {
        writes.push([text.split(/\s+/)[2], ...params]);
        return Promise.resolve([{ id: 'x' }]);
      }
      return Promise.resolve(
        ['a', 'b'].map((id) => ({
          employeeId: id,
          employeeCode: id.toUpperCase(),
          fullName: `Người ${id}`,
          code: id === 'a' ? '0000000001' : null,
          nationalId: null,
        })),
      );
    },
    findOne: (_e: unknown, { where }: { where: object }) =>
      Promise.resolve(
        'code' in where
          ? owner
          : rows && { rows, notes: {}, fileName: 'c12.xlsx', extraData },
      ),
    delete: () => Promise.resolve({ affected: 1 }),
    create: (_e: unknown, row: object) => row,
    save: (row: object) => {
      writes.push(['save', row]);
      return Promise.resolve(row);
    },
  };
  const service = new SocialInsuranceService(
    {
      manager,
      query: () => Promise.resolve([[], rows ? 1 : 0]),
      transaction: (run: (x: unknown) => unknown) => run(manager),
    } as unknown as DataSource,
    {
      sheet: (month: string) =>
        Promise.resolve({
          branch: { id: 'dt', code: 'ĐT', name: 'Đào Trí' },
          status: 'LOCKED',
          lines: months[month] ?? [],
        }),
    } as unknown as PayrollSheetService,
  );
  return { service, writes };
}
const c12 = (name: string, code: string | null, amount: number): C12Row => ({
  code,
  nationalId: null,
  fullName: `Người ${name}`,
  base: 10_000_000,
  amount,
});

describe('SocialInsuranceService', () => {
  it('bỏ người không đóng, không tính kinh phí công đoàn vào số nộp cơ quan BHXH', async () => {
    const { service } = setup({
      '2027-01': [line('a', 10_000_000), line('b', 0)],
    });
    const sheet = await service.sheet('2027-01', 'dt');
    expect(sheet.totals).toMatchObject({
      people: 1,
      employee: 1_000_000,
      employer: 2_000_000,
      total: 3_000_000,
      c12Amount: null,
      mismatches: 0,
    });
    expect(sheet.changes).toBeNull();
  });

  it('so C12 và tháng trước', async () => {
    const { service } = setup(
      {
        '2027-01': [line('a', 9_000_000)],
        '2027-02': [line('a', 10_000_000), line('b', 10_000_000)],
      },
      [c12('a', '0000000001', 3_000_000), c12('lạ', null, 500_000)],
    );
    const sheet = await service.sheet('2027-02', 'dt');
    expect(sheet.rows.map((r) => r.status)).toEqual([
      'MATCH',
      'MISSING',
      'EXTRA',
    ]);
    expect(sheet.changes?.map((c) => c.kind)).toEqual([
      'BASE_CHANGE',
      'INCREASE',
    ]);
    expect(sheet.totals).toMatchObject({
      mismatches: 2,
      missingCodes: 1,
      c12Amount: 3_500_000,
    });
    expect((await buildInsuranceWorkbook(sheet)).length).toBeGreaterThan(1000);
  });

  it('nạp C12: lưu mã số mới cho người chưa có, không đè mã cũ; file mẫu nạp lại được', async () => {
    const { service, writes } = setup({
      '2027-01': [line('a', 10_000_000), line('b', 10_000_000)],
    });
    const importer = new C12ImportService(service);
    const sheet = await service.sheet('2027-01', 'dt');
    const buffer = await importer.template(sheet);
    const ctx = {
      month: '2027-01',
      branchId: 'dt',
      fileName: 'c12.xlsx',
      actorId: 'u',
    };
    const file = { buffer, originalname: 'c12.xlsx' };
    expect(await importer.import(file, true, ctx)).toMatchObject({
      totalRows: 2,
      errorCount: 0,
    });
    expect(writes).toEqual([]);
    const result = await service.saveStatement(
      {
        ...ctx,
        rows: [c12('a', '0000000009', 1), c12('b', '0000000002', 1)],
      },
      'u',
    );
    expect(result).toEqual({ learned: 1 });
    expect(writes.at(-1)).toEqual([
      'social_insurance_codes_finance',
      'b',
      '0000000002',
      'u',
    ]);
  });

  it('mã số: đúng 10 chữ số, không trùng người khác, đúng chi nhánh', async () => {
    const input = {
      month: '2027-01',
      branchId: 'dt',
      employeeId: 'b',
      code: '1234567890',
    };
    const { service, writes } = setup({});
    await expect(
      service.saveCode({ ...input, code: '12' }, 'u'),
    ).rejects.toThrow('10 chữ số');
    await expect(
      service.saveCode({ ...input, employeeId: 'x' }, 'u'),
    ).rejects.toThrow('không thuộc chi nhánh');
    await expect(
      setup({}, null, {}).service.saveCode(input, 'u'),
    ).rejects.toThrow('người khác');
    await service.saveCode(input, 'u');
    expect(writes).toHaveLength(1);
  });

  it('chưa nạp C12 thì chưa ghi chú được', async () => {
    await expect(
      setup({}).service.saveNote('2027-01', 'dt', 'a', 'x'),
    ).rejects.toThrow('chưa nạp C12');
  });

  it('C12 đã gỡ thì coi như chưa nạp; chưa nạp thì không gỡ được', async () => {
    const rows = [c12('a', '0000000001', 3_000_000)];
    const months = { '2027-01': [line('a', 10_000_000)] };
    const removed = setup(months, rows, null, { removedAt: '2027-02-01' });
    const sheet = await removed.service.sheet('2027-01', 'dt');
    expect(sheet.statement).toBeNull();
    expect(sheet.totals).toMatchObject({ c12Amount: null, mismatches: 0 });
    await expect(
      setup(months, rows).service.removeStatement('2027-01', 'dt', 'u'),
    ).resolves.toEqual({ removed: true });
    await expect(
      setup(months).service.removeStatement('2027-01', 'dt', 'u'),
    ).rejects.toThrow('chưa nạp C12');
  });
});
