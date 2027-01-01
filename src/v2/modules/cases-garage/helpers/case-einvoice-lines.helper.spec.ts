import { buildSinvoiceDraftPayload } from '@/v2/core/engines/sinvoice';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import type { CaseQuoteDetail } from '../entities/case-quote-detail.type';
import type {
  EinvoiceCaseHeader,
  EinvoiceSourceLine,
} from './case-einvoice-draft.helper';
import { buildEinvoiceContent as buildContent } from './case-einvoice-lines.helper';

/** Mức mặc định đang cài là 8%, trừ khi ca kiểm truyền mức khác. */
const buildEinvoiceContent = (
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
  source: ReadonlyArray<EinvoiceSourceLine>,
  defaultRate: number | null = 8,
) => buildContent(h, role, source, defaultRate);

const { CUSTOMER, INSURER } = EinvoiceBuyerRole;

/** Phiếu mẫu GR-PDV2612-0031: 2.000.000, chiết khấu 10%, khấu trừ 500.000, VAT 8%. */
const header = (
  o: Partial<EinvoiceCaseHeader> = {},
  q: Partial<CaseQuoteDetail> = {},
): EinvoiceCaseHeader => ({
  caseCode: 'GR-PDV2612-0031',
  origin: CaseOrigin.NATIVE,
  status: CaseStatus.COMPLETED,
  licensePlate: '51K-156.49',
  customerName: 'Khách',
  voucherCustomerName: null,
  customerPhone: null,
  customerIdentityNumber: null,
  payerName: 'Bảo hiểm',
  insurerTaxCode: null,
  insurerAddress: null,
  totalAmountWithTax: '1944000.00',
  vatAmount: '144000.00',
  customerReceivableAmount: '540000.00',
  insurerReceivableAmount: '1404000.00',
  separateInvoiceLines: false,
  quoteDetail: {
    wantsInvoice: true,
    isInsuranceVehicle: true,
    goodsTotalAmount: 1_800_000,
    discountAmount: 200_000,
    deductibleAmount: 500_000,
    penaltyAmount: null,
    afterPenaltyAmount: 1_300_000,
    ...q,
  } as CaseQuoteDetail,
  ...o,
});

const line = (
  lineNumber: number,
  productName: string,
  before: number,
  o: Partial<EinvoiceSourceLine> = {},
): EinvoiceSourceLine => ({
  lineNumber,
  description: null,
  productCode: null,
  productName,
  unitName: 'Công',
  quantity: '1.0000',
  taxRate: '8.00',
  amountBeforeTax: before.toFixed(2),
  amountWithTax: (before * 1.08).toFixed(2),
  ...o,
});
const sample = (o: Partial<EinvoiceSourceLine> = {}) => [
  line(1, 'Sơn cửa trước trái', 800_000, o),
  line(2, 'Sơn cửa sau trái', 800_000, o),
  line(3, 'Sơn cản sau trái', 400_000, o),
  line(4, 'Kiểm tra miễn phí', 0, o),
];
const plain = (
  o: Partial<EinvoiceCaseHeader> = {},
  q: Partial<CaseQuoteDetail> = {},
) =>
  header(
    { insurerReceivableAmount: '0.00', customerReceivableAmount: null, ...o },
    {
      isInsuranceVehicle: false,
      deductibleAmount: null,
      afterPenaltyAmount: null,
      ...q,
    },
  );
const money = (c: ReturnType<typeof buildEinvoiceContent>) =>
  c.lines.map((l) => [l.amountBeforeTax, l.amountWithTax]);
const payload = (c: ReturnType<typeof buildEinvoiceContent>) =>
  buildSinvoiceDraftPayload(
    { templateCode: '1/001', invoiceSeries: 'C26TGA', invoiceType: '1' },
    {
      transactionUuid: 'GR-TEST-0001',
      buyer: {
        buyerName: 'A',
        buyerLegalName: null,
        buyerTaxCode: null,
        buyerAddressLine: null,
        buyerEmail: null,
        buyerPhoneNumber: null,
        buyerIdNo: null,
        buyerCode: null,
      },
      ...c,
    },
  );

describe('buildEinvoiceContent – hóa đơn bảo hiểm', () => {
  it('đúng hóa đơn mẫu: ghi chú, dòng đã giảm 10%, bỏ dòng 0 đồng, giảm trừ, tổng 1.404.000', () => {
    const c = buildEinvoiceContent(header(), INSURER, sample());
    expect(c.noteLine).toBe('Sửa chữa xe 51K-156.49, QT GR-PDV2612-0031');
    expect(money(c)).toEqual([
      [720_000, 777_600],
      [720_000, 777_600],
      [360_000, 388_800],
    ]);
    expect(c.discountLine).toMatchObject({
      unitName: 'Chiếc',
      quantity: 1,
      amountBeforeTax: 500_000,
      amountWithTax: 540_000,
      taxRate: 8,
    });
    expect(payload(c).summarizeInfo).toMatchObject({
      totalAmountWithoutTax: 1_300_000,
      totalTaxAmount: 104_000,
      totalAmountWithTax: 1_404_000,
      discountAmount: 500_000,
    });
  });

  it('phiếu KGara: dòng 0% nhưng đầu phiếu có thuế 8% thì dùng 8%, tổng khớp phiếu', () => {
    const c = buildEinvoiceContent(
      header({ origin: CaseOrigin.KGARA_SYNC }),
      INSURER,
      sample({ taxRate: '0.00' }),
    );
    expect(c.lines.every((l) => l.taxRate === 8)).toBe(true);
    expect(payload(c).summarizeInfo.totalAmountWithTax).toBe(1_404_000);
  });

  it('BH trả 100%: không có dòng giảm trừ', () => {
    const c = buildEinvoiceContent(
      header(
        {
          insurerReceivableAmount: '1944000.00',
          customerReceivableAmount: '0.00',
        },
        { deductibleAmount: null, afterPenaltyAmount: 1_800_000 },
      ),
      INSURER,
      sample(),
    );
    expect(c.discountLine).toBeNull();
    expect(payload(c).summarizeInfo.totalAmountWithTax).toBe(1_944_000);
  });

  it('nhiều mức VAT: 400; tổng lệch phiếu: 400', () => {
    const mixed = [...sample(), line(5, 'Đèn', 100_000, { taxRate: '10.00' })];
    expect(() =>
      buildEinvoiceContent(
        header({}, { goodsTotalAmount: 1_900_000 }),
        INSURER,
        mixed,
      ),
    ).toThrow('nhiều mức VAT (8%, 10%)');
    expect(() =>
      buildEinvoiceContent(
        header({ insurerReceivableAmount: '1300000.00' }),
        INSURER,
        sample(),
      ),
    ).toThrow('khác phần bảo hiểm trả trên phiếu');
  });

  it('lệch vài đồng do làm tròn: dồn vào tiền thuế, tổng đúng phiếu', () => {
    const c = buildEinvoiceContent(
      header({ insurerReceivableAmount: '1404002.00' }),
      INSURER,
      sample(),
    );
    expect(money(c)).toEqual([
      [720_000, 777_601],
      [720_000, 777_601],
      [360_000, 388_800],
    ]);
  });
});

describe('buildEinvoiceContent – hóa đơn khách của xe bảo hiểm', () => {
  it('một dòng mức khấu trừ 500.000 + 40.000, không ghi chú', () => {
    const c = buildEinvoiceContent(header(), CUSTOMER, sample());
    expect(c).toMatchObject({
      noteLine: null,
      discountLine: null,
      lines: [
        {
          itemName:
            'MỨC KHẤU TRỪ VÀ GIẢM TRỪ THEO QUY ĐỊNH CỦA BẢO HIỂM CHO XE 51K-156.49, QT GR-PDV2612-0031',
          unitName: 'Chiếc',
          quantity: 1,
          amountBeforeTax: 500_000,
          amountWithTax: 540_000,
        },
      ],
    });
  });

  it('phần khách trả trên phiếu lệch khấu trừ: 400', () => {
    expect(() =>
      buildEinvoiceContent(
        header({ customerReceivableAmount: '300000.00' }),
        CUSTOMER,
        sample(),
      ),
    ).toThrow('khác phần khách trả trên phiếu');
  });
});

describe('buildEinvoiceContent – khách không bảo hiểm', () => {
  it('chiết khấu tiền chia theo tỷ lệ, có ghi chú, không có dòng giảm trừ', () => {
    const c = buildEinvoiceContent(
      plain(
        { totalAmountWithTax: '864000.00', vatAmount: '64000.00' },
        { goodsTotalAmount: 800_000, discountAmount: 300_000 },
      ),
      CUSTOMER,
      [line(1, 'Lớn', 1_000_000), line(2, 'Nhỏ', 100_000)],
    );
    expect(c.lines.map((l) => l.amountBeforeTax)).toEqual([727_273, 72_727]);
    expect(c.noteLine).toContain(', QT ');
    expect(c.discountLine).toBeNull();
    expect(payload(c).summarizeInfo.totalAmountWithTax).toBe(864_000);
  });

  it('phiếu KGara không có VAT ở đâu cả: cộng 8% lên trên', () => {
    const c = buildEinvoiceContent(
      plain({
        origin: CaseOrigin.KGARA_SYNC,
        totalAmountWithTax: '1800000.00',
        vatAmount: '0.00',
      }),
      CUSTOMER,
      sample({ taxRate: null }),
    );
    expect(payload(c).summarizeInfo.totalAmountWithTax).toBe(1_944_000);
  });

  it('phiếu ERP thiếu thuế suất: 400 nêu tên hạng mục, dòng 0 đồng không tính', () => {
    const build = (source: EinvoiceSourceLine[], o = {}) =>
      buildEinvoiceContent(plain(o), CUSTOMER, source);
    expect(() => build(sample({ taxRate: null }))).toThrow(
      'Hạng mục chưa có thuế suất: Sơn cửa trước trái, Sơn cửa sau trái, Sơn cản sau trái. Hãy nhập',
    );
    const [a, b, c, free] = sample();
    expect(() => build([a, b, { ...c, taxRate: '0.00' }, free])).toThrow(
      'Hạng mục chưa có thuế suất: Sơn cản sau trái. Hãy nhập',
    );
    expect(() =>
      build([
        ...sample({ taxRate: null }),
        line(5, 'Thứ tư', 1, { taxRate: null }),
      ]),
    ).toThrow('và 1 hạng mục khác');
    expect(() => build([a, b, c, { ...free, taxRate: null }])).not.toThrow();
    expect(() =>
      build([line(1, 'Sửa chữa', 1_800_000, { taxRate: null })], {
        separateInvoiceLines: true,
      }),
    ).toThrow('Hạng mục chưa có thuế suất: Sửa chữa');
  });

  it('phiếu không có VAT ở đâu cả: theo mức đang cài; chưa cài thì 400', () => {
    const lines = [line(1, 'Sửa chữa', 1_000_000, { taxRate: null })];
    const h = plain({
      origin: CaseOrigin.KGARA_SYNC,
      vatAmount: null,
      quoteDetail: null,
    });
    const at = (rate: number | null) =>
      buildEinvoiceContent(h, CUSTOMER, lines, rate).lines[0];
    expect(at(10)).toMatchObject({ taxRate: 10, amountWithTax: 1_100_000 });
    expect(at(8)).toMatchObject({ taxRate: 8, amountWithTax: 1_080_000 });
    expect(() => at(null)).toThrow('Chưa cài đặt thuế suất VAT');
  });

  it('dòng trống theo mức của các dòng khác khi chỉ có một mức', () => {
    const c = buildEinvoiceContent(
      plain({
        origin: CaseOrigin.KGARA_SYNC,
        vatAmount: null,
        quoteDetail: null,
      }),
      CUSTOMER,
      [
        line(1, 'Đèn', 1_000_000, { taxRate: '10.00' }),
        line(2, 'Công', 1_000_000, { taxRate: null }),
      ],
      8,
    );
    expect(c.lines.map((l) => l.taxRate)).toEqual([10, 10]);
  });

  it('8% và 10% cùng phiếu: mỗi dòng giữ mức riêng', () => {
    const c = buildEinvoiceContent(
      plain(
        { totalAmountWithTax: '2180000.00', vatAmount: '180000.00' },
        { goodsTotalAmount: 2_000_000, discountAmount: null },
      ),
      CUSTOMER,
      [
        line(1, 'Công', 1_000_000),
        line(2, 'Đèn', 1_000_000, { taxRate: '10.00' }),
      ],
    );
    expect(payload(c).taxBreakdowns).toEqual([
      { taxPercentage: 8, taxableAmount: 1_000_000, taxAmount: 80_000 },
      { taxPercentage: 10, taxableAmount: 1_000_000, taxAmount: 100_000 },
    ]);
  });

  it('dòng hóa đơn riêng: không trừ chiết khấu lần nữa; thiếu VAT mà phiếu có thuế: 400', () => {
    const h = plain({
      origin: CaseOrigin.KGARA_SYNC,
      separateInvoiceLines: true,
    });
    const c = buildEinvoiceContent(h, CUSTOMER, [
      line(1, 'Sửa chữa', 1_800_000),
    ]);
    expect(money(c)).toEqual([[1_800_000, 1_944_000]]);
    expect(() =>
      buildEinvoiceContent(h, CUSTOMER, [
        line(1, 'Sửa chữa', 1_944_000, { taxRate: null }),
      ]),
    ).toThrow('Hãy nhập VAT');
  });

  it('thuế đầu phiếu không phải 5/8/10%, dòng thiếu tiền, toàn dòng 0 đồng: 400', () => {
    expect(() =>
      buildEinvoiceContent(
        plain({ origin: CaseOrigin.KGARA_SYNC, vatAmount: '50000.00' }),
        CUSTOMER,
        sample({ taxRate: '0.00' }),
      ),
    ).toThrow('không khớp mức');
    expect(() =>
      buildEinvoiceContent(plain(), CUSTOMER, [line(1, 'Thiếu', 100_000)]),
    ).toThrow('nhỏ hơn tiền hàng');
    expect(() =>
      buildEinvoiceContent(plain(), CUSTOMER, [line(1, 'Miễn phí', 0)]),
    ).toThrow('không có hạng mục nào có tiền');
  });
});

describe('nội bộ thanh toán trên hóa đơn', () => {
  const internal = {
    generalCommissionAmount: 300_000,
    internalPaymentApplied: true,
  };
  const totalOf = (c: ReturnType<typeof buildEinvoiceContent>) =>
    c.lines.reduce((s, l) => s + l.amountWithTax, 0);

  it('xe bảo hiểm: khách ghi số thực trả, bảo hiểm giữ nguyên', () => {
    const h = header(
      {
        totalAmountWithTax: '1620000.00',
        vatAmount: '120000.00',
        customerReceivableAmount: '216000.00',
      },
      internal,
    );
    const customer = buildEinvoiceContent(h, CUSTOMER, sample());
    expect(customer.lines).toHaveLength(1);
    expect(customer.lines[0]).toMatchObject({
      amountBeforeTax: 200_000,
      amountWithTax: 216_000,
    });
    // Dòng KGara không ghi thuế: thuế suất suy từ đầu phiếu vẫn là 8%.
    const kgara = { ...h, origin: CaseOrigin.KGARA_SYNC };
    for (const [head, lines] of [
      [h, sample()],
      [kgara, sample({ taxRate: null })],
    ] as const) {
      const insurer = buildEinvoiceContent(head, INSURER, lines);
      expect(
        totalOf(insurer) - (insurer.discountLine?.amountWithTax ?? 0),
      ).toBe(1_404_000);
    }
  });

  it('xe thường: tổng các dòng bằng số khách thực trả', () => {
    const content = buildEinvoiceContent(
      plain(
        { totalAmountWithTax: '1620000.00', vatAmount: '120000.00' },
        { ...internal, isInsuranceVehicle: false },
      ),
      CUSTOMER,
      sample(),
    );
    expect(totalOf(content)).toBe(1_620_000);
  });
});
