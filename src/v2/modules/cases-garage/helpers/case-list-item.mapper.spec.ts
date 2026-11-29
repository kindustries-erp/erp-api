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

  const sums = (over: Record<string, unknown> = {}) => ({
    receipts: 0,
    payments: 0,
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
