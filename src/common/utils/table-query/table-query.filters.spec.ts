import { Brackets } from 'typeorm';
import { normalizeSqlTextExpr } from '../query-builder.util';
import {
  applyNumberSearchFilter,
  applyTableFilters,
  buildNumberSearchCondition,
  parseFiniteNumber,
  TableColumnMap,
} from './index';

/** Fake query builder: ghi lại mọi điều kiện đã thêm để kiểm tra SQL. */
const createFakeQb = () => {
  const qb: any = {
    andWhere: jest.fn().mockReturnThis(),
    orWhere: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
  };
  return qb;
};

/** Chạy điều kiện Brackets bên trong để lấy SQL của nhóm OR. */
const expandBrackets = (condition: unknown) => {
  const nested: any = {
    clauses: [] as string[],
    where(sql: string) {
      this.clauses.push(sql);
      return this;
    },
    orWhere(sql: string) {
      this.clauses.push(`OR ${sql}`);
      return this;
    },
  };
  (condition as any).whereFactory(nested);
  return nested.clauses as string[];
};

const columns: TableColumnMap = {
  code: { sql: 'bp.code', type: 'text' },
  status: { sql: 'bp.status', type: 'status' },
  amount: { sql: 'bp.amount', type: 'number' },
  createdAt: { sql: 'bp.createdAt', type: 'date' },
};

const whereSqls = (qb: any): string[] =>
  qb.andWhere.mock.calls.map(([sql]: [unknown]) => sql);

describe('applyTableFilters', () => {
  it('ignores keys that are not whitelisted (no SQL injection surface)', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnOperators: {
          'bp.code; DROP TABLE x': { operator: 'contains', value: 'a' },
        },
      },
      columns,
      'p',
    );

    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('applies text operators with normalized Vietnamese/underscore comparisons', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnOperators: {
          code: { operator: 'starts_with', value: 'KH_Mới' },
          status: { operator: 'not_equals', value: 'ACTIVE' },
        },
      },
      columns,
      'p',
    );

    expect(qb.andWhere).toHaveBeenNthCalledWith(
      1,
      `${normalizeSqlTextExpr('bp.code')} LIKE :p_operator_0 ESCAPE '\\'`,
      { p_operator_0: 'kh moi%' },
    );
    expect(qb.andWhere).toHaveBeenNthCalledWith(
      2,
      `${normalizeSqlTextExpr('bp.status')} <> :p_operator_1`,
      { p_operator_1: 'active' },
    );
  });

  it('applies number operators as typed comparisons', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnOperators: {
          amount: { operator: 'between', value: '10', valueTo: '20' },
        },
      },
      columns,
      'p',
    );

    expect(qb.andWhere).toHaveBeenCalledWith(
      'bp.amount BETWEEN :p_operator_0_from AND :p_operator_0_to',
      { p_operator_0_from: 10, p_operator_0_to: 20 },
    );
  });

  it('rejects a text operator on a number column and a number operator on text', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnOperators: {
          amount: { operator: 'contains', value: '1' },
          code: { operator: 'gt', value: '1' },
        },
      },
      columns,
      'p',
    );

    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('drops a number operator whose value is not a finite number', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnOperators: { amount: { operator: 'gte', value: 'abc' } } },
      columns,
      'p',
    );

    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('applies date operators with whole-day Vietnam boundaries', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnOperators: {
          createdAt: { operator: 'eq', value: '2026-01-15' },
        },
      },
      columns,
      'p',
    );

    const [sql, params] = qb.andWhere.mock.calls[0];
    expect(sql).toBe(
      'bp.createdAt BETWEEN :p_operator_0_from AND :p_operator_0_to',
    );
    expect(params.p_operator_0_from.toISOString()).toBe(
      '2026-01-14T17:00:00.000Z',
    );
    expect(params.p_operator_0_to.toISOString()).toBe(
      '2026-01-15T16:59:59.999Z',
    );
  });

  it('applies date ranges to any date column, not only createdAt', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { dateRanges: { createdAt: { from: '2026-01-01', to: '2026-01-31' } } },
      columns,
      'p',
    );

    expect(whereSqls(qb)).toEqual([
      'bp.createdAt >= :p_range_0_from',
      'bp.createdAt <= :p_range_0_to',
    ]);
  });

  it('treats __BLANK__ as NULL or empty for text and NULL only for number', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnFilters: {
          code: ['__BLANK__'],
          amount: ['__BLANK__'],
        },
      },
      columns,
      'p',
    );

    expect(whereSqls(qb)).toEqual([
      "(bp.code IS NULL OR bp.code = '')",
      'bp.amount IS NULL',
    ]);
  });

  it('matches selected number values as numbers, skipping invalid ones', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnFilters: { amount: ['10', 'abc', '20'] } },
      columns,
      'p',
    );

    expect(qb.andWhere).toHaveBeenCalledWith('bp.amount IN (:...p_select_0)', {
      p_select_0: [10, 20],
    });
  });

  it('combines blank and selected values in one OR group', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnFilters: { status: ['ACTIVE', '__BLANK__'] } },
      columns,
      'p',
    );

    const [condition] = qb.andWhere.mock.calls[0];
    expect(condition).toBeInstanceOf(Brackets);
    expect(expandBrackets(condition)).toEqual([
      'bp.status IN (:...p_select_0)',
      "OR (bp.status IS NULL OR bp.status = '')",
    ]);
  });

  it('matches all rows with a keyword when __ALL_MATCHING__ carries a search term', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnFilters: { code: ['__ALL_MATCHING__', 'KH'] } },
      columns,
      'p',
    );

    const [condition] = qb.andWhere.mock.calls[0];
    expect(expandBrackets(condition)).toEqual([
      `${normalizeSqlTextExpr('bp.code')} LIKE :p_select_0_0 ESCAPE '\\'`,
    ]);
  });

  it('skips the column named in exceptColumn (cascading options)', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnFilters: { code: ['KH-001'], status: ['ACTIVE'] } },
      columns,
      'p',
      'code',
    );

    expect(whereSqls(qb)).toEqual(['bp.status IN (:...p_select_1)']);
  });

  it('casts number and date columns to text for column search', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnSearch: { amount: '12', code: 'KH' } },
      columns,
      'p',
    );

    const [amountCond] = qb.andWhere.mock.calls[0];
    const [codeCond] = qb.andWhere.mock.calls[1];
    expect(expandBrackets(amountCond)).toEqual([
      `(bp.amount = :p_search_0_num_0 OR CAST(bp.amount AS TEXT) LIKE :p_search_0_like_0 ESCAPE '\\')`,
    ]);
    expect(expandBrackets(codeCond)).toEqual([
      `${normalizeSqlTextExpr('bp.code')} LIKE :p_search_1_0 ESCAPE '\\'`,
    ]);
  });

  it('supports formatted thousand and decimal numbers in columnSearch on number columns', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      { columnSearch: { amount: '1.250.000,5; "500.000"' } },
      columns,
      'p',
    );

    const [amountCond] = qb.andWhere.mock.calls[0];
    expect(expandBrackets(amountCond)).toEqual([
      `(bp.amount = :p_search_0_num_0 OR CAST(bp.amount AS TEXT) LIKE :p_search_0_like_0 ESCAPE '\\')`,
      'OR bp.amount = :p_search_0_num_1',
    ]);
  });

  it('parses flexible number formats (plain, dot/comma thousands, dot/comma decimals)', () => {
    expect(parseFiniteNumber('1000000')).toBe(1000000);
    expect(parseFiniteNumber('1.000.000')).toBe(1000000);
    expect(parseFiniteNumber('1,000,000')).toBe(1000000);
    expect(parseFiniteNumber('500.000')).toBe(500000);
    expect(parseFiniteNumber('500,000')).toBe(500000);
    expect(parseFiniteNumber('1.250.000,5')).toBe(1250000.5);
    expect(parseFiniteNumber('1,250,000.5')).toBe(1250000.5);
    expect(parseFiniteNumber('10,5')).toBe(10.5);
    expect(parseFiniteNumber('10.5')).toBe(10.5);
    expect(parseFiniteNumber('0.500')).toBe(0.5);
    expect(parseFiniteNumber('0,500')).toBe(0.5);
    expect(parseFiniteNumber('-1.250.000,75')).toBe(-1250000.75);
    expect(parseFiniteNumber('1.2.3')).toBeNull();
    expect(parseFiniteNumber('abc')).toBeNull();
  });

  it('applies number operators with formatted thousand and decimal inputs', () => {
    const qb = createFakeQb();

    applyTableFilters(
      qb,
      {
        columnOperators: {
          amount: {
            operator: 'between',
            value: '1.000.000,5',
            valueTo: '2,500,000.75',
          },
        },
      },
      columns,
      'p',
    );

    expect(qb.andWhere).toHaveBeenCalledWith(
      'bp.amount BETWEEN :p_operator_0_from AND :p_operator_0_to',
      { p_operator_0_from: 1000000.5, p_operator_0_to: 2500000.75 },
    );
  });

  it('applyNumberSearchFilter strips currency symbols, handles partial grouped input, and unsignedAmount', () => {
    const qb = createFakeQb();
    applyNumberSearchFilter(
      qb,
      'voucher.amount',
      '1.500.000 đ; 1.500.00; -250.000',
      's',
      {
        unsignedAmount: true,
      },
    );

    const nested: any = {
      calls: [] as Array<[string, Record<string, unknown>]>,
      where(sql: string, params: Record<string, unknown>) {
        this.calls.push([sql, params]);
        return this;
      },
      orWhere(sql: string, params: Record<string, unknown>) {
        this.calls.push([sql, params]);
        return this;
      },
    };
    qb.andWhere.mock.calls[0][0].whereFactory(nested);

    expect(nested.calls).toEqual([
      [
        `(voucher.amount = :s_num_0 OR CAST(voucher.amount AS TEXT) LIKE :s_like_0 ESCAPE '\\')`,
        { s_num_0: 1500000, s_like_0: '%1500000%' },
      ],
      [
        `CAST(voucher.amount AS TEXT) LIKE :s_like_1 ESCAPE '\\'`,
        { s_like_1: '%150000%' },
      ],
      [
        `(voucher.amount = :s_num_2 OR CAST(voucher.amount AS TEXT) LIKE :s_like_2 ESCAPE '\\')`,
        { s_num_2: 250000, s_like_2: '%250000%' },
      ],
    ]);

    const built = buildNumberSearchCondition(
      'ROUND(SUM(line.amount), 0)',
      '1,250,000',
      'hav',
    );
    expect(built).toEqual({
      clause: `((ROUND(SUM(line.amount), 0) = :hav_num_0 OR CAST(ROUND(SUM(line.amount), 0) AS TEXT) LIKE :hav_like_0 ESCAPE '\\'))`,
      params: { hav_num_0: 1250000, hav_like_0: '%1250000%' },
    });
  });
});
