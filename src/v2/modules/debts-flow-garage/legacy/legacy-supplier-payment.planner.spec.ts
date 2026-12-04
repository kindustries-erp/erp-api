import {
  planSupplierPayments,
  primarySupplierLine,
  supplierLinesInOrder,
} from './legacy-supplier-payment.planner';

const line = (id: string, partyKey = '', partyType = 'SUPPLIER') => ({
  id,
  direction: 'PAYABLE',
  partyType,
  partyKey,
});

describe('legacy supplier payment planner', () => {
  it('dòng gốc là dòng party_key rỗng, các dòng NCC gia công xếp theo khóa', () => {
    const debts = [
      line('b', 'NCC02'),
      line('c', 'NCC01'),
      line('a'),
      line('x', '', 'COMMISSION_BROKER'),
    ];
    expect(primarySupplierLine(debts)?.id).toBe('a');
    expect(supplierLinesInOrder(debts).map((d) => d.id)).toEqual([
      'a',
      'c',
      'b',
    ]);
  });

  it('không có dòng gốc thì lấy dòng NCC đầu tiên; không có NCC thì rỗng', () => {
    expect(primarySupplierLine([line('b', 'NCC02')])?.id).toBe('b');
    expect(supplierLinesInOrder([line('x', '', 'COMMISSION_BROKER')])).toEqual(
      [],
    );
  });

  it('lấp vật tư kho trước, phần dư sang NCC gia công theo thứ tự chi', () => {
    const parts = planSupplierPayments({
      lines: [
        { debt: 'stock', capacity: 300 },
        { debt: 'ncc1', capacity: 200 },
      ],
      payments: [
        { payment: 'p1', amount: 250 },
        { payment: 'p2', amount: 150 },
      ],
    });
    expect(parts).toEqual([
      { payment: 'p1', debt: 'stock', amount: 250 },
      { payment: 'p2', debt: 'stock', amount: 50 },
      { payment: 'p2', debt: 'ncc1', amount: 100 },
    ]);
  });

  it('hết chỗ thì phần còn lại vào dòng đầu (thu dư), tổng không đổi', () => {
    const parts = planSupplierPayments({
      lines: [
        { debt: 'stock', capacity: 100 },
        { debt: 'ncc1', capacity: 50 },
      ],
      payments: [{ payment: 'p1', amount: 400 }],
    });
    expect(parts).toEqual([
      { payment: 'p1', debt: 'stock', amount: 350 },
      { payment: 'p1', debt: 'ncc1', amount: 50 },
    ]);
  });

  it('sức chứa âm (đã có phân bổ native vượt) coi như 0; không có dòng thì rỗng', () => {
    expect(
      planSupplierPayments({
        lines: [
          { debt: 'stock', capacity: -20 },
          { debt: 'ncc1', capacity: 80 },
        ],
        payments: [{ payment: 'p1', amount: 50 }],
      }),
    ).toEqual([{ payment: 'p1', debt: 'ncc1', amount: 50 }]);
    expect(
      planSupplierPayments({
        lines: [],
        payments: [{ payment: 'p', amount: 1 }],
      }),
    ).toEqual([]);
  });
});
