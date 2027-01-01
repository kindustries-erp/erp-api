import type { DataSource } from 'typeorm';
import { AttendanceCommandService } from './attendance-command.service';

type Row = Record<string, unknown>;

/** DB giả: `sheet` là bảng công đang có, `sql` trả kết quả theo đoạn chữ trong câu lệnh. */
function setup(sheet: Row | null, sql: [string, Row[]][] = []) {
  const saved: Row[] = [];
  const query = jest.fn((text: string, _params?: unknown[]) =>
    Promise.resolve(
      sql.find(([part]) => text.includes(part))?.[1] ??
        (text.includes('FROM branches_management') ? [{ ok: 1 }] : []),
    ),
  );
  const m = {
    query,
    findOne: jest.fn(() => Promise.resolve(sheet)),
    create: (_e: unknown, row: Row) => ({ ...row }),
    save: (row: Row) => {
      row.id ??= 'new';
      saved.push(row);
      return Promise.resolve(row);
    },
  };
  const dataSource = { transaction: (run: (x: unknown) => unknown) => run(m) };
  return {
    service: new AttendanceCommandService(dataSource as unknown as DataSource),
    saved,
    sqlText: () => query.mock.calls.map(([text]) => text).join('\n'),
  };
}

const draft = () => ({
  id: 's1',
  branchId: 'dt',
  period: '2027-01-01',
  status: 'DRAFT',
  standardDays: 26,
});
const locked = () => ({ ...draft(), status: 'LOCKED' });
const members: [string, Row[]] = [
  'FROM employees_management e',
  [{ employeeId: 'e1', fullName: 'An' }],
];
const cell = { employeeId: 'e1', day: 4, code: 'X' as const };

describe('AttendanceCommandService', () => {
  it('sửa ô khi chưa có bảng công: tạo bảng với công chuẩn theo lịch', async () => {
    const { service, saved } = setup(null, [
      members,
      ['INSERT INTO', [{ employee_id: 'e1', day: 4 }]],
    ]);
    await expect(
      service.saveCells('2027-01', 'dt', [cell], 'u1'),
    ).resolves.toEqual({ saved: 1, removed: 0 });
    expect(saved[0]).toMatchObject({
      branchId: 'dt',
      period: '2027-01-01',
      standardDays: 26,
    });
  });

  it('bảng đã chốt thì không sửa ô, không đổi công chuẩn', async () => {
    const { service } = setup(locked());
    await expect(
      service.saveCells('2027-01', 'dt', [cell], null),
    ).rejects.toThrow('đã chốt');
    await expect(
      service.setStandardDays('2027-01', 'dt', 25, null),
    ).rejects.toThrow('đã chốt');
  });

  it('ngày đã chấm ở chi nhánh khác: báo tên và ngày', async () => {
    const { service } = setup(draft(), [members, ['INSERT INTO', []]]);
    await expect(
      service.saveCells('2027-01', 'dt', [cell], null),
    ).rejects.toThrow('An ngày 4');
  });

  it('chặn người ngoài chi nhánh, ngày không có trong tháng, ô gửi hai lần', async () => {
    const run = (cells: (typeof cell)[], month = '2027-01') =>
      setup(draft(), [members]).service.saveCells(month, 'dt', cells, null);
    await expect(run([{ ...cell, employeeId: 'la' }])).rejects.toThrow(
      'không thuộc chi nhánh',
    );
    await expect(run([{ ...cell, day: 32 }])).rejects.toThrow(
      'không có ngày 32',
    );
    await expect(run([cell, cell])).rejects.toThrow('hai lần');
  });

  it('chốt: cần có công, tháng trước phải chốt rồi', async () => {
    const lock = (entries: number, earlier: string | null) => {
      const s = setup(draft(), [['AS entries', [{ entries, earlier }]]]);
      return { ...s, result: s.service.lock('2027-01', 'dt', 'u1') };
    };
    await expect(lock(0, null).result).rejects.toThrow('chưa có ô nào');
    await expect(lock(5, '2026-12-01').result).rejects.toThrow('12/2026 trước');
    const ok = lock(5, null);
    await ok.result;
    expect(ok.saved[0]).toMatchObject({ status: 'LOCKED', lockedBy: 'u1' });
  });

  it('chưa tới tháng thì không chốt', () => {
    expect(() => setup(draft()).service.lock('2999-01', 'dt', null)).toThrow(
      'Chưa tới tháng này',
    );
  });

  it('bỏ chốt: chỉ tháng mới nhất, lưu lý do', async () => {
    const newer = setup(locked(), [['AS later', [{ later: 1 }]]]);
    await expect(newer.service.reopen('s1', 'sai', 'u1')).rejects.toThrow(
      'tháng mới nhất',
    );
    const free: [string, Row[]] = ['AS later', [{ later: 0 }]];
    const paid = setup(locked(), [free, ['AS paid', [{ paid: 3 }]]]);
    await expect(paid.service.reopen('s1', 'sai', 'u1')).rejects.toThrow(
      'hãy bỏ chốt lương trước',
    );
    const ok = setup(locked(), [free, ['AS paid', [{ paid: 0 }]]]);
    await ok.service.reopen('s1', ' sai công ', 'u1');
    expect(ok.saved[0]).toMatchObject({
      status: 'DRAFT',
      reopenReason: 'sai công',
      reopenedBy: 'u1',
    });
    await expect(
      setup(draft()).service.reopen('s1', 'sai', null),
    ).rejects.toThrow('chưa chốt');
  });
});
