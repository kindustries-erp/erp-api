import {
  OpexCostGroup,
  OpexSource,
} from '../../operating-expenses-garage/entities/operating-expense-garage.enums';
import { toV2Opex, toV2Voucher, v1PayerType } from './v1-migration.mapper';
import type { V1OpexRow, V1VoucherRow } from './v1-migration.source';

const voucher = (over: Partial<V1VoucherRow> = {}): V1VoucherRow => ({
  id: 'v1',
  voucher_code: 'PT-GARA-261216-004',
  voucher_type: 'RECEIPT',
  amount: '1500000.00',
  trans_date: '2026-12-16',
  case_id: 'case-1',
  bank_transaction_id: null,
  note: null,
  created_by: 'tao',
  created_at: new Date('2026-12-16T03:00:00Z'),
  updated_at: new Date('2026-12-16T04:00:00Z'),
  license_plate: '51A12345',
  payment_method: 'Chuyển khoản',
  partner_name: 'Nguyễn Văn A',
  payment_content: '1. KH thanh toán',
  payment_status: 'PAID',
  is_auto_commission: null,
  is_auto_expected: null,
  pnl_period_year: null,
  pnl_period_month: null,
  pnl_commission_type: null,
  pnl_commission_anchor_id: null,
  qr_company_account_id: null,
  qr_bank_bin: null,
  qr_bank_code: null,
  qr_account_number: null,
  qr_account_name: null,
  qr_transfer_content: null,
  settlement_payer_type: 'KH',
  case_branch_external_id: 'KG-PQ',
  case_branch_id: 'branch-case',
  ...over,
});

const defaults = { branchId: 'branch-pq', branchExternalId: 'KG-DEFAULT' };

describe('v1PayerType', () => {
  it('theo settlement V1 khi có', () => {
    expect(
      v1PayerType(
        voucher({
          settlement_payer_type: 'BH',
          payment_content: '1. KH thanh toán',
        }),
      ),
    ).toBe('BH');
    expect(
      v1PayerType(
        voucher({
          settlement_payer_type: 'KH',
          payment_content: '3. BH thanh toán',
        }),
      ),
    ).toBe('KH');
  });

  it('chưa có settlement thì theo nội dung BH thanh toán', () => {
    const base = { settlement_payer_type: null, payment_status: 'EXPECTED' };
    expect(
      v1PayerType(voucher({ ...base, payment_content: '3. BH thanh toán' })),
    ).toBe('BH');
    expect(
      v1PayerType(
        voucher({
          ...base,
          payment_content: 'Dự thu hoàn tất phiếu dịch vụ',
        }),
      ),
    ).toBe('KH');
  });

  it('phiếu chi luôn KH', () => {
    expect(
      v1PayerType(
        voucher({ voucher_type: 'PAYMENT', settlement_payer_type: 'BH' }),
      ),
    ).toBe('KH');
  });
});

describe('toV2Voucher', () => {
  it('giữ id, mã, ngày, tiền; nguồn LEGACY; chi nhánh của vụ việc', () => {
    const v = toV2Voucher(voucher(), defaults);
    expect(v).toMatchObject({
      id: 'v1',
      voucherCode: 'PT-GARA-261216-004',
      voucherType: 'RECEIPT',
      status: 'PAID',
      transDate: '2026-12-16',
      amount: '1500000.00',
      caseId: 'case-1',
      source: 'LEGACY',
      payerType: 'KH',
      branchId: 'branch-case',
      branchIds: ['branch-case'],
      branchExternalId: 'KG-PQ',
      isAutoExpected: false,
      isAutoCommission: false,
      isDeleted: false,
    });
    expect(v.createdAt).toEqual(new Date('2026-12-16T03:00:00Z'));
  });

  it('trạng thái trống của V1 là PAID', () => {
    expect(
      toV2Voucher(voucher({ payment_status: null }), defaults).status,
    ).toBe('PAID');
    expect(
      toV2Voucher(voucher({ payment_status: 'EXPECTED' }), defaults).status,
    ).toBe('EXPECTED');
  });

  it('gắn sao kê bằng id giao dịch ngân hàng V1', () => {
    expect(
      toV2Voucher(voucher({ bank_transaction_id: 'mgmt-1' }), defaults)
        .cashflowManagementId,
    ).toBe('mgmt-1');
  });

  it('không có vụ việc thì dùng chi nhánh mặc định', () => {
    const v = toV2Voucher(
      voucher({
        case_id: null,
        case_branch_id: null,
        case_branch_external_id: null,
      }),
      defaults,
    );
    expect(v).toMatchObject({
      branchId: 'branch-pq',
      branchIds: ['branch-pq'],
      branchExternalId: 'KG-DEFAULT',
    });
    expect(
      toV2Voucher(voucher({ case_branch_id: null }), {
        branchId: null,
        branchExternalId: null,
      }).branchIds,
    ).toEqual([]);
  });

  it('giữ cờ dự thu, hoa hồng và kỳ P&L', () => {
    const v = toV2Voucher(
      voucher({
        voucher_type: 'PAYMENT',
        payment_status: 'PENDING',
        is_auto_commission: true,
        pnl_period_year: 2026,
        pnl_period_month: 11,
        pnl_commission_type: 'SALES',
        pnl_commission_anchor_id: 'anchor',
      }),
      defaults,
    );
    expect(v).toMatchObject({
      isAutoCommission: true,
      pnlPeriodYear: 2026,
      pnlPeriodMonth: 11,
      pnlCommissionType: 'SALES',
      pnlCommissionAnchorId: 'anchor',
    });
  });
});

describe('toV2Opex', () => {
  const opex = (over: Partial<V1OpexRow> = {}): V1OpexRow => ({
    id: 'o1',
    period_year: 2026,
    period_month: 3,
    category_key: 'rent',
    category_name: 'Thuê mặt bằng',
    amount: '20000000',
    oj_amount: null,
    note: 'tháng 3',
    created_by: null,
    created_at: new Date('2026-03-01T00:00:00Z'),
    updated_at: new Date('2026-03-02T00:00:00Z'),
    recurrence_type: 'monthly',
    recurrence_until_year: 2026,
    recurrence_until_month: 12,
    recurrence_anchor_id: 'o0',
    source_cashflow_voucher_id: null,
    ...over,
  });

  it('giữ id, kỳ, lặp; nguồn KGARA_V1; chi nhánh mặc định', () => {
    const row = toV2Opex(opex(), ['branch-pq']);
    expect(row).toMatchObject({
      id: 'o1',
      periodYear: 2026,
      periodMonth: 3,
      periodStart: '2026-03-01',
      amount: '20000000.00',
      ojAmount: '0.00',
      recurrenceType: 'monthly',
      recurrenceAnchorId: 'o0',
      source: OpexSource.KGARA_V1,
      sourceCashflowVoucherId: null,
      branchIds: ['branch-pq'],
    });
    expect(Object.values(OpexCostGroup)).toContain(row.costGroup);
  });
});
