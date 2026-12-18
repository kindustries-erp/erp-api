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
  evaluateNetoff(value).errors.map((e) => e.code);

describe('evaluateNetoff', () => {
  it('cấn một phần nhiều đích trong hạn mức của nguồn', () => {
    const out = evaluateNetoff(input([line('a', 60), line('b', 40)]));
    expect(out.errors).toEqual([]);
    expect(out.sources[0]).toMatchObject({ adding: 100, remaining: 0 });
    expect(out.targets.map((t) => t.remaining)).toEqual([20, 40]);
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
});
