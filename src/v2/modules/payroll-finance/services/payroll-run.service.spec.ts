import type { DataSource } from 'typeorm';
import type { PayrollSheet } from '../payroll.types';
import { PayrollRunService } from './payroll-run.service';
import type { PayrollSheetService } from './payroll-sheet.service';

type Row = Record<string, unknown>;

function setup(
  latest: string | null,
  sheet: Partial<PayrollSheet> = {},
  paid = 0,
) {
  const calls: string[] = [];
  const saved: unknown[] = [];
  const deleted: unknown[] = [];
  const m = {
    query: (text: string, params: unknown[] = []) => {
      if (text.includes('pg_advisory')) calls.push(String(params[0]));
      if (text.includes('max(period)'))
        return Promise.resolve([{ month: latest }]);
      if (text.includes('payroll_payments_finance'))
        return Promise.resolve([{ paid }]);
      return Promise.resolve([{ id: 'dt' }, { id: 'lvl' }]);
    },
    create: (_e: unknown, row: Row) => ({ ...row }),
    save: (...args: unknown[]) => {
      const row = args.length > 1 ? args[1] : args[0];
      if (!Array.isArray(row)) (row as Row).id ??= 'r1';
      saved.push(row);
      return Promise.resolve(row);
    },
    findOne: () =>
      Promise.resolve({ id: 'r1', branchId: 'dt', period: '2027-01-01' }),
    delete: (_e: unknown, where: unknown) => {
      deleted.push(where);
      return Promise.resolve();
    },
  };
  const draft = jest.fn(() => {
    calls.push('draft');
    return Promise.resolve({
      blockers: [],
      standardDays: 26,
      totals: {},
      lines: [
        {
          employeeId: 'a',
          result: { gross: 10, net: 8, employerCost: 12 },
        },
      ],
      ...sheet,
    });
  });
  const service = new PayrollRunService(
    {
      transaction: (run: (x: unknown) => unknown) => run(m),
    } as unknown as DataSource,
    { draft } as unknown as PayrollSheetService,
  );
  return { service, calls, saved, deleted };
}

describe('PayrollRunService', () => {
  it('khóa lương và mọi bảng công rồi mới tính, lưu nguyên từng dòng', async () => {
    const { service, calls, saved } = setup(null);
    await service.lock('2027-01', 'dt', 'u1');
    expect(calls).toEqual([
      'payroll:dt',
      'attendance:dt',
      'attendance:lvl',
      'draft',
    ]);
    expect(saved[1]).toMatchObject([
      { runId: 'r1', employeeId: 'a', period: '2027-01-01', net: 8 },
    ]);
  });

  it('còn việc thiếu thì không chốt', async () => {
    const { service, saved } = setup(null, {
      blockers: ['Bảng công chưa chốt'],
    });
    await expect(service.lock('2027-01', 'dt', null)).rejects.toThrow(
      'Bảng công chưa chốt',
    );
    expect(saved).toEqual([]);
  });

  it('không chốt lại tháng đã chốt, không chốt tháng chưa tới', async () => {
    await expect(
      setup('2027-01').service.lock('2027-01', 'dt', null),
    ).rejects.toThrow('đã chốt');
    expect(() => setup(null).service.lock('2099-01', 'dt', null)).toThrow(
      'quá xa',
    );
  });

  it('bỏ chốt: chỉ tháng mới nhất, xóa dòng lương và giữ lý do', async () => {
    await expect(
      setup('2027-02').service.reopen('r1', 'sai', null),
    ).rejects.toThrow('tháng mới nhất');
    const { service, saved, deleted } = setup('2027-01');
    await service.reopen('r1', ' sai ', 'u1');
    expect(deleted).toEqual([{ runId: 'r1' }]);
    expect(saved[0]).toMatchObject({
      isDeleted: true,
      reopenReason: 'sai',
      reopenedBy: 'u1',
    });
  });

  it('đã khớp tiền chi thì không bỏ chốt', async () => {
    const { service, deleted } = setup('2027-01', {}, 2);
    await expect(service.reopen('r1', 'sai', null)).rejects.toThrow(
      'bỏ khớp trước',
    );
    expect(deleted).toEqual([]);
  });
});
