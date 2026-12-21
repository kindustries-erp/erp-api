import { BadRequestException } from '@nestjs/common';
import {
  allocateToTotal,
  type SinvoiceBuyerInput,
  type SinvoiceLineInput,
  type SinvoiceLookupItem,
} from '@/v2/core/engines/sinvoice';
import { EinvoiceBuyerRole } from '../entities/case-einvoice-draft-garage.entity';
import { CaseStatus } from '../entities/case-garage.enums';
import type { CaseGarage } from '../entities/case-garage.entity';
import {
  summarizeInvoiceLines,
  invoiceMismatchMessage,
} from './case-invoice-lines.helper';

const n = (v: number | string | null | undefined) =>
  v == null || v === '' ? 0 : Number(v);
const text = (v: string | null | undefined) => v?.trim() || null;

export type EinvoiceCaseHeader = Pick<
  CaseGarage,
  | 'caseCode'
  | 'status'
  | 'licensePlate'
  | 'customerName'
  | 'voucherCustomerName'
  | 'customerPhone'
  | 'customerIdentityNumber'
  | 'payerName'
  | 'insurerTaxCode'
  | 'insurerAddress'
  | 'totalAmountWithTax'
  | 'customerReceivableAmount'
  | 'insurerReceivableAmount'
  | 'separateInvoiceLines'
  | 'quoteDetail'
>;

/** Dòng nguồn (dòng thực làm hoặc dòng xuất hóa đơn riêng) đủ để dựng dòng hóa đơn. */
export interface EinvoiceSourceLine {
  lineNumber: number;
  description: string | null;
  productCode: string | null;
  productName: string | null;
  unitName: string | null;
  quantity: number | string | null;
  taxRate: number | string | null;
  amountWithTax: number | string | null;
}

export interface EinvoiceCustomerInfo {
  name: string | null;
  address: string | null;
  email: string | null;
  taxCode: string | null;
  identityNumber: string | null;
  code: string | null;
}

const insurerAmount = (h: EinvoiceCaseHeader) =>
  h.quoteDetail?.isInsuranceVehicle ? n(h.insurerReceivableAmount) : 0;

/**
 * Số tiền có thuế của nháp theo người mua. Xe có phần bảo hiểm trả: bảo hiểm = phần BH trả, khách = phần
 * khách trả. Còn lại khách = tổng phiếu.
 */
export function einvoiceTargetAmount(
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
): number {
  const insurer = insurerAmount(h);
  if (role === EinvoiceBuyerRole.INSURER) return insurer;
  return insurer > 0 ? n(h.customerReceivableAmount) : n(h.totalAmountWithTax);
}

/** Phiếu tạo được hóa đơn nháp: đã kết thúc và chọn "Khách muốn xuất hóa đơn". */
export const einvoiceCaseEligible = (h: EinvoiceCaseHeader): boolean =>
  h.status === CaseStatus.COMPLETED && h.quoteDetail?.wantsInvoice === true;

/** Người mua tạo được nháp: phiếu đã kết thúc, chọn "Khách muốn xuất hóa đơn" và phần tiền của bên đó > 0. */
export function einvoiceAvailableRoles(
  h: EinvoiceCaseHeader,
): EinvoiceBuyerRole[] {
  if (!einvoiceCaseEligible(h)) return [];
  return [EinvoiceBuyerRole.CUSTOMER, EinvoiceBuyerRole.INSURER].filter(
    (r) => einvoiceTargetAmount(h, r) > 0,
  );
}

export function assertEinvoiceRoleAllowed(
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
): void {
  if (h.status !== CaseStatus.COMPLETED)
    throw new BadRequestException(
      'Chỉ tạo hóa đơn nháp cho phiếu dịch vụ đã kết thúc.',
    );
  if (h.quoteDetail?.wantsInvoice !== true)
    throw new BadRequestException(
      'Phiếu chưa chọn "Khách muốn xuất hóa đơn" nên không tạo được hóa đơn nháp.',
    );
  if (einvoiceTargetAmount(h, role) <= 0)
    throw new BadRequestException(
      role === EinvoiceBuyerRole.INSURER
        ? 'Phiếu không có phần bảo hiểm trả nên không tạo được hóa đơn cho bảo hiểm.'
        : 'Phần khách trả bằng 0 nên không tạo được hóa đơn cho khách hàng.',
    );
}

/**
 * Bộ dòng dùng cho hóa đơn: bật "xuất hóa đơn theo hạng mục riêng" thì lấy dòng xuất hóa đơn (phải khớp
 * tổng phiếu, lệch là 400 để không âm thầm dùng dòng thực làm); không bật thì lấy dòng thực làm.
 */
export function pickEinvoiceSourceLines(
  h: EinvoiceCaseHeader,
  invoiceLines: ReadonlyArray<EinvoiceSourceLine>,
  actualLines: ReadonlyArray<EinvoiceSourceLine>,
): ReadonlyArray<EinvoiceSourceLine> {
  if (h.separateInvoiceLines === true) {
    if (!invoiceLines.length)
      throw new BadRequestException(
        'Phiếu bật xuất hóa đơn theo hạng mục riêng nhưng chưa có dòng hóa đơn.',
      );
    const summary = summarizeInvoiceLines(
      true,
      invoiceLines,
      h.totalAmountWithTax,
    );
    if (!summary.matched)
      throw new BadRequestException(
        `Không tạo được hóa đơn nháp: ${invoiceMismatchMessage(summary)}`,
      );
    return invoiceLines;
  }
  if (!actualLines.length)
    throw new BadRequestException('Phiếu chưa có hạng mục để xuất hóa đơn.');
  return actualLines;
}

/**
 * Chia số tiền của người mua cho các dòng theo tỷ lệ thành tiền có thuế; chiết khấu dòng và chiết khấu
 * cả phiếu nằm sẵn trong tỷ lệ này nên được trừ thẳng vào đơn giá.
 */
export function toEinvoiceLines(
  source: ReadonlyArray<EinvoiceSourceLine>,
  targetWithTax: number,
): SinvoiceLineInput[] {
  const lines = [...source].sort((a, b) => a.lineNumber - b.lineNumber);
  const qty = (l: EinvoiceSourceLine) =>
    n(l.quantity) > 0 ? n(l.quantity) : 1;
  const rate = (l: EinvoiceSourceLine) =>
    l.taxRate == null || l.taxRate === '' ? null : n(l.taxRate);
  const amounts = allocateToTotal(
    lines.map((l) => ({
      weight: n(l.amountWithTax),
      taxRate: rate(l),
      quantity: qty(l),
    })),
    targetWithTax,
  );
  return lines.map((l, i) => ({
    itemCode: text(l.productCode),
    itemName: text(l.productName) ?? text(l.description) ?? `Hạng mục ${i + 1}`,
    unitName: text(l.unitName),
    quantity: qty(l),
    amountBeforeTax: amounts[i].amountBeforeTax,
    amountWithTax: amounts[i].amountWithTax,
    taxRate: rate(l),
  }));
}

/** Viettel từ chối (`BUYER_ADDRESS_REQUIRED_WHEN_TAXCODE`) khi có MST người mua mà thiếu địa chỉ. */
function assertAddressWithTaxCode(
  b: SinvoiceBuyerInput,
  who: string,
): SinvoiceBuyerInput {
  if (b.buyerTaxCode && !b.buyerAddressLine)
    throw new BadRequestException(
      `${who} có mã số thuế nên phải có địa chỉ để xuất hóa đơn.`,
    );
  return b;
}

/** Người mua: khách lấy tên trên phiếu, địa chỉ/MST báo giá rồi danh mục khách; bảo hiểm lấy bên thanh toán. */
export function einvoiceBuyer(
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
  customer: EinvoiceCustomerInfo | null,
): SinvoiceBuyerInput {
  return role === EinvoiceBuyerRole.INSURER
    ? assertAddressWithTaxCode(insurerBuyer(h), 'Công ty bảo hiểm')
    : assertAddressWithTaxCode(customerBuyer(h, customer), 'Khách hàng');
}

function insurerBuyer(h: EinvoiceCaseHeader): SinvoiceBuyerInput {
  {
    const name = text(h.payerName);
    if (!name)
      throw new BadRequestException(
        'Phiếu chưa có tên công ty bảo hiểm (bên thanh toán).',
      );
    return {
      buyerName: null,
      buyerLegalName: name,
      buyerTaxCode: text(h.insurerTaxCode),
      buyerAddressLine: text(h.insurerAddress),
      buyerEmail: null,
      buyerPhoneNumber: null,
      buyerIdNo: null,
      buyerCode: null,
    };
  }
}

function customerBuyer(
  h: EinvoiceCaseHeader,
  customer: EinvoiceCustomerInfo | null,
): SinvoiceBuyerInput {
  const name =
    text(h.voucherCustomerName) ?? text(h.customerName) ?? text(customer?.name);
  const taxCode = text(h.quoteDetail?.taxCode) ?? text(customer?.taxCode);
  if (!name) throw new BadRequestException('Phiếu chưa có tên khách hàng.');
  return {
    buyerName: taxCode ? null : name,
    buyerLegalName: taxCode ? name : null,
    buyerTaxCode: taxCode,
    buyerAddressLine:
      text(h.quoteDetail?.customerAddress) ?? text(customer?.address),
    buyerEmail: text(customer?.email),
    buyerPhoneNumber:
      text(h.customerPhone) ?? text(h.quoteDetail?.customerPhone),
    buyerIdNo: taxCode
      ? null
      : (text(h.customerIdentityNumber) ?? text(customer?.identityNumber)),
    buyerCode: text(customer?.code),
  };
}

export function einvoiceNote(h: EinvoiceCaseHeader): string {
  const plate = text(h.licensePlate);
  return `Phiếu dịch vụ ${h.caseCode}${plate ? `, biển số ${plate}` : ''}`;
}

/**
 * Mã giao dịch gửi Viettel (≤ 36 ký tự, ≥ 10): mã phiếu + vai trò + lần thử + đuôi ngẫu nhiên, vì Viettel
 * không cho dùng lại mã và nhiều DB (staging, production) có thể cùng một tài khoản SInvoice.
 */
export function einvoiceTransactionUuid(
  caseCode: string,
  role: EinvoiceBuyerRole,
  attempt: number,
  random: string,
): string {
  const tail = `-${role === EinvoiceBuyerRole.INSURER ? 'BH' : 'KH'}${attempt}-${random
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 6)}`;
  const head = caseCode
    .replace(/[^a-zA-Z0-9-]/g, '')
    .slice(0, 36 - tail.length);
  return `${head}${tail}`.padEnd(10, '0');
}

export type EinvoiceLookupState =
  | { kind: 'MISSING' }
  | { kind: 'DRAFT' }
  | {
      kind: 'ISSUED';
      invoiceNo: string;
      reservationCode: string | null;
      issuedAt: Date | null;
    };

/**
 * Đọc kết quả tra theo mã giao dịch. Rỗng = nháp không còn trên SInvoice (đã xóa). Nháp có `status` chứa
 * "nháp" và `invoiceNo` chỉ là ký hiệu; đã phát hành thì `invoiceNo` = ký hiệu + số.
 */
export function readEinvoiceLookup(
  items: ReadonlyArray<SinvoiceLookupItem>,
  invoiceSeries: string,
): EinvoiceLookupState {
  const it = items[0];
  if (!it) return { kind: 'MISSING' };
  const no = text(it.invoiceNo);
  const isDraft = /nháp/i.test(it.status ?? '');
  if (isDraft || !no || no === invoiceSeries) return { kind: 'DRAFT' };
  return {
    kind: 'ISSUED',
    invoiceNo: no,
    reservationCode: text(it.reservationCode),
    issuedAt: it.issueDate ? new Date(it.issueDate) : null,
  };
}
