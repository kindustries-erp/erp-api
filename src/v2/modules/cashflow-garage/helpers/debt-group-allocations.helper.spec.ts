import { DataSource } from 'typeorm';
import {
  buildDebtGroupAllocationsQuery,
  GROUP_ALLOCATIONS_LIMIT,
  toDebtGroupAllocationRow,
} from './debt-group-allocations.helper';

const ds = new DataSource({ type: 'postgres' });

describe('debt-group-allocations.helper', () => {
  const qb = buildDebtGroupAllocationsQuery(
    ds,
    { from: '2026-08-01', branchId: undefined },
    {
      direction: 'RECEIVABLE',
      groupBy: 'vehicle',
      groupKey: '51H20869',
      party: 'customer',
    },
  );
  const sql = qb.getSql();

  it('chỉ phân bổ còn hiệu lực của khoản nợ đúng chiều, đúng nhóm và đúng bên', () => {
    expect(sql).toContain('a.reversal_of_id IS NULL AND a.reversed_at IS NULL');
    expect(sql).toContain(`d.party_type = 'CUSTOMER'`);
    expect(sql).toContain('d.direction = $1');
    expect(sql).toContain("d.status <> 'VOID'");
    expect(qb.getParameters()).toMatchObject({
      ledgerDir: 'RECEIVABLE',
      debtGroupKey: '51H20869',
    });
  });

  it('nối phiếu thu chi, mới nhất trước và có giới hạn số dòng', () => {
    expect(sql).toContain('LEFT JOIN "cashflow_vouchers_garage" "v"');
    expect(sql).toMatch(/ORDER BY .*trans_date.* DESC/);
    expect(sql).toContain(`LIMIT ${GROUP_ALLOCATIONS_LIMIT}`);
  });

  it('ánh xạ dòng: tiền về number, ngày cắt YYYY-MM-DD, thiếu phiếu thì null', () => {
    expect(
      toDebtGroupAllocationRow({
        allocation_id: 'a1',
        voucher_id: null,
        voucher_code: 'PT-1',
        source_type: 'VOUCHER',
        trans_date: '2026-12-15',
        amount: '2000000.00',
        payment_method: null,
        partner_name: 'Sáng',
        case_id: 'c1',
        case_code: 'VV-20261215-001',
        license_plate: '51H20869',
      }),
    ).toEqual({
      allocationId: 'a1',
      voucherId: null,
      voucherCode: 'PT-1',
      sourceType: 'VOUCHER',
      transDate: '2026-12-15',
      amount: 2000000,
      paymentMethod: null,
      partnerName: 'Sáng',
      caseId: 'c1',
      caseCode: 'VV-20261215-001',
      licensePlate: '51H20869',
    });
  });
});
