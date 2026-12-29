import { BadRequestException } from '@nestjs/common';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import type { CaseQuoteDetail } from '../entities/case-quote-detail.type';
import {
  assertEinvoiceRoleAllowed,
  einvoiceAvailableRoles,
  einvoiceBlockedReason,
  einvoiceBuyer,
  einvoiceTargetAmount,
  pickEinvoiceSourceLines,
  type EinvoiceCaseHeader,
  type EinvoiceSourceLine,
} from './case-einvoice-draft.helper';

const { CUSTOMER, INSURER } = EinvoiceBuyerRole;

const header = (
  o: Partial<EinvoiceCaseHeader> = {},
  q: Partial<CaseQuoteDetail> = {},
): EinvoiceCaseHeader => ({
  caseCode: 'GR-PDV-0123',
  origin: CaseOrigin.NATIVE,
  status: CaseStatus.COMPLETED,
  licensePlate: '51A-12345',
  customerName: 'Nguyễn Văn A',
  voucherCustomerName: null,
  customerPhone: '0909',
  customerIdentityNumber: '079123456789',
  payerName: 'Bảo hiểm PVI',
  insurerTaxCode: '0100110768',
  insurerAddress: 'Hà Nội',
  totalAmountWithTax: '10800000.00',
  vatAmount: '800000.00',
  customerReceivableAmount: '1080000.00',
  insurerReceivableAmount: '9720000.00',
  separateInvoiceLines: false,
  quoteDetail: {
    wantsInvoice: true,
    isInsuranceVehicle: true,
    taxCode: null,
    customerAddress: '12 Lê Lợi',
    ...q,
  } as CaseQuoteDetail,
  ...o,
});

const src = (o: Partial<EinvoiceSourceLine>): EinvoiceSourceLine => ({
  lineNumber: 1,
  description: null,
  productCode: 'DV01',
  productName: 'Sơn cản',
  unitName: 'Lần',
  quantity: '1.0000',
  taxRate: '8.00',
  amountBeforeTax: '1000000.00',
  amountWithTax: '1080000.00',
  ...o,
});

describe('einvoiceTargetAmount / einvoiceAvailableRoles', () => {
  it('xe bảo hiểm: BH = phần BH trả, khách = phần khách trả, có cả 2 vai trò', () => {
    const h = header();
    expect(einvoiceTargetAmount(h, INSURER)).toBe(9_720_000);
    expect(einvoiceTargetAmount(h, CUSTOMER)).toBe(1_080_000);
    expect(einvoiceAvailableRoles(h)).toEqual([CUSTOMER, INSURER]);
  });

  it('xe thường: khách = tổng phiếu, không có bảo hiểm (bỏ qua số BH cũ)', () => {
    const h = header({}, { isInsuranceVehicle: false });
    expect(einvoiceTargetAmount(h, CUSTOMER)).toBe(10_800_000);
    expect(einvoiceAvailableRoles(h)).toEqual([CUSTOMER]);
  });

  it('chưa chọn muốn xuất hóa đơn: không vai trò nào, assert 400', () => {
    const h = header({}, { wantsInvoice: false });
    expect(einvoiceAvailableRoles(h)).toEqual([]);
    expect(() => assertEinvoiceRoleAllowed(h, CUSTOMER)).toThrow(
      'Khách muốn xuất hóa đơn',
    );
  });

  it.each([CaseStatus.INTAKE, CaseStatus.QUOTED, CaseStatus.IN_PROGRESS])(
    'phiếu %s đã bật xuất hóa đơn: tạo được, không cần kết thúc',
    (status) => {
      const h = header({ status });
      expect(einvoiceBlockedReason(h)).toBeNull();
      expect(einvoiceAvailableRoles(h)).toEqual([CUSTOMER, INSURER]);
      expect(() => assertEinvoiceRoleAllowed(h, CUSTOMER)).not.toThrow();
    },
  );

  it('phiếu đã hủy: không vai trò nào, assert 400', () => {
    const h = header({ status: CaseStatus.CANCELLED });
    expect(einvoiceAvailableRoles(h)).toEqual([]);
    expect(() => assertEinvoiceRoleAllowed(h, CUSTOMER)).toThrow('đã hủy');
  });

  it('xe bảo hiểm tắt tính thuế phần BH/khách trả: chặn; xe thường không xét nút này', () => {
    const h = header({}, { insuranceSplitWithTax: false });
    expect(einvoiceBlockedReason(h)).toContain('Tính thuế phần BH/khách trả');
    expect(einvoiceAvailableRoles(h)).toEqual([]);
    expect(() => assertEinvoiceRoleAllowed(h, INSURER)).toThrow('Hãy bật lên');
    expect(
      einvoiceBlockedReason(
        header({}, { insuranceSplitWithTax: false, isInsuranceVehicle: false }),
      ),
    ).toBeNull();
    // Chưa chọn thì theo "Khách muốn xuất hóa đơn" nên coi là bật.
    expect(einvoiceBlockedReason(header())).toBeNull();
  });

  it('BH trả toàn bộ: khách 0 thì không tạo được nháp khách', () => {
    const h = header({ customerReceivableAmount: '0.00' });
    expect(einvoiceAvailableRoles(h)).toEqual([INSURER]);
    expect(() => assertEinvoiceRoleAllowed(h, CUSTOMER)).toThrow(
      BadRequestException,
    );
  });
});

describe('pickEinvoiceSourceLines', () => {
  const actual = [src({})];
  it('không bật hạng mục riêng: dùng dòng thực làm', () => {
    expect(
      pickEinvoiceSourceLines(header(), [src({ lineNumber: 9 })], actual),
    ).toBe(actual);
  });

  it('bật và khớp tổng: dùng dòng xuất hóa đơn', () => {
    const inv = [src({ amountWithTax: '10800000.00' })];
    expect(
      pickEinvoiceSourceLines(
        header({ separateInvoiceLines: true }),
        inv,
        actual,
      ),
    ).toBe(inv);
  });

  it('bật mà lệch tổng hoặc chưa có dòng: 400', () => {
    const h = header({ separateInvoiceLines: true });
    expect(() => pickEinvoiceSourceLines(h, [src({})], actual)).toThrow(
      'chênh',
    );
    expect(() => pickEinvoiceSourceLines(h, [], actual)).toThrow(
      'chưa có dòng hóa đơn',
    );
  });

  it('không có dòng thực làm: 400', () => {
    expect(() => pickEinvoiceSourceLines(header(), [], [])).toThrow(
      'chưa có hạng mục',
    );
  });
});

describe('einvoiceBuyer', () => {
  const customer = {
    name: 'Danh mục A',
    address: 'Địa chỉ danh mục',
    email: 'a@x.vn',
    taxCode: null,
    identityNumber: '0000',
    code: 'KH01',
  };

  it('khách cá nhân: tên trên phiếu, địa chỉ báo giá, CCCD, email danh mục', () => {
    expect(einvoiceBuyer(header(), CUSTOMER, customer)).toEqual({
      buyerName: 'Nguyễn Văn A',
      buyerLegalName: null,
      buyerTaxCode: null,
      buyerAddressLine: '12 Lê Lợi',
      buyerEmail: 'a@x.vn',
      buyerPhoneNumber: '0909',
      buyerIdNo: '079123456789',
      buyerCode: 'KH01',
    });
  });

  it('khách có MST: thành tên đơn vị, bỏ CCCD', () => {
    const b = einvoiceBuyer(
      header({}, { taxCode: '0312770607' }),
      CUSTOMER,
      null,
    );
    expect(b).toMatchObject({
      buyerName: null,
      buyerLegalName: 'Nguyễn Văn A',
      buyerTaxCode: '0312770607',
      buyerIdNo: null,
    });
  });

  it('bảo hiểm: bên thanh toán + MST + địa chỉ BH; thiếu tên thì 400', () => {
    expect(einvoiceBuyer(header(), INSURER, customer)).toMatchObject({
      buyerLegalName: 'Bảo hiểm PVI',
      buyerTaxCode: '0100110768',
      buyerAddressLine: 'Hà Nội',
    });
    expect(() =>
      einvoiceBuyer(header({ payerName: ' ' }), INSURER, null),
    ).toThrow('tên công ty bảo hiểm');
  });
});

describe('einvoiceBuyer – địa chỉ khi có MST', () => {
  it('bảo hiểm có MST mà thiếu địa chỉ: 400 trước khi gửi Viettel', () => {
    expect(() =>
      einvoiceBuyer(header({ insurerAddress: null }), INSURER, null),
    ).toThrow('Công ty bảo hiểm có mã số thuế nên phải có địa chỉ');
  });

  it('khách có MST mà thiếu địa chỉ: 400; không MST thì không bắt địa chỉ', () => {
    expect(() =>
      einvoiceBuyer(
        header({}, { taxCode: '0312770607', customerAddress: null }),
        CUSTOMER,
        null,
      ),
    ).toThrow('Khách hàng có mã số thuế');
    expect(
      einvoiceBuyer(header({}, { customerAddress: null }), CUSTOMER, null)
        .buyerAddressLine,
    ).toBeNull();
  });
});
