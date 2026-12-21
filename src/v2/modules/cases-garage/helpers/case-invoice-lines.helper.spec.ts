import {
  assertInvoiceLinesMatched,
  computeInvoiceLineAmounts,
  draftInvoiceLinesFromActual,
  summarizeInvoiceLines,
  type ActualLineForDraft,
} from './case-invoice-lines.helper';

const actual = (
  id: string,
  amountWithTax: number,
  extra: Partial<ActualLineForDraft> = {},
): ActualLineForDraft => ({
  id,
  lineNumber: Number(id.replace(/\D/g, '')) || 1,
  description: null,
  productCode: `SP-${id}`,
  productName: `Hạng mục ${id}`,
  productTypeCode: 'DV',
  unitName: 'Lần',
  quantity: 1,
  unitPrice: amountWithTax,
  taxRate: 0,
  amountWithTax,
  ...extra,
});

describe('computeInvoiceLineAmounts', () => {
  it('trước thuế = SL × đơn giá − chiết khấu, có thuế theo VAT', () => {
    expect(
      computeInvoiceLineAmounts({
        quantity: 2,
        unitPrice: 150_000,
        lineDiscountAmount: 50_000,
        taxRate: 8,
      }),
    ).toEqual({ amountBeforeTax: 250_000, amountWithTax: 270_000 });
  });

  it('thiếu số lượng coi là 1, thiếu VAT là 0', () => {
    expect(computeInvoiceLineAmounts({ unitPrice: 99_999.5 })).toEqual({
      amountBeforeTax: 99_999.5,
      amountWithTax: 99_999.5,
    });
  });
});

describe('summarizeInvoiceLines', () => {
  it('chế độ tắt luôn khớp', () => {
    expect(summarizeInvoiceLines(false, [], 1_000_000).matched).toBe(true);
  });

  it('bật mà chưa có dòng thì không khớp', () => {
    const s = summarizeInvoiceLines(true, [], 1_000_000);
    expect(s.matched).toBe(false);
    expect(() => assertInvoiceLinesMatched(s)).toThrow('chưa có dòng');
  });

  it('lệch dưới 1 đồng coi là khớp, từ 1 đồng là lệch', () => {
    const ok = summarizeInvoiceLines(
      true,
      [{ amountWithTax: '999999.60' }],
      '1000000.00',
    );
    expect(ok).toMatchObject({ matched: true, difference: -0.4 });
    const bad = summarizeInvoiceLines(true, [{ amountWithTax: 999_999 }], 1e6);
    expect(bad).toMatchObject({ matched: false, difference: -1 });
    expect(() => assertInvoiceLinesMatched(bad, 'X: ')).toThrow(/^X: .*chênh/);
  });
});

describe('draftInvoiceLinesFromActual', () => {
  it('không có dòng thì rỗng', () => {
    expect(draftInvoiceLinesFromActual([], 0)).toEqual([]);
  });

  it('dòng thực làm đều 0 đồng vẫn sao chép nguyên dòng', () => {
    const drafts = draftInvoiceLinesFromActual(
      [actual('l1', 0, { unitPrice: 0 }), actual('l2', 0, { unitPrice: 0 })],
      0,
    );
    expect(drafts.map((d) => d.sourceLineId)).toEqual(['l1', 'l2']);
    expect(drafts[0]).toMatchObject({
      lineNumber: 1,
      unitPrice: 0,
      lineDiscountAmount: null,
      amountWithTax: 0,
    });
    expect(summarizeInvoiceLines(true, drafts, 0)).toMatchObject({
      matched: true,
    });
  });

  it('chia chiết khấu cả phiếu theo tỷ lệ, tổng khớp tổng phiếu', () => {
    // Hai dòng 1.080.000 và 540.000 (VAT 8%), chiết khấu cả phiếu 10% → tổng 1.458.000.
    const drafts = draftInvoiceLinesFromActual(
      [
        actual('l1', 1_080_000, { unitPrice: 1_000_000, taxRate: 8 }),
        actual('l2', 540_000, { unitPrice: 500_000, taxRate: 8 }),
      ],
      1_458_000,
    );
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({
      sourceLineId: 'l1',
      unitPrice: 1_000_000,
      lineDiscountAmount: 100_000,
      amountWithTax: 972_000,
    });
    const total = drafts.reduce((s, d) => s + d.amountWithTax, 0);
    expect(summarizeInvoiceLines(true, drafts, 1_458_000).matched).toBe(true);
    expect(Math.abs(total - 1_458_000)).toBeLessThan(1);
  });

  it('tổng phiếu lớn hơn dòng (thuế chia BH) thì nâng đơn giá, không chiết khấu âm', () => {
    const drafts = draftInvoiceLinesFromActual(
      [actual('l1', 1_000_000, { quantity: 3, unitPrice: 333_333.33 })],
      1_080_000,
    );
    expect(drafts[0].lineDiscountAmount ?? 0).toBeGreaterThanOrEqual(0);
    expect(drafts[0].unitPrice).toBeGreaterThan(333_333.33);
    expect(summarizeInvoiceLines(true, drafts, 1_080_000).matched).toBe(true);
  });

  it('số lẻ: phần làm tròn dồn vào dòng lớn nhất, vẫn khớp', () => {
    const drafts = draftInvoiceLinesFromActual(
      [
        actual('l1', 333_333, { taxRate: 10, unitPrice: 303_030 }),
        actual('l2', 333_333, { taxRate: 8, unitPrice: 308_641.67 }),
        actual('l3', 333_334, { taxRate: 0 }),
      ],
      987_654,
    );
    expect(summarizeInvoiceLines(true, drafts, 987_654).matched).toBe(true);
    for (const d of drafts)
      expect(d.lineDiscountAmount ?? 0).toBeGreaterThanOrEqual(0);
  });
});
