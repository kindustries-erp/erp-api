import type {
  NetoffLine,
  NetoffSource,
  NetoffTarget,
} from '../contracts/netoff-flow-core.contract';
import {
  evaluateNetoff,
  type NetoffValidationInput,
} from './netoff-validation.engine';

const source = (patch: Partial<NetoffSource> = {}): NetoffSource => ({
  id: 's1',
  code: 'SK1',
  direction: 'IN',
  amount: 100,
  ...patch,
});
const target = (
  id: string,
  patch: Partial<NetoffTarget> = {},
): NetoffTarget => ({
  id,
  code: id.toUpperCase(),
  direction: 'IN',
  payable: 80,
  ...patch,
});
const line = (
  targetId: string,
  amount: number,
  targetType = 'INVOICE',
): NetoffLine => ({ sourceId: 's1', targetType, targetId, amount });

function input(
  lines: NetoffLine[],
  patch: Partial<NetoffValidationInput> = {},
): NetoffValidationInput {
  return {
    sourceType: 'CASHFLOW',
    lines,
    sources: new Map([['s1', source()]]),
    targets: new Map([
      [
        'INVOICE',
        new Map([
          ['a', target('a')],
          ['b', target('b')],
        ]),
      ],
      ['GARAGE', new Map([['g', target('g', { payable: 100 })]])],
    ]),
    rules: new Map([
      ['INVOICE', { pool: 'INVOICE', allOrNothing: false }],
      ['GARAGE', { pool: 'GARAGE', allOrNothing: true }],
    ]),
    usedBySource: new Map(),
    usedByTarget: new Map(),
    ...patch,
  };
}

const codes = (value: NetoffValidationInput) =>
  evaluateNetoff(value).issues.map((e) => e.code);

describe('evaluateNetoff', () => {
  it('cấn một phần nhiều đích trong hạn mức của nguồn', () => {
    const out = evaluateNetoff(input([line('a', 60), line('b', 40)]));
    expect(out.issues).toEqual([]);
    expect(out.balances[0]).toEqual({
      ref: { type: 'CASHFLOW', id: 's1', code: 'SK1' },
      total: 100,
      used: 0,
      adding: 100,
      remaining: 0,
    });
    expect(out.balances.slice(1).map((b) => [b.ref.id, b.remaining])).toEqual([
      ['a', 20],
      ['b', 40],
    ]);
  });

  it('chặn vượt số còn lại của nguồn, có tính phần đã cấn', () => {
    expect(
      codes(
        input([line('a', 60)], {
          usedBySource: new Map([['s1|INVOICE', 50]]),
        }),
      ),
    ).toEqual(['OVER_SOURCE']);
  });

  it('chặn vượt số còn phải thanh toán của đích', () => {
    expect(
      codes(
        input([line('a', 31)], {
          usedByTarget: new Map([['INVOICE|a', 50]]),
        }),
      ),
    ).toEqual(['OVER_TARGET']);
  });

  it('hạn mức tách theo pool: cấn đủ hóa đơn vẫn gắn được phiếu garage', () => {
    expect(
      codes(
        input([line('g', 100, 'GARAGE')], {
          usedBySource: new Map([['s1|INVOICE', 100]]),
        }),
      ),
    ).toEqual([]);
  });

  it('đích allOrNothing phải đúng cả khoản', () => {
    expect(codes(input([line('g', 99, 'GARAGE')]))).toEqual([
      'PARTIAL_NOT_ALLOWED',
    ]);
  });

  it('chặn sai chiều, đích bị khóa, trùng dòng và số tiền sai', () => {
    const targets = new Map([
      [
        'INVOICE',
        new Map([
          ['a', target('a', { direction: 'OUT' })],
          ['b', target('b', { blockedReason: 'đã thay thế' })],
        ]),
      ],
    ]);
    expect(codes(input([line('a', 10), line('b', 10)], { targets }))).toEqual([
      'DIRECTION_MISMATCH',
      'BLOCKED_TARGET',
    ]);
    expect(codes(input([line('a', 10), line('a', 10)]))).toEqual([
      'DUPLICATE_LINE',
    ]);
    expect(codes(input([line('a', 0)]))).toEqual(['INVALID_AMOUNT']);
    expect(codes(input([line('a', 1.005)]))).toEqual(['INVALID_AMOUNT']);
  });

  it('không lệch do số thực (0.1 + 0.2)', () => {
    const sources = new Map([['s1', source({ amount: 0.3 })]]);
    expect(codes(input([line('a', 0.1), line('b', 0.2)], { sources }))).toEqual(
      [],
    );
  });

  it('lỗi trỏ đúng chứng từ và số dòng trong lệnh', () => {
    const { issues } = evaluateNetoff(input([line('a', 60), line('b', 81)]));
    expect(issues).toMatchObject([
      {
        code: 'OVER_SOURCE',
        ref: { type: 'CASHFLOW', id: 's1' },
        rowNumber: 1,
      },
      { code: 'OVER_TARGET', ref: { type: 'INVOICE', id: 'b' }, rowNumber: 2 },
    ]);
    expect(issues.every((i) => i.severity === 'error')).toBe(true);
  });

  it('chỉ đảo thì trả số dư, không báo lỗi dù chứng từ đã cấn vượt từ trước', () => {
    const out = evaluateNetoff(
      input([], {
        reversed: [{ sourceId: 's1', targetType: 'INVOICE', targetId: 'a' }],
        usedByTarget: new Map([['INVOICE|a', 90]]),
      }),
    );
    expect(out.issues).toEqual([]);
    expect(out.balances.map((b) => [b.ref.id, b.adding, b.remaining])).toEqual([
      ['s1', 0, 100],
      ['a', 0, -10],
    ]);
  });
});
