import {
  applyNetOffJoin,
  INVOICE_AMOUNT,
  INVOICE_AMOUNT_FIELDS,
  readInvoiceAmounts,
} from './invoice-netoff.helper';

describe('invoice-netoff.helper', () => {
  it('JOIN bảng gộp công nợ, một dòng mỗi hóa đơn', () => {
    const qb = { leftJoin: jest.fn().mockReturnThis() };
    applyNetOffJoin(qb as never);

    const [subquery, alias, condition] = qb.leftJoin.mock.calls[0];
    expect(subquery).toMatch(/^\(/);
    expect(subquery).toMatch(/GROUP BY invoice_id\)$/);
    expect(alias).toBe('netoff_agg');
    expect(condition).toBe('netoff_agg.invoice_id = e.id');
  });

  it('dùng thuộc tính entity để TypeORM đổi sang tên cột', () => {
    expect(INVOICE_AMOUNT.effective).toContain('e.totalAmount');
    expect(INVOICE_AMOUNT.effective).toContain('e.taxInvoiceStatus');
  });

  it('đổi chuỗi số từ DB, thiếu thì là 0', () => {
    expect(
      readInvoiceAmounts({ adjustmentAmount: '-30.50', effectiveAmount: '70' }),
    ).toEqual({
      adjustmentAmount: -30.5,
      adjustmentCount: 0,
      effectiveAmount: 70,
      netOffAmount: 0,
      remainingAmount: 0,
      overpaidAmount: 0,
    });
    expect(Object.keys(readInvoiceAmounts(undefined))).toHaveLength(
      INVOICE_AMOUNT_FIELDS.length,
    );
  });
});
