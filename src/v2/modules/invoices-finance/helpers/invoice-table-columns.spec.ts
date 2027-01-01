import { resolveTableColumn } from '@/common/utils/table-query';
import {
  INVOICE_SUMMARY_COLUMNS,
  INVOICE_TABLE_COLUMNS,
  takeInvoiceBranchFilter,
  INVOICE_SEARCH_COLUMNS,
} from './invoice-table-columns';
import { INVOICE_LINE_COLUMNS } from './invoice-line-columns';
import {
  INVOICE_LINE_ITEM_COLUMNS,
  takeInvoiceDateRange,
} from './invoice-line-items.sql';

describe('invoice-table-columns', () => {
  it('resolves partner and tax code by direction', () => {
    const partner = resolveTableColumn(INVOICE_TABLE_COLUMNS, 'partner');
    const taxCode = resolveTableColumn(INVOICE_TABLE_COLUMNS, 'taxCode');

    expect(partner?.sql).toContain(
      "e.direction = 'OUT' THEN COALESCE(NULLIF(TRIM(e.buyerName), ''), e.buyerPersonalName)",
    );
    expect(partner?.sql).toContain('ELSE e.sellerName END');
    expect(taxCode?.sql).toContain("e.direction = 'OUT' THEN e.buyerTaxCode");
  });

  it('exposes netoff and remaining as numeric columns for filter and sort', () => {
    expect(
      resolveTableColumn(INVOICE_TABLE_COLUMNS, 'netOffAmount')?.type,
    ).toBe('number');
    expect(
      resolveTableColumn(INVOICE_TABLE_COLUMNS, 'remainingAmount')?.type,
    ).toBe('number');
  });

  it.each(['adjustmentAmount', 'effectiveAmount', 'overpaidAmount'])(
    '%s lọc, sắp xếp và cộng tổng được',
    (key) => {
      expect(resolveTableColumn(INVOICE_TABLE_COLUMNS, key)?.type).toBe(
        'number',
      );
      expect(INVOICE_SUMMARY_COLUMNS.map((c) => c.key)).toContain(key);
    },
  );

  it('keeps tax invoice status numeric so blank selection uses IS NULL', () => {
    expect(
      resolveTableColumn(INVOICE_TABLE_COLUMNS, 'taxInvoiceStatus')?.type,
    ).toBe('number');
  });

  it('lọc và sắp xếp được theo nguồn PDF gốc (pdfSource và alias originalPdf)', () => {
    expect(resolveTableColumn(INVOICE_TABLE_COLUMNS, 'pdfSource')?.sql).toBe(
      'e.pdfSource',
    );
    expect(resolveTableColumn(INVOICE_TABLE_COLUMNS, 'originalPdf')?.sql).toBe(
      'e.pdfSource',
    );
  });

  it('pdfStatus xét file thật trước, nguồn PDF chỉ để biết tải lỗi', () => {
    const sql = resolveTableColumn(INVOICE_TABLE_COLUMNS, 'pdfStatus')?.sql;
    expect(sql).toContain('e.pdfFileKey IS NOT NULL OR EXISTS');
    expect(sql).toContain('fp.is_deleted = false');
    expect(sql?.indexOf("'AVAILABLE'")).toBeLessThan(
      sql?.indexOf("'FAILED'") ?? -1,
    );
  });

  it('số hóa đơn và ký hiệu là hai cột lọc riêng, không ghép giá trị', () => {
    const sqlOf = (key: string) =>
      resolveTableColumn(INVOICE_TABLE_COLUMNS, key)?.sql;
    expect(sqlOf('invoiceNo')).toBe('e.invoiceNo');
    expect(sqlOf('serialNo')).toBe('e.serialNo');
  });

  it('thuế suất lọc theo phần trăm dù lưu 0.08 hay 8', () => {
    expect(INVOICE_TABLE_COLUMNS.vatRate).toEqual({
      sql: '(CASE WHEN e.vatRate > 0 AND e.vatRate < 1 THEN e.vatRate * 100 ELSE e.vatRate END)',
      type: 'number',
    });
  });

  it('mọi cột tổng đều loại HĐ bị thay thế và bị hủy', () => {
    for (const { sql } of INVOICE_SUMMARY_COLUMNS)
      expect(sql).toContain('COALESCE(e.taxInvoiceStatus, 0) NOT IN (4, 6)');
  });

  it('sums netoff and remaining in the summary row', () => {
    const keys = INVOICE_SUMMARY_COLUMNS.map((column) => column.key);

    expect(keys).toEqual(
      expect.arrayContaining(['netOffAmount', 'remainingAmount']),
    );
  });

  it('extracts valid branch UUIDs and __BLANK__ from branchId/branchIds filters', () => {
    const validId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const { payload, branchValues } = takeInvoiceBranchFilter({
      columnFilters: {
        branchIds: [validId, 'hn'],
        branchId: ['__BLANK__', validId],
        status: ['ACTIVE'],
      },
    });

    expect(branchValues).toEqual([validId, '__BLANK__']);
    expect(payload.columnFilters).toEqual({ status: ['ACTIVE'] });
  });
});

describe('INVOICE_SEARCH_COLUMNS', () => {
  it('cột ngày được đổi ra chữ, tìm được tên khách cá nhân', () => {
    expect(INVOICE_SEARCH_COLUMNS).not.toContain('e.invoiceDate');
    expect(INVOICE_SEARCH_COLUMNS).toContain(
      "to_char(e.invoiceDate, 'DD/MM/YYYY')",
    );
    expect(INVOICE_SEARCH_COLUMNS).toContain('e.buyerPersonalName');
  });
});

describe('Kỳ của hóa đơn', () => {
  it.each([
    ['hóa đơn', INVOICE_TABLE_COLUMNS],
    ['dòng hàng', INVOICE_LINE_COLUMNS],
    ['mặt hàng', INVOICE_LINE_ITEM_COLUMNS],
  ])('bảng theo %s: cùng cột với ngày hóa đơn', (_, columns) => {
    expect(columns.periodDate).toEqual(columns.invoiceDate);
  });

  it('theo mặt hàng: lấy phần giao của Kỳ và ngày hóa đơn, bỏ khỏi bộ lọc sau gom', () => {
    const other = { from: '2026-01-01' };
    const december = { from: '2026-12-01', to: '2026-12-31' };
    const take = (dateRanges: Record<string, { from?: string; to?: string }>) =>
      takeInvoiceDateRange({ dateRanges });

    expect(take({ periodDate: december, other })).toEqual({
      payload: { dateRanges: { other } },
      range: december,
    });
    expect(
      take({
        periodDate: december,
        invoiceDate: { from: '2026-11-10', to: '2026-12-10' },
      }).range,
    ).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(
      take({
        periodDate: december,
        invoiceDate: { from: '2026-12-05', to: '' },
      }).range,
    ).toEqual({ from: '2026-12-05', to: '2026-12-31' });
    expect(take({}).range).toEqual({});
  });
});
