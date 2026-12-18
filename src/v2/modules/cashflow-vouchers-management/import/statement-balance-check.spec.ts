import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import type { ParsedStatementRow } from './statement.types';
import { checkFileBalances, projectBalance } from './statement-balance-check';
import type { PlannedRow } from './statement-import.planner';

const row = (
  rowNumber: number,
  time: string,
  change: number,
  balance: number | null,
): ParsedStatementRow => ({
  rowNumber,
  transactedAt: new Date(`2026-12-${time}Z`),
  efdDate: null,
  referenceNumber: null,
  debitAmount: change < 0 ? -change : 0,
  creditAmount: change > 0 ? change : 0,
  balance,
  seqNo: null,
  stt: null,
  description: null,
  correspondentName: null,
  correspondentAccount: null,
  correspondentBank: null,
});

const asc = [
  row(2, '01T01:00:00', 100, 1100),
  row(3, '01T02:00:00', -30, 1070),
  row(4, '02T01:00:00', 5, 1075),
];

describe('checkFileBalances', () => {
  it('file tăng dần và giảm dần đều nối tiếp, lấy đúng số dư cuối', () => {
    for (const rows of [asc, [...asc].reverse()]) {
      expect(checkFileBalances([rows])).toEqual({
        breaks: [],
        fileClosing: 1075,
        closingAt: new Date('2026-12-02T01:00:00Z'),
      });
    }
  });

  it('các giao dịch trùng giây: theo thứ tự dòng, không báo đứt quãng sai', () => {
    const t = '01T01:00:00';
    const rows = [
      row(2, t, 100, 1100),
      row(3, t, -30, 1070),
      row(4, t, 7, 1077),
    ];
    expect(checkFileBalances([rows])).toMatchObject({
      breaks: [],
      fileClosing: 1077,
    });
    expect(checkFileBalances([[...rows].reverse()])).toMatchObject({
      breaks: [],
      fileClosing: 1077,
    });
  });

  it('thiếu một dòng thì chỉ ra dòng bị đứt', () => {
    expect(checkFileBalances([[asc[0], asc[2]]]).breaks).toEqual([
      { fileIndex: 0, row: 4, expected: 1105, actual: 1075 },
    ]);
  });

  it('dòng thiếu số dư được cộng dồn; không có số dư nào thì bỏ qua', () => {
    const gap = [asc[0], { ...asc[1], balance: null }, asc[2]];
    expect(checkFileBalances([gap]).breaks).toEqual([]);
    const none = asc.map((r) => ({ ...r, balance: null }));
    expect(checkFileBalances([none])).toEqual({
      breaks: [],
      fileClosing: null,
      closingAt: null,
    });
  });

  it('số thập phân không tạo chênh lệch giả; nhiều file lấy file mới nhất', () => {
    const a = [
      row(2, '01T01:00:00', 0.1, 0.1),
      row(3, '01T02:00:00', 0.2, 0.3),
    ];
    expect(checkFileBalances([asc, a])).toMatchObject({
      breaks: [],
      fileClosing: 1075,
    });
  });
});

describe('projectBalance', () => {
  const closingAt = new Date('2026-12-02T01:00:00Z');
  const plan = (
    status: PlannedRow['status'],
    r: ParsedStatementRow,
    existing?: Partial<CashflowVoucherManagement>,
  ): PlannedRow => ({
    key: 'k',
    fileIndex: 0,
    row: r,
    status,
    existing: existing as CashflowVoucherManagement,
  });

  it('cộng dòng mới và chênh lệch dòng cập nhật; bỏ qua trùng, nghi trùng, dòng ngoài khoảng', () => {
    const total = projectBalance(
      { periodDate: '2026-12-01', amount: 1000 },
      [
        plan('NEW', asc[0]),
        plan('UPDATE', asc[1], {
          transactedAt: asc[1].transactedAt,
          creditAmount: '0',
          debitAmount: '20',
        }),
        plan('DUPLICATE', asc[2]),
        plan('SUSPECT', asc[2]),
        plan('NEW', row(9, '03T01:00:00', 999, null)),
        plan('NEW', {
          ...asc[0],
          transactedAt: new Date('2026-11-20T01:00:00Z'),
        }),
      ],
      closingAt,
    );
    expect(total).toBe(1090);
  });

  it('chưa có số dư đầu kỳ hoặc file không có số dư thì không so', () => {
    expect(projectBalance(null, [], closingAt)).toBeNull();
    expect(
      projectBalance({ periodDate: '2026-12-01', amount: 1 }, [], null),
    ).toBeNull();
  });
});
