import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import {
  formatOpexPeriod,
  toOperatingExpenseGarageResponse,
} from './operating-expense-garage.mapper';

const entity = (over: Partial<OperatingExpenseGarage> = {}) =>
  Object.assign(new OperatingExpenseGarage(), {
    id: 'o-1',
    extraData: {},
    periodYear: 2026,
    periodMonth: 3,
    periodStart: '2026-03-01',
    categoryKey: 'DIEN_NUOC',
    categoryName: 'Điện nước',
    costGroup: OpexCostGroup.OPEX,
    amount: '1500000.00',
    ojAmount: '0.00',
    note: null,
    recurrenceType: null,
    recurrenceUntilYear: null,
    recurrenceUntilMonth: null,
    recurrenceAnchorId: null,
    source: OpexSource.KGARA_V1,
    sourceCashflowVoucherId: null,
    branchIds: [],
    createdBy: null,
    updatedBy: null,
    createdAt: new Date('2026-03-02T00:00:00Z'),
    updatedAt: new Date('2026-03-02T00:00:00Z'),
    isDeleted: false,
    ...over,
  });

describe('operating-expense-garage.mapper', () => {
  it('định dạng kỳ MM/YYYY', () => {
    expect(formatOpexPeriod(2026, 3)).toBe('03/2026');
  });

  it('giữ tiền dạng chuỗi, null → undefined, dòng thường không chỉ đọc', () => {
    const r = toOperatingExpenseGarageResponse(entity());
    expect(r).toMatchObject({
      id: 'o-1',
      period: '03/2026',
      amount: '1500000.00',
      ojAmount: '0.00',
      source: OpexSource.KGARA_V1,
      isReadOnly: false,
      branchIds: [],
      branches: [],
    });
    expect(r.note).toBeUndefined();
    expect(r.sourceCashflowVoucherId).toBeUndefined();
  });

  it('dòng từ phiếu chi là chỉ đọc', () => {
    const r = toOperatingExpenseGarageResponse(
      entity({ sourceCashflowVoucherId: 'v-1' }),
    );
    expect(r.isReadOnly).toBe(true);
    expect(r.sourceCashflowVoucherId).toBe('v-1');
  });

  it('nạp chi nhánh theo map, bỏ id không còn tồn tại', () => {
    const r = toOperatingExpenseGarageResponse(
      entity({ branchIds: ['b-1', 'b-gone'] }),
      new Map([['b-1', { id: 'b-1', code: 'PQ', name: 'Phú Quốc' }]]),
    );
    expect(r.branchIds).toEqual(['b-1', 'b-gone']);
    expect(r.branches).toEqual([{ id: 'b-1', code: 'PQ', name: 'Phú Quốc' }]);
  });
});
