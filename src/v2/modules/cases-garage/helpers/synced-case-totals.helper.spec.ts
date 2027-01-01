import type { EntityManager } from 'typeorm';
import { VatRateSetting } from '@/v2/modules/vat-rate-settings/entities/vat-rate-setting.entity';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { mergeNativeQuote } from './case-native-quote.helper';
import { computeLineAmounts } from './case-totals.helper';
import {
  isQuoteMoneyChange,
  recomputeSyncedCaseTotals,
} from './synced-case-totals.helper';

type Row = Record<string, unknown>;

/** DB giả giữ trạng thái giữa các lần ghi, để kiểm được thứ tự lưu dòng và báo giá. */
function store(header: Row, lines: Row[]) {
  const state = {
    header: {
      id: 'c1',
      origin: CaseOrigin.KGARA_SYNC,
      status: CaseStatus.IN_PROGRESS,
      cost: null,
      customerPhone: null,
      sourceSnapshot: {},
      overrides: {},
      ...header,
    } as Row,
    lines,
  };
  const m = {
    findOne: async () => state.header,
    find: async (entity: unknown) =>
      entity === VatRateSetting
        ? [
            { rate: '8.00', effectiveFrom: '2025-07-01' },
            { rate: '10.00', effectiveFrom: '2027-01-01' },
          ]
        : state.lines,
    update: jest.fn(async (entity: unknown, _where: unknown, patch: Row) => {
      if (entity === CaseGarage) Object.assign(state.header, patch);
    }),
  };
  return { state, m, manager: m as unknown as EntityManager };
}

const line = (unitPrice: number, taxRate: number, discount = 0): Row => ({
  overrides: {},
  ...computeLineAmounts({
    quantity: 1,
    unitPrice,
    taxRate,
    lineDiscountAmount: discount,
  } as never),
});

/** Số KGara của GR-PDV2612-0032: xe thường, dòng 0%, thuế 8% ở đầu phiếu. */
const kgaraQuote = {
  isInsuranceVehicle: false,
  hasVatInvoice: true,
  discountRate: 0,
  discountAmount: 0,
  deductibleAmount: 0,
  penaltyAmount: 0,
  customerPhone: '0888.000.000',
};
const kgaraMoney = {
  totalAmountWithTax: '5994000.00',
  vatAmount: '444000.00',
  customerReceivableAmount: '5994000.00',
  insurerReceivableAmount: '0.00',
};
const kgaraHeader = () => ({
  ...kgaraMoney,
  quoteDetail: { ...kgaraQuote },
  sourceSnapshot: { ...kgaraMoney, quoteDetail: { ...kgaraQuote } },
});
const PRICES = [700000, 300000, 650000, 700000, 300000, 350000, 250000];
const insured = {
  isInsuranceVehicle: true,
  insurerName: 'Bảo hiểm A',
  wantsInvoice: true,
  penaltyAmount: 1000000,
};
const EXPECTED = {
  totalAmountWithTax: '3159000.00',
  vatAmount: '234000.00',
  insurerReceivableAmount: '2079000.00',
  customerReceivableAmount: '1080000.00',
};

describe('recomputeSyncedCaseTotals', () => {
  it.each([
    ['2026-12-30T03:00:00Z', '1080000.00'],
    ['2027-01-05T03:00:00Z', '1100000.00'],
  ])(
    'xe bảo hiểm không ghi VAT, hoàn thành %s: tổng %s theo mức đang cài',
    async (completedAt, total) => {
      const s = store(
        {
          status: CaseStatus.COMPLETED,
          completedAt: new Date(completedAt),
          quoteDetail: { isInsuranceVehicle: true, wantsInvoice: true },
        },
        [line(1000000, 0)],
      );
      await recomputeSyncedCaseTotals(s.manager, 'c1');
      expect(s.state.header.totalAmountWithTax).toBe(total);
    },
  );

  const editQuote = async (s: ReturnType<typeof store>, input: Row) => {
    s.state.header.quoteDetail = mergeNativeQuote(
      s.state.header.quoteDetail as never,
      input as never,
    );
    await recomputeSyncedCaseTotals(s.manager, 'c1', { keepCost: true });
  };
  const editLines = async (s: ReturnType<typeof store>, lines: Row[]) => {
    s.state.lines = lines;
    await recomputeSyncedCaseTotals(s.manager, 'c1');
  };

  it('bật bảo hiểm: chia lại bảo hiểm trả, khách trả và đánh dấu sửa đè', async () => {
    const s = store(
      kgaraHeader(),
      PRICES.map((p) => line(p, 8)),
    );
    await editQuote(s, { ...insured, discountRate: 10 });
    expect(s.state.header).toMatchObject({
      ...EXPECTED,
      overrides: {
        totalAmountWithTax: true,
        vatAmount: true,
        insurerReceivableAmount: true,
        customerReceivableAmount: true,
      },
      quoteDetail: {
        discountAmount: 325000,
        afterPenaltyAmount: 1925000,
        customerPhone: '0888.000.000',
      },
    });
  });

  it('lưu dòng trước rồi mới đổi chiết khấu phiếu: không trừ hai lần, không sót chiết khấu', async () => {
    const s = store(
      kgaraHeader(),
      PRICES.map((p) => line(p, 8)),
    );
    await editQuote(s, { ...insured, discountRate: 10 });
    // Chuyển chiết khấu phiếu xuống từng dòng (từng ra 2.843.100).
    await editLines(
      s,
      PRICES.map((p) => line(p, 8, p / 10)),
    );
    await editQuote(s, { discountRate: 0 });
    expect(s.state.header).toMatchObject(EXPECTED);
    // Chuyển ngược lại lên phiếu (từng ra 3.510.000, thuế 585.000).
    await editLines(
      s,
      PRICES.map((p) => line(p, 8)),
    );
    await editQuote(s, { discountRate: 10 });
    expect(s.state.header).toMatchObject(EXPECTED);
  });

  it('dòng KGara 0%, thuế ở đầu phiếu: đổi chiết khấu không làm mất VAT', async () => {
    const s = store(kgaraHeader(), [line(5550000, 0)]);
    await editQuote(s, { discountRate: 10 });
    expect(s.state.header).toMatchObject({
      totalAmountWithTax: '5394600.00',
      vatAmount: '399600.00',
      customerReceivableAmount: '5394600.00',
      insurerReceivableAmount: '0.00',
    });
  });

  it('xe bảo hiểm, phiếu gốc không thuế, dòng nhập 8%: tính thuế theo dòng', async () => {
    const header = kgaraHeader();
    header.quoteDetail.hasVatInvoice = false;
    header.sourceSnapshot.vatAmount = '0.00';
    const s = store(header, [line(1000000, 8)]);
    await editQuote(s, { isInsuranceVehicle: true, deductibleAmount: 200000 });
    expect(s.state.header).toMatchObject({
      totalAmountWithTax: '1080000.00',
      insurerReceivableAmount: '864000.00',
    });
  });

  it('khách không xuất hóa đơn: không lấy thuế đầu phiếu KGara', async () => {
    const s = store(kgaraHeader(), [line(5550000, 0)]);
    await editQuote(s, { wantsInvoice: false });
    expect(s.state.header).toMatchObject({
      totalAmountWithTax: '5550000.00',
      vatAmount: '0.00',
    });
  });

  it('tính ra đúng số KGara thì không đánh dấu sửa đè tiền', async () => {
    const s = store(kgaraHeader(), [line(5550000, 0)]);
    await editQuote(s, { discountRate: 0 });
    expect(s.state.header).toMatchObject(kgaraMoney);
    for (const key of Object.keys(kgaraMoney))
      expect(s.state.header.overrides).not.toHaveProperty(key);
  });

  it('KGara đã trừ hoa hồng chung khỏi phần khách trả: giữ khoản trừ', async () => {
    const header = kgaraHeader();
    header.sourceSnapshot.customerReceivableAmount = '5494000.00';
    const s = store(header, [line(5550000, 0)]);
    await editQuote(s, { discountRate: 10 });
    expect(s.state.header).toMatchObject({
      totalAmountWithTax: '5394600.00',
      customerReceivableAmount: '4894600.00',
    });
  });

  it('nội bộ thanh toán: khoản KGara đã trừ cho khách không bị trừ lần hai', async () => {
    const header = kgaraHeader();
    Object.assign(header.quoteDetail, { generalCommissionAmount: 500000 });
    header.sourceSnapshot.quoteDetail = { ...header.quoteDetail };
    header.sourceSnapshot.customerReceivableAmount = '5494000.00';
    const s = store(header, [line(5550000, 0)]);
    await editQuote(s, { generalCommissionAmount: 500000 });
    expect(s.state.header).toMatchObject({
      totalAmountWithTax: '5454000.00',
      vatAmount: '404000.00',
      customerReceivableAmount: '5454000.00',
    });
  });

  it('nội bộ thanh toán của phiếu Hoàn thành: chi phí thay số cũ bằng số mới', async () => {
    const done = { status: CaseStatus.COMPLETED, cost: '2500000.00' };
    const s = store(
      { ...kgaraHeader(), ...done, kgaraCommissionAmount: '500000.00' },
      [line(5550000, 0)],
    );
    await editQuote(s, { generalCommissionAmount: 800000 });
    expect(s.state.header).toMatchObject({
      revenue: '5550000.00',
      cost: '2800000.00',
      profit: '2750000.00',
    });
  });

  it('phiếu Hoàn thành đổi báo giá: giữ chi phí KGara, lãi theo doanh thu mới', async () => {
    const s = store(
      { ...kgaraHeader(), status: CaseStatus.COMPLETED, cost: '2000000.00' },
      [line(5550000, 0)],
    );
    await editQuote(s, { discountRate: 10 });
    expect(s.state.header).toMatchObject({
      revenue: '4995000.00',
      cost: '2000000.00',
      profit: '2995000.00',
    });
  });

  it('phiếu chưa có dòng hoặc phiếu NATIVE: không ghi', async () => {
    const empty = store(kgaraHeader(), []);
    await editQuote(empty, { discountRate: 10 });
    expect(empty.m.update).not.toHaveBeenCalled();
    const native = store({ ...kgaraHeader(), origin: CaseOrigin.NATIVE }, [
      line(100, 8),
    ]);
    await editQuote(native, { discountRate: 10 });
    expect(native.m.update).not.toHaveBeenCalled();
  });
});

describe('isQuoteMoneyChange', () => {
  it.each([
    [{ discountRate: 0 }, true],
    [{ isInsuranceVehicle: false }, true],
    [null, true],
    [{ generalCommissionAmount: 0 }, true],
    [{ brokerName: 'A', brokerCommissionAmount: 1 }, false],
    [undefined, false],
  ])('%j → %s', (quote, expected) => {
    expect(isQuoteMoneyChange(quote as never)).toBe(expected);
  });
});
