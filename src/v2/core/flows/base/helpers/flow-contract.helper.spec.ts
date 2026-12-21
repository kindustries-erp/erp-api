import type { DocumentRef } from '../contracts/flow.contract';
import { issue, QUANTITY_DIGITS, toBalance } from './flow-contract.helper';

const ref: DocumentRef = { type: 'INVOICE', id: 'i1', code: 'HD-1' };

describe('toBalance', () => {
  it('nhận chuỗi numeric từ DB và tính phần còn lại', () => {
    expect(
      toBalance(ref, { total: '1000.50', used: '200.25', adding: 300 }),
    ).toEqual({
      ref,
      total: 1000.5,
      used: 200.25,
      adding: 300,
      remaining: 500.25,
    });
  });

  it('coi rỗng là 0', () => {
    expect(toBalance(ref, { total: 100, used: null })).toEqual({
      ref,
      total: 100,
      used: 0,
      adding: 0,
      remaining: 100,
    });
  });

  it('không lệch dấu phẩy động', () => {
    expect(
      toBalance(ref, { total: 0.3, used: 0.1, adding: 0.2 }).remaining,
    ).toBe(0);
  });

  it('giữ số âm khi vượt và nhận phần trả lại âm', () => {
    expect(toBalance(ref, { total: 100, used: 80, adding: 50 }).remaining).toBe(
      -30,
    );
    expect(
      toBalance(ref, { total: 100, used: 80, adding: -50 }).remaining,
    ).toBe(70);
  });

  it('giữ 3 số lẻ cho số lượng', () => {
    expect(
      toBalance(ref, { total: '2.125', adding: '1.001' }, QUANTITY_DIGITS)
        .remaining,
    ).toBe(1.124);
  });

  it.each(['abc', NaN, Infinity])('báo lỗi khi số không hợp lệ: %s', (bad) => {
    expect(() => toBalance(ref, { total: bad })).toThrow('INVOICE i1');
  });
});

describe('issue', () => {
  it('mặc định là lỗi, không gắn chứng từ hay dòng', () => {
    expect(issue('OVER_TARGET', 'Vượt số còn lại')).toEqual({
      code: 'OVER_TARGET',
      severity: 'error',
      message: 'Vượt số còn lại',
      ref: null,
      rowNumber: null,
    });
  });

  it('nhận cảnh báo kèm chứng từ và số dòng', () => {
    expect(
      issue('NO_RULE', 'Chưa có quy tắc', {
        severity: 'warning',
        ref,
        rowNumber: 3,
      }),
    ).toEqual({
      code: 'NO_RULE',
      severity: 'warning',
      message: 'Chưa có quy tắc',
      ref,
      rowNumber: 3,
    });
  });
});
