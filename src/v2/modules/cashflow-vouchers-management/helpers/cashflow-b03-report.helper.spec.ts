import { buildB03Rows } from './cashflow-b03-report.helper';

const rowOf = (rows: ReturnType<typeof buildB03Rows>, code: string) =>
  rows.find((r) => r.code === code)!;

describe('buildB03Rows', () => {
  const rows = buildB03Rows(
    [
      { month: 1, purpose: 'CUSTOMER_PAYMENT', cashIn: 1000, cashOut: 0 },
      { month: 1, purpose: 'SUPPLIER_PAYMENT', cashIn: 0, cashOut: 300 },
      { month: 1, purpose: 'INTEREST_EXPENSE', cashIn: 0, cashOut: 20 },
      { month: 2, purpose: 'ASSET_PURCHASE', cashIn: 0, cashOut: 500 },
      { month: 2, purpose: 'LOAN', cashIn: 400, cashOut: 100 },
      { month: 2, purpose: null, cashIn: 50, cashOut: 10 },
      { month: 3, purpose: 'INTERNAL_TRANSFER', cashIn: 70, cashOut: 90 },
      // Mục đích chỉ có chiều chi nhưng phát sinh thu: vào chưa phân loại.
      { month: 3, purpose: 'SALARY', cashIn: 5, cashOut: 0 },
    ],
    200,
  );

  it('chỉ tiêu theo mục đích và chiều: thu dương, chi âm', () => {
    expect(rowOf(rows, '01').months[0]).toBe(1000);
    expect(rowOf(rows, '02').months[0]).toBe(-300);
    expect(rowOf(rows, '04').months[0]).toBe(-20);
    expect(rowOf(rows, '21').months[1]).toBe(-500);
    expect(rowOf(rows, '33').months[1]).toBe(400);
    expect(rowOf(rows, '34').months[1]).toBe(-100);
  });

  it('dòng tổng 20 / 30 / 40 / 50', () => {
    expect(rowOf(rows, '20').months[0]).toBe(680);
    expect(rowOf(rows, '30').months[1]).toBe(-500);
    expect(rowOf(rows, '40').months[1]).toBe(300);
    expect(rowOf(rows, '50').months[1]).toBe(-200);
    expect(rowOf(rows, '50').total).toBe(480);
  });

  it('chưa phân loại và chuyển nội bộ tách riêng, không vào 50', () => {
    expect(rowOf(rows, 'UNCLASSIFIED').months).toEqual(
      expect.arrayContaining([40]),
    );
    expect(rowOf(rows, 'UNCLASSIFIED').months[2]).toBe(5);
    expect(rowOf(rows, 'INTERNAL').months[2]).toBe(-20);
  });

  it('60 nối tiếp 70 của tháng trước; 70 = 60 + 50 + dòng ngoài B03', () => {
    const r60 = rowOf(rows, '60');
    const r70 = rowOf(rows, '70');
    expect(r60.months[0]).toBe(200);
    expect(r70.months[0]).toBe(880);
    expect(r60.months[1]).toBe(880);
    expect(r70.months[1]).toBe(880 - 200 + 40);
    expect(r70.months[2]).toBe(720 - 20 + 5);
    expect(r60.total).toBe(200);
    expect(r70.total).toBe(r70.months[11]);
    expect(r70.total).toBe(
      200 +
        rowOf(rows, '50').total +
        rowOf(rows, 'UNCLASSIFIED').total +
        rowOf(rows, 'INTERNAL').total,
    );
  });

  it('không có dòng tiền: mọi tháng giữ số dư đầu kỳ', () => {
    const empty = buildB03Rows([], 10);
    expect(rowOf(empty, '70').months.every((v) => v === 10)).toBe(true);
    expect(rowOf(empty, '01').total).toBe(0);
  });
});
