import {
  COMMISSION_EXCEL_COLUMNS,
  splitCaseCost,
  sumCellsFormula,
} from './kgara-excel-commission.helper';

describe('cột hoa hồng của Excel vụ việc', () => {
  const commissions = { general: 100, assessor: 20, broker: 30 };

  it('nhân công/khác là phần còn lại sau phụ tùng và 3 loại hoa hồng', () => {
    expect(splitCaseCost(1000, 600, commissions)).toEqual({
      other: 250,
      reconciles: true,
    });
  });

  it('phụ tùng và hoa hồng vượt tổng chi phí thì không đặt công thức', () => {
    expect(splitCaseCost(700, 600, commissions)).toEqual({
      other: 0,
      reconciles: false,
    });
  });

  it('cột liền nhau dùng SUM, thiếu liền kề thì cộng từng ô', () => {
    const keys = COMMISSION_EXCEL_COLUMNS.map((c) => c.key);

    expect(
      sumCellsFormula(COMMISSION_EXCEL_COLUMNS, keys, ['A5', 'B5', 'C5']),
    ).toBe('SUM(A5:C5)');
    expect(
      sumCellsFormula([...COMMISSION_EXCEL_COLUMNS].reverse(), keys, [
        'C5',
        'B5',
        'A5',
      ]),
    ).toBe('C5+B5+A5');
  });
});
