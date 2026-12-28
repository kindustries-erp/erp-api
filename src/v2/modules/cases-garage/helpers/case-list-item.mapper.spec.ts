import type { CaseGarage } from '../entities/case-garage.entity';
import { toCaseListItem } from './case-list-item.mapper';

const header = (over: Record<string, unknown> = {}) =>
  ({
    id: 'c1',
    origin: 'KGARA_SYNC',
    caseCode: 'PS1',
    branchExternalId: 'b1',
    accountKey: 'MAIN',
    licensePlate: '51A',
    chassisNumber: 'VIN1',
    vehicleBrandCode: 'VF',
    payerCode: 'BH1',
    status: 'COMPLETED',
    totalAmountWithTax: '1000.00',
    paidAmount: '200.00',
    classificationManuallyCleared: false,
    excludeFromReports: false,
    excludeFromDebt: false,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
    extraData: {},
    ...over,
  }) as unknown as CaseGarage;

describe('toCaseListItem', () => {
  it('bộ cột tiền kiểu KGara: phụ tùng/dịch vụ từ dòng, chiết khấu từ báo giá, chưa thuế = tổng − thuế', () => {
    const item = toCaseListItem(
      header({
        totalAmountWithTax: '5297400.00',
        vatAmount: '392400.00',
        quoteDetail: { discountAmount: 545000 },
      }),
      { lineSplit: { parts: 2250000, service: 3200000 } },
    );
    expect(item).toMatchObject({
      partsAmount: 2250000,
      serviceAmount: 3200000,
      discountAmount: 545000,
      preTaxAmount: 4905000,
      vatAmount: 392400,
    });
    expect(item.partsAmount! + item.serviceAmount! - item.discountAmount!).toBe(
      item.preTaxAmount,
    );
  });

  it('tách phải trả lấy từ bút toán; không có thì null cả bốn', () => {
    const split = { parts: 500, outsource: 300, commission: 200, other: 170 };
    expect(toCaseListItem(header(), { payableSplit: split })).toMatchObject({
      payablePartsAmount: 500,
      payableOutsourceAmount: 300,
      payableCommissionAmount: 200,
      payableOtherAmount: 170,
    });
    expect(toCaseListItem(header())).toMatchObject({
      payablePartsAmount: null,
      payableOutsourceAmount: null,
      payableCommissionAmount: null,
      payableOtherAmount: null,
    });
  });

  it('thiếu dòng, báo giá hoặc tổng thì các cột tiền mới là null; thiếu thuế coi như 0', () => {
    expect(toCaseListItem(header({ totalAmountWithTax: null }))).toMatchObject({
      partsAmount: null,
      serviceAmount: null,
      discountAmount: null,
      preTaxAmount: null,
    });
    expect(toCaseListItem(header()).preTaxAmount).toBe(1000);
  });

  it('ojHasInvoice: true/false cho phiếu OJ, null cho phiếu khác', () => {
    const invoiced = { ojInvoicedIds: new Set(['c1']) };
    expect(
      toCaseListItem(header({ classification: 'OJ' }), invoiced).ojHasInvoice,
    ).toBe(true);
    expect(toCaseListItem(header({ classification: 'OJ' })).ojHasInvoice).toBe(
      false,
    );
    expect(toCaseListItem(header(), invoiced).ojHasInvoice).toBeNull();
  });

  it('wantsInvoice: true chỉ khi quoteDetail.wantsInvoice = true', () => {
    expect(
      toCaseListItem(header({ quoteDetail: { wantsInvoice: true } }))
        .wantsInvoice,
    ).toBe(true);
    expect(
      toCaseListItem(header({ quoteDetail: { wantsInvoice: null } }))
        .wantsInvoice,
    ).toBe(false);
    expect(toCaseListItem(header()).wantsInvoice).toBe(false);
  });

  it('trả trường xe, payer và origin bằng tên EN; không rawData/services', () => {
    const item = toCaseListItem(header());
    expect(item).toMatchObject({
      origin: 'KGARA_SYNC',
      licensePlate: '51A',
      chassisNumber: 'VIN1',
      vehicleBrandCode: 'VF',
      payerCode: 'BH1',
      vehicleModelName: null,
      manufactureYear: null,
    });
    expect(item).not.toHaveProperty('rawData');
    expect(item).not.toHaveProperty('services');
  });

  it('HH chung: nằm trong chi phí, đứng ngoài phải trả, phần thu để riêng', () => {
    const commission = {
      cost: '590.00',
      kgaraCommissionAmount: '90.00',
      customerReceivableAmount: '110.00',
      insurerReceivableAmount: '800.00',
    };
    expect(toCaseListItem(header(commission))).toMatchObject({
      cost: 590,
      generalCommissionAmount: 90,
      unassignedCommissionAmount: 90,
      payableAmount: 500,
      remainingPayable: 500,
      customerReceivableAmount: 110,
      insurerReceivableAmount: 800,
    });
    // Chi phí đã sửa đè là số người dùng nhập: phải trả bằng đúng số đó.
    expect(
      toCaseListItem(header({ ...commission, overrides: { cost: true } })),
    ).toMatchObject({ payableAmount: 590, remainingPayable: 590 });
  });

  const commissionSums = {
    receipts: 0,
    payments: 400,
    commissionPaid: 100,
    supplierExcess: 0,
    duplicateReceipt: false,
    paymentAmounts: [400],
  };

  it('đã trả gồm hoa hồng không có dòng cấn trừ', () => {
    expect(
      toCaseListItem(header({ cost: '500.00' }), {
        settlement: commissionSums,
      }),
    ).toMatchObject({
      commissionPaidAmount: 100,
      paidOutAmount: 500,
      remainingPayable: 0,
      overPaidAmount: 0,
    });
  });

  it('chi vượt phần NCC không tính là đã trả, không thành chi dư; vẫn xét cảnh báo nghi nhập nhầm', () => {
    const item = toCaseListItem(header({ cost: '500.00' }), {
      settlement: {
        ...commissionSums,
        payments: 1000,
        commissionPaid: 0,
        supplierExcess: 600,
        paymentAmounts: [1000],
      },
    });
    expect(item).toMatchObject({
      supplierExcessAmount: 600,
      paidOutAmount: 400,
      remainingPayable: 100,
      overPaidAmount: 0,
    });
    expect(item.dataWarnings).toContain('SUSPECT_PAYMENT_EQUALS_RECEIVABLE');
  });

  const sums = (over: Record<string, unknown> = {}) => ({
    receipts: 0,
    payments: 0,
    commissionPaid: 0,
    supplierExcess: 0,
    duplicateReceipt: false,
    paymentAmounts: [],
    ...over,
  });

  it('đã thu chỉ tính cấn trừ RECEIPT; không đọc số đã thu đang lưu', () => {
    expect(toCaseListItem(header())).toMatchObject({
      paidAmount: 0,
      outstandingAmount: 1000,
      overCollectedAmount: 0,
    });
    expect(
      toCaseListItem(header(), { settlement: sums({ receipts: 1200 }) }),
    ).toMatchObject({
      paidAmount: 1200,
      outstandingAmount: 0,
      overCollectedAmount: 200,
    });
  });

  it('đã thu và còn thu tách theo KH/BH (phiếu VV-20261215-001)', () => {
    const item = toCaseListItem(
      header({
        origin: 'NATIVE',
        totalAmountWithTax: '21994550.00',
        customerReceivableAmount: '3992000.00',
        insurerReceivableAmount: '18002550.00',
      }),
      { settlement: sums({ receipts: 2000000, insurerReceipts: 0 }) },
    );
    expect(item).toMatchObject({
      customerPaidAmount: 2000000,
      insurerPaidAmount: 0,
      customerOutstandingAmount: 1992000,
      insurerOutstandingAmount: 18002550,
    });
  });

  describe('sổ công nợ tính riêng từng bên', () => {
    const split = header({
      totalAmountWithTax: '5400000.00',
      customerReceivableAmount: '3240000.00',
      insurerReceivableAmount: '2160000.00',
      completedAt: new Date('2026-11-01T00:00:00Z'),
    });
    const ledger = {
      original: 5_400_000,
      settled: 3_500_000,
      overCollected: 260_000,
      customerOutstanding: 0,
      insurerOutstanding: 2_160_000,
    };
    const read = (over = {}) =>
      toCaseListItem(split, {
        settlement: sums({
          receipts: 3_500_000,
          insurerReceipts: 0,
          ledger: { ...ledger, ...over },
        }),
      });

    it('khách trả dư không che số bảo hiểm còn nợ', () => {
      const item = read();
      expect(item).toMatchObject({
        paidAmount: 3_500_000,
        outstandingAmount: 2_160_000,
        overCollectedAmount: 260_000,
        customerOutstandingAmount: 0,
        insurerOutstandingAmount: 2_160_000,
      });
      expect(item.agingDays).toBeGreaterThan(0);
    });

    it('sổ lệch tổng phiếu thì giữ cách tính trên cả phiếu', () => {
      expect(read({ original: 5_000_000 })).toMatchObject({
        outstandingAmount: 1_900_000,
        overCollectedAmount: 0,
      });
    });
  });

  it('còn thu theo bên để trống khi chưa có phần phải thu của bên đó', () => {
    expect(toCaseListItem(header())).toMatchObject({
      customerOutstandingAmount: null,
      insurerOutstandingAmount: null,
    });
  });

  it('doanh thu, chi phí, lãi chỉ lấy cột đã lưu; còn trả và chi dư trống khi chưa có chi phí', () => {
    const item = toCaseListItem(header(), {
      settlement: sums({ payments: 150, paymentAmounts: [150] }),
    });
    expect(item).toMatchObject({
      revenue: null,
      cost: null,
      profit: null,
      margin: null,
      paidOutAmount: 150,
      remainingPayable: null,
      overPaidAmount: null,
    });
  });

  it('còn phải trả và chi dư theo chi phí đã lưu', () => {
    const settlement = sums({ payments: 150, paymentAmounts: [150] });
    expect(
      toCaseListItem(header({ cost: '400.00' }), { settlement }),
    ).toMatchObject({ remainingPayable: 250, overPaidAmount: 0 });
    expect(
      toCaseListItem(header({ cost: '100.00' }), { settlement }),
    ).toMatchObject({ remainingPayable: 0, overPaidAmount: 50 });
  });

  it('margin và category.code thay classification', () => {
    const item = toCaseListItem(
      header({
        classification: 'OJ',
        revenue: '1000.00',
        cost: '400.00',
        profit: '600.00',
      }),
      {
        category: { id: 'k1', code: 'SC', name: 'Sửa chữa' },
        links: { total: 3, outCount: 2, inCount: 1 },
      },
    );
    expect(item).toMatchObject({
      margin: 60,
      classification: 'SC',
      linkedInvoiceCount: 3,
    });
  });

  it('dataWarnings gộp cảnh báo đã lưu và cảnh báo tính lúc đọc', () => {
    const item = toCaseListItem(
      header({ cost: '100.00', dataWarnings: ['COST_MISSING'] }),
      {
        settlement: sums({
          payments: 1000,
          paymentAmounts: [1000],
          duplicateReceipt: true,
        }),
      },
    );
    expect(item.dataWarnings).toEqual([
      'COST_MISSING',
      'SUSPECT_DUPLICATE_RECEIPT',
      'SUSPECT_PAYMENT_EQUALS_RECEIVABLE',
    ]);
    expect(toCaseListItem(header()).dataWarnings).toEqual([]);
  });

  it('dataWarnings thêm cảnh báo phiếu thu chi sau cảnh báo cấn trừ', () => {
    const receipt = {
      voucherType: 'RECEIPT',
      status: 'PAID',
      amount: '600',
      transDate: '2026-11-30',
    };
    const item = toCaseListItem(header({ dataWarnings: ['COST_MISSING'] }), {
      vouchers: [
        { ...receipt, id: 'v1' },
        { ...receipt, id: 'v2' },
      ],
    });
    expect(item.dataWarnings).toEqual([
      'COST_MISSING',
      'SUSPECT_VOUCHER_DUPLICATE',
      'SUSPECT_VOUCHER_RECEIPT_OVER',
    ]);
  });

  it('trả 3 cột tiền báo giá và tên chi nhánh; chưa có thì null', () => {
    expect(
      toCaseListItem(
        header({
          vatAmount: '80.00',
          customerReceivableAmount: '600.00',
          insurerReceivableAmount: '0.00',
        }),
        { branchName: 'CN 1' },
      ),
    ).toMatchObject({
      vatAmount: 80,
      customerReceivableAmount: 600,
      insurerReceivableAmount: 0,
      branchName: 'CN 1',
    });
    expect(toCaseListItem(header())).toMatchObject({
      vatAmount: null,
      customerReceivableAmount: null,
      insurerReceivableAmount: null,
      branchName: null,
    });
  });

  it('agingDays: tính theo ngày Việt Nam, chỉ khi hoàn thành và còn phải thu', () => {
    const completedAt = new Date('2026-11-01T18:00:00Z'); // 02/11 giờ Việt Nam
    const now = new Date('2026-11-05T01:00:00Z');
    const aging = (over: Record<string, unknown>, receipts = 0) =>
      toCaseListItem(header({ completedAt, ...over }), {
        now,
        settlement: sums({ receipts }),
      }).agingDays;
    expect(aging({})).toBe(3);
    expect(aging({}, 1000)).toBeNull();
    expect(aging({ status: 'CANCELLED' })).toBeNull();
    expect(aging({ completedAt: null })).toBeNull();
  });
});
