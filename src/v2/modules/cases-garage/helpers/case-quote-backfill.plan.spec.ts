import { CaseStatus } from '../entities/case-garage.enums';
import {
  buildQuoteBackfillUpdate,
  changedProps,
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
  planCaseQuoteBackfill,
  planLineQuoteBackfill,
} from './case-quote-backfill.plan';
import { indexKgaraRawLines } from './kgara-case-line-quote.mapper';

const rawData = {
  TongTienThanhToan: 1080,
  TienCoThue: 1080,
  TongTienHang: 1000,
  TienThue: 80,
  ListPhieuDichVuChiTiet: [{ HdPhieuDichVuChiTietID: 'L1', TongVon: 10 }],
};

const plan1 = (
  overrides: Record<string, true> = {},
  raw: Record<string, unknown> | null = rawData,
  storedTotal: unknown = null,
) =>
  planCaseQuoteBackfill(
    {
      status: CaseStatus.COMPLETED,
      raw,
      grossProfit: null,
      lines: [],
      receipts: 100,
    },
    storedTotal,
    overrides,
  );

describe('case quote backfill plan', () => {
  it('chỉ ghi đúng cột mới, gộp snapshot, không đụng updated_at', () => {
    const plan = plan1();
    const { sql, params } = buildQuoteBackfillUpdate(
      'cases_garage',
      CASE_QUOTE_COLUMNS,
      'c1',
      plan,
    );
    expect(sql).toBe(
      'UPDATE cases_garage SET vat_amount = $3, customer_receivable_amount = $4, ' +
        'insurer_receivable_amount = $5, quote_detail = $6, total_amount_with_tax = $7, ' +
        'paid_amount = $8, outstanding_amount = $9, revenue = $10, cost = $11, ' +
        'profit = $12, kgara_commission_amount = $13, data_warnings = $14, ' +
        'source_snapshot = source_snapshot || $2::jsonb WHERE id = $1',
    );
    expect(params[2]).toBe('80.00');
    expect(typeof params[5]).toBe('string');
    expect(params[12]).toBe('0.00');
    expect(params[13]).toBe('[]');
    // Cảnh báo không vào snapshot.
    expect(Object.keys(JSON.parse(params[1] as string)).sort()).toEqual(
      Object.keys(CASE_QUOTE_COLUMNS)
        .filter((k) => k !== 'dataWarnings')
        .sort(),
    );
  });

  it('không có raw_data: số nguồn là NULL SQL, kèm cảnh báo', () => {
    const { params } = buildQuoteBackfillUpdate(
      'cases_garage',
      CASE_QUOTE_COLUMNS,
      'c1',
      plan1({}, null),
    );
    expect(params.slice(2, 7)).toEqual([null, null, null, null, null]);
    expect(params[13]).toBe('["NO_DETAIL"]');
  });

  it('tổng đã sửa đè: không ghi cột tổng, còn thu theo số sửa', () => {
    const plan = plan1({ totalAmountWithTax: true }, rawData, '500.00');
    expect(plan.patch).not.toHaveProperty('totalAmountWithTax');
    expect(plan.patch).toHaveProperty('outstandingAmount', '400.00');
  });

  it('changedProps: so số theo giá trị, jsonb không phụ thuộc thứ tự khóa', () => {
    const plan = {
      snapshot: {},
      patch: {
        paidAmount: '100.00',
        revenue: null,
        quoteDetail: { a: 1, b: 2 },
        dataWarnings: ['NO_DETAIL'],
      },
    };
    expect(
      changedProps(
        CASE_QUOTE_COLUMNS,
        {
          paid_amount: 100,
          revenue: '0.00',
          quote_detail: { b: 2, a: 1 },
          data_warnings: [],
        },
        plan,
      ),
    ).toEqual(['revenue', 'dataWarnings']);
  });

  it('field đã override thì không ghi cột, snapshot vẫn cập nhật', () => {
    const plan = plan1({ vatAmount: true });
    expect(plan.patch).not.toHaveProperty('vatAmount');
    expect(plan.snapshot).toHaveProperty('vatAmount', '80.00');
  });

  it('dòng đã xóa ở v2: chỉ cập nhật snapshot', () => {
    const plan = planLineQuoteBackfill(indexKgaraRawLines(rawData), 'L1', {
      _deleted: true,
    });
    const { sql } = buildQuoteBackfillUpdate(
      'case_lines_garage',
      LINE_QUOTE_COLUMNS,
      's1',
      plan,
    );
    expect(sql).toBe(
      'UPDATE case_lines_garage SET source_snapshot = source_snapshot || $2::jsonb WHERE id = $1',
    );
    expect(plan.snapshot).toHaveProperty('totalCost', '10.00');
  });
});
