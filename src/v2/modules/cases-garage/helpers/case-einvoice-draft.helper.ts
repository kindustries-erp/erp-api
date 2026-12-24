import { BadRequestException } from '@nestjs/common';
import type { SinvoiceBuyerInput } from '@/v2/core/engines/sinvoice';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';
import { CaseStatus } from '../entities/case-garage.enums';
import type { CaseGarage } from '../entities/case-garage.entity';
import { resolveInsuranceSplitWithTax } from './case-native-quote.helper';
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
  | 'origin'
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
  | 'vatAmount'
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
  /** Thành tiền trước thuế, đã trừ chiết khấu dòng. */
  amountBeforeTax: number | string | null;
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

/** Phần bảo hiểm trả (có thuế); 0 khi không phải xe bảo hiểm. */
export const einvoiceInsurerAmount = (h: EinvoiceCaseHeader) =>
  h.quoteDetail?.isInsuranceVehicle ? n(h.insurerReceivableAmount) : 0;

/**
 * Số tiền có thuế của nháp theo người mua. Xe có phần bảo hiểm trả: bảo hiểm = phần BH trả, khách = phần
 * khách trả. Còn lại khách = tổng phiếu.
 */
export function einvoiceTargetAmount(
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
): number {
  const insurer = einvoiceInsurerAmount(h);
  if (role === EinvoiceBuyerRole.INSURER) return insurer;
  return insurer > 0 ? n(h.customerReceivableAmount) : n(h.totalAmountWithTax);
}

/**
 * Lý do cả phiếu chưa tạo được hóa đơn nháp, `null` là tạo được: chỉ cần chọn "Khách muốn xuất hóa đơn", ở
 * trạng thái nào cũng được trừ đã hủy. Xe bảo hiểm phải bật "Tính thuế phần BH/khách trả" (tắt thì tiền trên
 * phiếu không có thuế).
 */
export function einvoiceBlockedReason(h: EinvoiceCaseHeader): string | null {
  const q = h.quoteDetail;
  if (h.status === CaseStatus.CANCELLED)
    return 'Phiếu dịch vụ đã hủy nên không tạo được hóa đơn nháp.';
  if (q?.wantsInvoice !== true)
    return 'Phiếu chưa chọn "Khách muốn xuất hóa đơn" nên không tạo được hóa đơn nháp.';
  if (
    q.isInsuranceVehicle &&
    !resolveInsuranceSplitWithTax({
      insuranceSplitWithTax: q.insuranceSplitWithTax ?? null,
      wantsInvoice: true,
    })
  )
    return 'Phiếu đang tắt "Tính thuế phần BH/khách trả". Hãy bật lên rồi mới xuất hóa đơn.';
  return null;
}

/** Người mua tạo được nháp: phiếu không bị chặn và phần tiền của bên đó > 0. */
export function einvoiceAvailableRoles(
  h: EinvoiceCaseHeader,
): EinvoiceBuyerRole[] {
  if (einvoiceBlockedReason(h)) return [];
  return [EinvoiceBuyerRole.CUSTOMER, EinvoiceBuyerRole.INSURER].filter(
    (r) => einvoiceTargetAmount(h, r) > 0,
  );
}

export function assertEinvoiceRoleAllowed(
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
): void {
  const blocked = einvoiceBlockedReason(h);
  if (blocked) throw new BadRequestException(blocked);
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
