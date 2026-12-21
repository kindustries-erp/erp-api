import type { DataSource } from 'typeorm';

import type { PlannedRow } from '../import/statement-import.planner';
import { CashflowStatementGapService } from './cashflow-statement-gap.service';

const saved = [
  { id: '1', date: '2026-10-01', net: 10, balance: 10 },
  { id: '2', date: '2026-10-20', net: 5, balance: 45 },
];
const planned = (o: {
  status: PlannedRow['status'];
  credit: number;
  balance: number | null;
  id?: string;
  at?: string;
}) =>
  ({
    status: o.status,
    existing: o.id ? { id: o.id } : undefined,
    row: {
      transactedAt: new Date(o.at ?? '2026-10-10T03:00:00Z'),
      creditAmount: o.credit,
      debitAmount: 0,
      balance: o.balance,
    },
  }) as unknown as PlannedRow;

const setup = (opening: unknown[] = [], rows: unknown[] = saved) => {
  const query = jest
    .fn()
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(opening);
  const svc = new CashflowStatementGapService({
    query,
  } as unknown as DataSource);
  return { svc, query };
};

describe('CashflowStatementGapService', () => {
  it('đọc theo đúng cột tài khoản, chỉ dòng chưa xóa', async () => {
    const { svc, query } = setup();
    const out = await svc.find({ sourceType: 'CASH', id: 'cb' });
    expect(out.gaps).toEqual([
      {
        kind: 'BETWEEN',
        fromDate: '2026-10-01',
        toDate: '2026-10-20',
        amount: 30,
      },
    ]);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('v.cash_book_id = $1 AND v.is_deleted = false');
    expect(params).toEqual(['cb']);
  });

  it('dòng mới trong file lấp khoảng thiếu; dòng nghi trùng và trùng thì không tính', async () => {
    const fill = { credit: 30, balance: 40 };
    const account = { sourceType: 'BANK' as const, id: 'a' };
    await expect(
      setup().svc.find(account, [planned({ status: 'NEW', ...fill })]),
    ).resolves.toEqual({ status: 'COMPLETE', gaps: [] });
    for (const status of ['SUSPECT', 'DUPLICATE'] as const) {
      const out = await setup().svc.find(account, [
        planned({ status, ...fill }),
      ]);
      expect(out.status).toBe('GAPS');
    }
  });

  it('dòng cập nhật thay giá trị cũ, giữ số dư đang lưu khi file để trống', async () => {
    const out = await setup().svc.find({ sourceType: 'BANK', id: 'a' }, [
      planned({
        status: 'UPDATE',
        id: '2',
        credit: 35,
        balance: null,
        at: '2026-10-20T03:00:00Z',
      }),
    ]);
    expect(out.status).toBe('COMPLETE');
  });

  it('giao dịch ghi sổ khác ngày: số dư nối liền theo ngày ghi sổ thì không báo thiếu', async () => {
    const account = { sourceType: 'BANK' as const, id: 'a' };
    const rows = [
      { id: '1', date: '2026-11-30', net: 5, balance: 100, postedDate: null },
      // Khách thực hiện 30/11, ngân hàng ghi sổ 01/12 sau dòng dưới.
      {
        id: '2',
        date: '2026-11-30',
        net: 5,
        balance: 115,
        postedDate: '2026-12-01',
      },
      {
        id: '3',
        date: '2026-12-01',
        net: 10,
        balance: 110,
        postedDate: '2026-12-01',
      },
    ];
    await expect(setup([], rows).svc.find(account)).resolves.toEqual({
      status: 'COMPLETE',
      gaps: [],
    });
    const missing = rows.filter((r) => r.id !== '3');
    expect((await setup([], missing).svc.find(account)).status).toBe('GAPS');
  });

  it('so với số dư đầu kỳ đã nhập', async () => {
    const out = await setup([{ periodDate: '2026-09-01', amount: 3 }]).svc.find(
      { sourceType: 'BANK', id: 'a' },
    );
    expect(out.gaps[0]).toMatchObject({ kind: 'OPENING', amount: -3 });
  });
});
