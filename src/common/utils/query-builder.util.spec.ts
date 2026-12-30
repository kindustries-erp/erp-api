import { Brackets } from 'typeorm';
import {
  applyMultiKeywordFilter,
  applyMultiKeywordMultiFieldFilter,
  escapeSqlLike,
  normalizeSearchKeyword,
  normalizeSqlTextExpr,
} from './query-builder.util';

const createFakeQb = () => ({
  andWhere: jest.fn().mockReturnThis(),
});

const expandBrackets = (condition: unknown) => {
  const calls: Array<{ sql: string; params: Record<string, unknown> }> = [];
  const sqb: any = {
    where(sql: string, params: Record<string, unknown>) {
      calls.push({ sql, params });
      return this;
    },
    orWhere(sql: string, params: Record<string, unknown>) {
      calls.push({ sql, params });
      return this;
    },
  };
  (condition as any).whereFactory(sqb);
  return calls;
};

describe('query-builder.util', () => {
  it('normalizeSearchKeyword bỏ dấu tiếng Việt, chuyển thường và đổi _ thành khoảng trắng', () => {
    expect(normalizeSearchKeyword('  Hóa_Đơn__Bán_Hàng  ')).toBe(
      'hoa don ban hang',
    );
    expect(normalizeSearchKeyword('112026QĐNV-GANSG-04_-_Mai_Bui_H')).toBe(
      '112026qdnv-gansg-04 - mai bui h',
    );
  });

  it('escapeSqlLike escape ký tự wildcard SQL LIKE', () => {
    expect(escapeSqlLike('100%_test\\a')).toBe('100\\%\\_test\\\\a');
  });

  it('applyMultiKeywordFilter dùng biểu thức chuẩn hóa cho từ khóa thường và ILIKE cho từ khóa trích dẫn', () => {
    const qb = createFakeQb();
    applyMultiKeywordFilter(
      qb as any,
      'f.fileName',
      'Mai_Bui; "Exact-Code"',
      'q',
    );

    expect(qb.andWhere).toHaveBeenCalledTimes(1);
    const bracket = qb.andWhere.mock.calls[0][0];
    expect(bracket).toBeInstanceOf(Brackets);
    const clauses = expandBrackets(bracket);

    expect(clauses).toEqual([
      {
        sql: `${normalizeSqlTextExpr('f.fileName')} LIKE :q_0 ESCAPE '\\'`,
        params: { q_0: '%mai bui%' },
      },
      {
        sql: 'f.fileName ILIKE :q_1',
        params: { q_1: 'Exact-Code' },
      },
    ]);
  });

  it('applyMultiKeywordMultiFieldFilter áp dụng chuẩn hóa trên mọi cột cho từng từ khóa', () => {
    const qb = createFakeQb();
    applyMultiKeywordMultiFieldFilter(
      qb as any,
      ['f.fileName', 'f.ownerLabel'],
      'Hóa_đơn 100%',
      'gs',
    );

    const bracket = qb.andWhere.mock.calls[0][0];
    const clauses = expandBrackets(bracket);
    expect(clauses).toEqual([
      {
        sql: `(${normalizeSqlTextExpr('f.fileName')} LIKE :gs_0 ESCAPE '\\' OR ${normalizeSqlTextExpr('f.ownerLabel')} LIKE :gs_0 ESCAPE '\\')`,
        params: { gs_0: '%hoa don 100\\%%' },
      },
    ]);
  });

  it('applyMultiKeywordMultiFieldFilter nối điều kiện bổ sung bằng OR cho riêng từ khóa áp dụng', () => {
    const qb = createFakeQb();
    const extra = jest.fn((kw: { raw: string }, prefix: string) =>
      kw.raw === '1500'
        ? { sql: `t.amount = :${prefix}`, params: { [prefix]: 1500 } }
        : null,
    );
    applyMultiKeywordMultiFieldFilter(
      qb as any,
      ['t.code'],
      'abc; "1500"',
      'gs',
      extra,
    );
    expect(expandBrackets(qb.andWhere.mock.calls[0][0])).toEqual([
      {
        sql: `(${normalizeSqlTextExpr('t.code')} LIKE :gs_0 ESCAPE '\\')`,
        params: { gs_0: '%abc%' },
      },
      {
        sql: '(t.code ILIKE :gs_1 OR t.amount = :gs_1_x)',
        params: { gs_1: '1500', gs_1_x: 1500 },
      },
    ]);
    expect(extra.mock.calls.map(([kw]) => kw)).toEqual([
      expect.objectContaining({ raw: 'abc', isExact: false }),
      expect.objectContaining({ raw: '1500', isExact: true }),
    ]);
  });

  it('bỏ qua khi chuỗi tìm kiếm chỉ gồm dấu phân cách hoặc khoảng trắng', () => {
    const qb = createFakeQb();
    applyMultiKeywordFilter(qb as any, 'f.fileName', ' ; ___ ; ', 'q');
    expect(qb.andWhere).not.toHaveBeenCalled();
  });
});
