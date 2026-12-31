import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  CASHFLOW_MANAGEMENT_COLUMNS,
  CASHFLOW_MANAGEMENT_SUMMARIES,
} from './cashflow-management-columns';
import { toCashflowManagementRow } from './cashflow-management.mapper';

const entity = (
  over: Partial<CashflowVoucherManagement> = {},
): CashflowVoucherManagement =>
  ({
    id: 'm-1',
    voucherCode: 'BNK-20261112-0001',
    voucherType: 'RECEIPT',
    status: 'PAID',
    sourceType: 'BANK',
    transDate: '2026-11-12',
    transactedAt: new Date('2026-11-11T22:31:00Z'),
    amount: '1500000.00',
    creditAmount: '1500000.0000',
    debitAmount: '0.0000',
    balance: null,
    branchId: 'B1',
    branchIds: ['B1'],
    source: 'IMPORT',
    createdAt: new Date('2026-11-12T01:00:00Z'),
    extraData: { secret: 1 },
    ...over,
  }) as unknown as CashflowVoucherManagement;

describe('toCashflowManagementRow', () => {
  it('đổi tiền sang number, thu dương, thời điểm ISO, không lộ extraData', () => {
    const row = toCashflowManagementRow(entity(), 'TCB 1903');
    expect(row).toMatchObject({
      amount: 1500000,
      creditAmount: 1500000,
      debitAmount: 0,
      signedAmount: 1500000,
      balance: null,
      transDate: '2026-11-12',
      transactedAt: '2026-11-11T22:31:00.000Z',
      accountName: 'TCB 1903',
      branchIds: ['B1'],
    });
    expect(row).not.toHaveProperty('extraData');
  });

  it('dòng chi có signedAmount âm và giá trị trống thành null', () => {
    const row = toCashflowManagementRow(
      entity({
        voucherType: 'PAYMENT',
        creditAmount: '0',
        debitAmount: '200000',
        balance: '10',
        branchIds: undefined as unknown as string[],
      }),
    );
    expect(row.signedAmount).toBe(-200000);
    expect(row.balance).toBe(10);
    expect(row.branchIds).toEqual([]);
    expect(row.description).toBeNull();
    expect(row.accountName).toBeNull();
  });
});

describe('CASHFLOW_MANAGEMENT_COLUMNS', () => {
  it('lọc transactedAt theo giờ VN và chỉ dùng SQL cố định của bí danh v', () => {
    expect(CASHFLOW_MANAGEMENT_COLUMNS.transactedAt.sql).toContain(
      "AT TIME ZONE 'Asia/Ho_Chi_Minh'",
    );
    for (const def of Object.values(CASHFLOW_MANAGEMENT_COLUMNS)) {
      expect(def.sql).toMatch(/\bv\./);
    }
  });

  it('summaries bỏ dòng đã hủy', () => {
    for (const s of CASHFLOW_MANAGEMENT_SUMMARIES) {
      expect(s.sql).toContain("v.status <> 'CANCELLED'");
    }
  });
});

describe('CASHFLOW_MANAGEMENT_COLUMNS', () => {
  it('Kỳ lọc và sắp xếp trên đúng cột ngày giao dịch', () => {
    expect(CASHFLOW_MANAGEMENT_COLUMNS.periodDate).toEqual(
      CASHFLOW_MANAGEMENT_COLUMNS.transDate,
    );
  });
});
