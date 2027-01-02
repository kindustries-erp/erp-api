import type { DataSource } from 'typeorm';
import { PayrollSheetService } from './payroll-sheet.service';

const branches = [
  { id: 'dt', code: 'ĐT', name: 'Đào Trí' },
  { id: 'lvl', code: 'LVL', name: 'Lê Văn Lương' },
];
const totals = { employees: 2, net: 9 };

/** Hai chi nhánh đều đã chốt: số phải lấy từ bản lưu, không tính lại. */
function setup() {
  const query = jest.fn((text: string) =>
    Promise.resolve(
      text.includes('FROM branches_management')
        ? branches
        : text.includes('journal_entries_finance')
          ? [{ id: 'j1', status: 'PENDING' }]
          : [],
    ),
  );
  const m = {
    query,
    findOne: () =>
      Promise.resolve({ id: 'r1', lockedAt: null, standardDays: 26, totals }),
    find: () =>
      Promise.resolve([
        { detail: { employeeCode: 'NV2' } },
        { detail: { employeeCode: 'NV1' } },
      ]),
  };
  return {
    query,
    service: new PayrollSheetService({ manager: m } as unknown as DataSource),
  };
}

describe('PayrollSheetService', () => {
  it('đã chốt thì đọc bản lưu, xếp theo mã nhân viên', async () => {
    const { service, query } = setup();
    const sheet = await service.sheet('2027-01', 'dt');
    expect(sheet).toMatchObject({
      status: 'LOCKED',
      runId: 'r1',
      totals,
      journal: { id: 'j1' },
    });
    expect(sheet.lines.map((l) => l.employeeCode)).toEqual(['NV1', 'NV2']);
    expect(
      query.mock.calls.every(([t]) => /branches|journal_entries/.test(t)),
    ).toBe(true);
  });

  it('tổng hợp mỗi chi nhánh một dòng, không kèm lương từng người', async () => {
    const { branches: rows } = await setup().service.overview('2027-01');
    expect(rows.map((r) => r.branch.id)).toEqual(['dt', 'lvl']);
    expect(rows[0]).toMatchObject({ net: 9, missing: 0 });
    expect(rows[0]).not.toHaveProperty('lines');
  });

  it('tháng chưa khai mức pháp định thì báo rõ', async () => {
    const { service } = setup();
    const m = {
      query: () => Promise.resolve([]),
    } as unknown as DataSource['manager'];
    await expect(service.draft(m, '2027-01', branches[0])).rejects.toThrow(
      'Chưa khai mức pháp định',
    );
  });
});
