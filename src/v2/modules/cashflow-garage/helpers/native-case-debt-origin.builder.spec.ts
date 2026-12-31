import {
  CaseOrigin,
  CaseStatus,
} from '@/v2/modules/cases-garage/entities/case-garage.enums';

import {
  buildNativeCaseDebtOrigins,
  vnDateOnly,
  type NativeCaseDebtSource,
} from './native-case-debt-origin.builder';

const nativeCase = (
  patch: Partial<NativeCaseDebtSource> = {},
): NativeCaseDebtSource => ({
  id: 'case-1',
  origin: CaseOrigin.NATIVE,
  status: CaseStatus.COMPLETED,
  completedAt: new Date('2026-12-15T03:00:00Z'),
  isDeleted: false,
  externalDeletedAt: null,
  excludeFromDebt: false,
  excludeFromReports: false,
  branchId: 'branch-1',
  licensePlate: ' 71A29087 ',
  customerCode: 'KH01',
  customerName: 'Nguyễn Văn A',
  customerReceivableAmount: '4000000.00',
  insurerReceivableAmount: '6000000.00',
  kgaraCommissionAmount: '0.00',
  ...patch,
});

const byParty = (rows: ReturnType<typeof buildNativeCaseDebtOrigins>) =>
  Object.fromEntries(rows.map((r) => [r.partyType, r]));

describe('buildNativeCaseDebtOrigins', () => {
  it('phiếu V2 Hoàn thành có BH: tách INSURER và CUSTOMER', () => {
    const rows = byParty(buildNativeCaseDebtOrigins(nativeCase()));
    expect(rows.INSURER).toMatchObject({
      direction: 'RECEIVABLE',
      partyCode: 'BH_CHUA_XAC_DINH',
      originalAmount: 6000000,
    });
    expect(rows.CUSTOMER).toMatchObject({
      direction: 'RECEIVABLE',
      partyCode: 'KH01',
      partyName: 'Nguyễn Văn A',
      originalAmount: 4000000,
      sourceType: 'CASE',
      sourceId: 'case-1',
      caseId: 'case-1',
      branchExternalId: null,
      branchId: 'branch-1',
      licensePlate: '71A29087',
      dueBaseDate: '2026-12-15',
      origin: 'SYNC',
    });
  });

  it('nội bộ thanh toán: phiếu cũ trừ ở đây, phiếu đã lưu lại thì không trừ lần hai', () => {
    const customerDebt = (internalPaymentApplied?: boolean) =>
      byParty(
        buildNativeCaseDebtOrigins(
          nativeCase({
            kgaraCommissionAmount: '1000000.00',
            quoteDetail: { internalPaymentApplied } as never,
          }),
        ),
      ).CUSTOMER.originalAmount;
    expect(customerDebt()).toBe(3000000);
    expect(customerDebt(true)).toBe(4000000);
  });

  it('không có BH: chỉ một dòng CUSTOMER', () => {
    const rows = buildNativeCaseDebtOrigins(
      nativeCase({ insurerReceivableAmount: '0.00' }),
    );
    expect(rows.map((r) => r.partyType)).toEqual(['CUSTOMER']);
  });

  it('dòng KH trừ HH chung, không âm', () => {
    expect(
      byParty(
        buildNativeCaseDebtOrigins(
          nativeCase({ kgaraCommissionAmount: '500000.00' }),
        ),
      ).CUSTOMER.originalAmount,
    ).toBe(3500000);
    expect(
      byParty(
        buildNativeCaseDebtOrigins(
          nativeCase({ kgaraCommissionAmount: '9000000.00' }),
        ),
      ).CUSTOMER.originalAmount,
    ).toBe(0);
  });

  it('BH trả hết: dòng KH bằng 0 vẫn tạo để trừ phiếu thu', () => {
    const rows = byParty(
      buildNativeCaseDebtOrigins(
        nativeCase({
          customerReceivableAmount: '0.00',
          insurerReceivableAmount: '10000000.00',
        }),
      ),
    );
    expect(rows.INSURER.originalAmount).toBe(10000000);
    expect(rows.CUSTOMER.originalAmount).toBe(0);
  });

  it('không có báo giá thì không phát sinh nợ', () => {
    expect(
      buildNativeCaseDebtOrigins(
        nativeCase({
          customerReceivableAmount: null,
          insurerReceivableAmount: null,
        }),
      ),
    ).toEqual([]);
  });

  it.each([
    ['chưa Hoàn thành', { status: CaseStatus.IN_PROGRESS }],
    ['đã hủy', { status: CaseStatus.CANCELLED }],
    ['thiếu ngày hoàn thành', { completedAt: null }],
    ['trước mốc 01/07/2026', { completedAt: new Date('2026-06-30T03:00:00Z') }],
    ['đã xóa', { isDeleted: true }],
    ['đã xóa ở nguồn', { externalDeletedAt: new Date() }],
    ['loại khỏi công nợ', { excludeFromDebt: true }],
    ['loại khỏi báo cáo', { excludeFromReports: true }],
    ['phiếu KGara', { origin: CaseOrigin.KGARA_SYNC }],
  ])('%s: không phát sinh nợ', (_label, patch) => {
    expect(buildNativeCaseDebtOrigins(nativeCase(patch))).toEqual([]);
  });

  it('ngày tính nợ theo giờ Việt Nam', () => {
    // 30/06 17:30 UTC = 01/07 00:30 giờ VN: đã qua mốc.
    expect(vnDateOnly(new Date('2026-06-30T17:30:00Z'))).toBe('2026-07-01');
    expect(
      buildNativeCaseDebtOrigins(
        nativeCase({ completedAt: new Date('2026-06-30T17:30:00Z') }),
      ),
    ).toHaveLength(2);
  });
});
