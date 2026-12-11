import {
  DebtSnapshotRow,
  diffDebtRows,
  liveBalance,
  liveSettled,
} from './payable-resync.diff';

const row = (over: Partial<DebtSnapshotRow> = {}): DebtSnapshotRow => ({
  direction: 'PAYABLE',
  party_type: 'SUPPLIER',
  party_key: '',
  party_code: 'NCC',
  original_amount: '500.00',
  settled_amount: '100.00',
  balance_amount: '400.00',
  status: 'OPEN',
  excluded: false,
  due_base_date: '2026-08-01',
  branch_id: null,
  ...over,
});

describe('diffDebtRows', () => {
  it('"500" và "500.00" không tính là đổi', () => {
    expect(diffDebtRows([row()], [row({ original_amount: 500 })])).toEqual([]);
  });

  it('nêu đúng cột đổi, gồm cả phải thu bị đổi ngoài dự kiến', () => {
    const receivable = row({ direction: 'RECEIVABLE', party_type: 'CUSTOMER' });
    const out = diffDebtRows(
      [row(), receivable],
      [
        row({ original_amount: '380.00', balance_amount: '280.00' }),
        { ...receivable, settled_amount: '0.00' },
      ],
    );
    expect(out.map((c) => [c.direction, c.fields])).toEqual([
      ['PAYABLE', ['original_amount', 'balance_amount']],
      ['RECEIVABLE', ['settled_amount']],
    ]);
  });

  it('dòng mới hoặc mất đều được báo', () => {
    expect(diffDebtRows([], [row()])[0]).toMatchObject({
      before: null,
      fields: ['row'],
    });
    expect(diffDebtRows([row()], [])[0].after).toBeNull();
  });
});

describe('diffDebtRows theo party_key', () => {
  it('dòng NCC gia công là dòng riêng, không lẫn dòng gốc', () => {
    const ncc = row({ party_key: 'NCC01', original_amount: '200.00' });
    const out = diffDebtRows(
      [row()],
      [row({ original_amount: '300.00' }), ncc],
    );
    expect(out.map((c) => [c.partyKey, c.fields])).toEqual([
      ['', ['original_amount']],
      ['NCC01', ['row']],
    ]);
  });
});

describe('liveSettled', () => {
  it('cộng đã trả của dòng chưa VOID theo chiều', () => {
    const rows = [
      row(),
      row({ party_key: 'NCC01', settled_amount: '50.00' }),
      row({ status: 'VOID', settled_amount: '999' }),
      row({ direction: 'RECEIVABLE' }),
    ];
    expect(liveSettled(rows, 'PAYABLE')).toBe(150);
  });
});

describe('liveBalance', () => {
  it('bỏ dòng VOID, bị loại, trước mốc và chiều khác', () => {
    const rows = [
      row(),
      row({ status: 'VOID' }),
      row({ excluded: true }),
      row({ due_base_date: '2026-06-30' }),
      row({ direction: 'RECEIVABLE' }),
    ];
    expect(liveBalance(rows, 'PAYABLE', '2026-07-01')).toBe(400);
  });
});
