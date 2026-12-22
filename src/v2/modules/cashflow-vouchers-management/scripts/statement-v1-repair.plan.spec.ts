import {
  clockOf,
  correctTimes,
  migratedTimes,
  planRepair,
  type V1StatementRow,
  type V2StatementRow,
} from './statement-v1-repair.plan';

const v1 = (over: Partial<V1StatementRow> = {}): V1StatementRow => ({
  id: 'a',
  sourceType: 'BANK',
  transDate: '2026-01-06 17:12:04.000',
  efdDate: '2026-01-06 17:12:04.000',
  createdAt: '2026-07-07 08:28:43.040',
  referenceNumber: 'FT26006410000000',
  ...over,
});

const v2 = (
  origin: V1StatementRow,
  over: Partial<V2StatementRow> = {},
): V2StatementRow => {
  const times = migratedTimes(origin);
  return {
    id: origin.id,
    sourceType: origin.sourceType,
    referenceNumber: origin.referenceNumber,
    debitAmount: '0.0000',
    creditAmount: '1000.0000',
    description: 'noi dung',
    voucherCode: `${origin.sourceType === 'CASH' ? 'CSH' : 'BNK'}-${times.transDate.replace(/-/g, '')}-0001`,
    dedupeKey: `REF_${origin.referenceNumber}`,
    ...times,
    ...over,
  };
};

describe('kiểu giờ của dòng V1', () => {
  it.each([
    ['nhập trước bản sửa', {}, 'VN'],
    ['không có ngày ghi sổ', { efdDate: null }, 'VN'],
    ['ngày ghi sổ 07:00', { efdDate: '2026-01-06 07:00:00.000' }, 'VN'],
    [
      'dòng cũ bị import đè sau bản sửa',
      {
        transDate: '2026-07-25 16:41:35.000',
        efdDate: '2026-07-24 17:00:00.000',
      },
      'UTC',
    ],
    [
      'giao dịch đúng 17 giờ, hai cột bằng nhau',
      {
        transDate: '2026-01-06 17:00:00.000',
        efdDate: '2026-01-06 17:00:00.000',
      },
      'VN',
    ],
    ['nhập sau bản sửa', { createdAt: '2026-08-14 06:57:39.421' }, 'UTC'],
    ['sổ quỹ', { sourceType: 'CASH' as const }, 'DATE_ONLY'],
  ])('%s', (_name, over, expected) => {
    expect(clockOf(v1(over))).toBe(expected);
  });
});

describe('thời điểm đúng', () => {
  it('giờ VN sau 17h: lùi 7 giờ và về đúng ngày, ngày ghi sổ là 0 giờ VN', () => {
    expect(migratedTimes(v1()).transDate).toBe('2026-01-07');
    expect(correctTimes(v1())).toEqual({
      transactedAt: '2026-01-06T10:12:04.000Z',
      transDate: '2026-01-06',
      efdDate: '2026-01-05T17:00:00.000Z',
    });
  });

  it('giao dịch cuối năm không sang năm sau', () => {
    const row = v1({ transDate: '2025-12-31 17:11:56.000' });
    expect(migratedTimes(row).transDate).toBe('2026-01-01');
    expect(correctTimes(row).transDate).toBe('2025-12-31');
  });

  it('dòng UTC giữ nguyên, kể cả khi sang ngày VN hôm sau', () => {
    const row = v1({
      createdAt: '2026-10-08 01:00:00.000',
      transDate: '2026-09-30 19:22:14.000',
      efdDate: '2026-09-30 17:00:00.000',
    });
    expect(correctTimes(row)).toEqual(migratedTimes(row));
    expect(correctTimes(row).transDate).toBe('2026-10-01');
  });

  it('sổ quỹ về 0 giờ VN, ngày không đổi', () => {
    const row = v1({
      sourceType: 'CASH',
      transDate: '2026-10-23 00:00:00.000',
      efdDate: null,
    });
    expect(correctTimes(row)).toEqual({
      transactedAt: '2026-10-22T17:00:00.000Z',
      transDate: '2026-10-23',
      efdDate: null,
    });
  });

  it('sổ quỹ có giờ thì dừng', () => {
    expect(() => correctTimes(v1({ sourceType: 'CASH' }))).toThrow('có giờ');
  });

  it.each(['FT26124723706097', 'FT26124787701620'])(
    '%s giao dịch 29/04, ghi sổ 30/04',
    (referenceNumber) => {
      const times = correctTimes(
        v1({
          referenceNumber,
          transDate: '2026-04-29 23:58:48.000',
          efdDate: '2026-04-29 23:58:48.000',
        }),
      );
      expect(times.transDate).toBe('2026-04-29');
      expect(times.efdDate).toBe('2026-04-29T17:00:00.000Z');
    },
  );
});

describe('planRepair', () => {
  it('đổi ngày thì cấp mã tiếp theo trong ngày mới, bỏ qua mã đã có', () => {
    const a = v1({ id: 'a', transDate: '2026-01-06 18:00:00.000' });
    const b = v1({ id: 'b', transDate: '2026-01-06 17:30:00.000' });
    const other = v2(v1({ id: 'x', referenceNumber: 'X' }), {
      voucherCode: 'BNK-20260106-0002',
    });
    const changes = planRepair(
      [a, b],
      [
        v2(a, { voucherCode: 'BNK-20260107-0001' }),
        v2(b, { voucherCode: 'BNK-20260107-0002' }),
        other,
      ],
    );
    expect(changes.map((c) => [c.id, c.after.voucherCode])).toEqual([
      ['b', 'BNK-20260106-0003'],
      ['a', 'BNK-20260106-0004'],
    ]);
  });

  it('chỉ lệch giờ thì giữ mã và khóa chống trùng', () => {
    const row = v1({ transDate: '2026-01-06 09:00:00.000' });
    const [change] = planRepair([row], [v2(row)]);
    expect(change.after.voucherCode).toBe(change.before.voucherCode);
    expect(change.after.dedupeKey).toBe(change.before.dedupeKey);
    expect(change.after.transactedAt).toBe('2026-01-06T02:00:00.000Z');
  });

  it('khóa theo thời điểm được tính lại, giữ hậu tố lần lặp', () => {
    const row = v1({
      referenceNumber: null,
      transDate: '2026-01-06 09:00:00.000',
    });
    const [change] = planRepair(
      [row],
      [v2(row, { dedupeKey: '2026-01-06T09:00:00.000Z_0_1000_noi dung#1' })],
    );
    expect(change.after.dedupeKey).toBe(
      '2026-01-06T02:00:00.000Z_0_1000_noi dung#1',
    );
  });

  it('số tham chiếu kết thúc bằng #số không bị hiểu là lần lặp', () => {
    const row = v1({
      referenceNumber: 'ABC#2',
      transDate: '2026-01-06 09:00:00.000',
    });
    const [change] = planRepair([row], [v2(row)]);
    expect(change.after.dedupeKey).toBe('REF_ABC#2');
  });

  it('chạy lại không đổi gì; dòng chỉ có ở V2 không bị đụng', () => {
    const row = v1();
    const current = v2(row);
    const only = v2(v1({ id: 'v2-only' }), {
      voucherCode: 'BNK-20260107-0009',
    });
    const [change] = planRepair([row], [current, only]);
    expect(planRepair([row], [{ ...current, ...change.after }, only])).toEqual(
      [],
    );
  });

  it('dừng khi dòng V2 đã bị sửa khác V1', () => {
    const row = v1();
    const edited = v2(row, { transactedAt: '2026-01-06T03:00:00.000Z' });
    expect(() => planRepair([row], [edited])).toThrow('đã bị sửa khác V1');
  });
});
