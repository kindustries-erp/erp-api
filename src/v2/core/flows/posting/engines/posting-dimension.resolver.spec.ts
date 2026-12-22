import type { PostingLine } from '../contracts/posting-flow-core.contract';
import {
  EMPTY_DIMENSION_LOOKUP,
  postingDimensionKey,
  resolveDimensionAccounts,
  toBaseAccounts,
  type PostingDimensionLookup,
} from './posting-dimension.resolver';

const lookup: PostingDimensionLookup = {
  splitBaseIds: new Set(['1561', '331']),
  childIdByKey: new Map([
    [postingDimensionKey('1561', 'pq', 1), '1561011'],
    [postingDimensionKey('1561', 'pq', 0), '1561010'],
    [postingDimensionKey('331', 'pq', 1), '331011'],
    [postingDimensionKey('1561', 'dt', 1), '1561021'],
  ]),
  baseIdByChild: new Map([
    ['1561011', '1561'],
    ['1561010', '1561'],
    ['1561021', '1561'],
    ['331011', '331'],
    ['511011', '511'],
  ]),
};

const line = (
  accountId: string,
  branchId: string | null,
  invoiceFlag: number | null,
  debit = 100,
): PostingLine => ({
  accountId,
  debit,
  credit: debit ? 0 : 100,
  description: 'HD1',
  branchId,
  invoiceFlag,
});

const ids = (lines: PostingLine[]) => lines.map((l) => l.accountId);

describe('resolveDimensionAccounts', () => {
  it('hóa đơn chi nhánh PQ vào tài khoản con …011', () => {
    const result = resolveDimensionAccounts(
      [line('1561', 'pq', 1), line('1331', 'pq', 1), line('331', 'pq', 1, 0)],
      lookup,
    );
    expect(ids(result.lines)).toEqual(['1561011', '1331', '331011']);
    expect(result.missing).toBe(false);
    expect(result.lines[0]).toMatchObject({
      debit: 100,
      branchId: 'pq',
      invoiceFlag: 1,
      description: 'HD1',
    });
  });

  it('chọn tài khoản con theo từng chi nhánh và cờ hóa đơn của dòng', () => {
    const result = resolveDimensionAccounts(
      [line('1561', 'pq', 0), line('1561', 'dt', 1)],
      lookup,
    );
    expect(ids(result.lines)).toEqual(['1561010', '1561021']);
  });

  it('tài khoản không tách giữ nguyên, kể cả khi thiếu chi nhánh', () => {
    const result = resolveDimensionAccounts(
      [line('6428', null, null), line('1121', 'pq', 0, 0)],
      lookup,
    );
    expect(ids(result.lines)).toEqual(['6428', '1121']);
    expect(result.missing).toBe(false);
  });

  it.each([
    ['thiếu chi nhánh', line('1561', null, 1)],
    ['thiếu cờ hóa đơn', line('1561', 'pq', null)],
    ['chưa sinh tài khoản con', line('1561', 'dt', 0)],
    ['chi nhánh chưa có tài khoản con', line('331', 'lvl', 1)],
  ])('%s: giữ tài khoản gốc và báo thiếu', (_, input) => {
    const result = resolveDimensionAccounts([input], lookup);
    expect(result.lines[0].accountId).toBe(input.accountId);
    expect(result.missing).toBe(true);
  });

  it('dòng đang ở tài khoản con được chọn lại theo chi nhánh mới', () => {
    const result = resolveDimensionAccounts([line('1561011', 'dt', 1)], lookup);
    expect(ids(result.lines)).toEqual(['1561021']);
  });

  it('tắt tách: dòng ở tài khoản con trở về tài khoản gốc', () => {
    const result = resolveDimensionAccounts([line('511011', 'pq', 1)], lookup);
    expect(ids(result.lines)).toEqual(['511']);
    expect(result.missing).toBe(false);
  });

  it('không có tài khoản nào tách thì trả nguyên dòng', () => {
    const input = [line('1561', 'pq', 1)];
    expect(resolveDimensionAccounts(input, EMPTY_DIMENSION_LOOKUP)).toEqual({
      lines: input,
      missing: false,
    });
  });

  it('toBaseAccounts đưa tài khoản con về gốc, không đổi số tiền', () => {
    expect(
      toBaseAccounts(
        [line('331011', 'pq', 1, 0), line('1331', 'pq', 1)],
        lookup,
      ),
    ).toEqual([line('331', 'pq', 1, 0), line('1331', 'pq', 1)]);
  });
});
