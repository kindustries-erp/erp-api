import { BadRequestException } from '@nestjs/common';
import type {
  EinvoiceDraftContent,
  SinvoiceLineInput,
} from '@/v2/core/engines/sinvoice';
import type {
  ManualEinvoiceDto,
  ManualEinvoiceLineDto,
} from '../dto/manual-einvoice.dto';

const text = (v: string | null | undefined) => v?.trim() || null;

/** Mã hiện trong danh sách và đầu mã giao dịch: `HDN-yyMMdd-xxxxxx`, cố định theo form. */
export function manualEinvoiceCode(documentId: string, vnDate: string): string {
  return `HDN-${vnDate.slice(2).replace(/-/g, '')}-${documentId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

function toLine(l: ManualEinvoiceLineDto): SinvoiceLineInput {
  const before = Math.round(l.quantity * l.unitPrice);
  if (before <= 0)
    throw new BadRequestException(
      `Dòng "${l.itemName}" có thành tiền dưới 1 đồng.`,
    );
  const taxRate = l.taxRate ?? null;
  return {
    itemCode: text(l.itemCode),
    itemName: l.itemName.trim(),
    unitName: text(l.unitName),
    quantity: l.quantity,
    amountBeforeTax: before,
    amountWithTax: before + Math.round((before * (taxRate ?? 0)) / 100),
    taxRate,
  };
}

/** Có MST thì xuất cho đơn vị (bắt buộc địa chỉ), không thì xuất cho cá nhân. */
export function buildManualEinvoiceContent(
  input: ManualEinvoiceDto,
): EinvoiceDraftContent {
  const b = input.buyer;
  const name = text(b.name);
  const taxCode = text(b.taxCode);
  const address = text(b.address);
  if (!name) throw new BadRequestException('Chưa nhập tên người mua.');
  if (taxCode && !address)
    throw new BadRequestException(
      'Người mua có mã số thuế thì phải nhập địa chỉ.',
    );
  return {
    buyer: {
      buyerName: taxCode ? null : name,
      buyerLegalName: taxCode ? name : null,
      buyerTaxCode: taxCode,
      buyerAddressLine: address,
      buyerEmail: text(b.email),
      buyerPhoneNumber: text(b.phone),
      buyerIdNo: taxCode ? null : text(b.idNumber),
      buyerCode: null,
    },
    noteLine: text(input.note),
    lines: input.lines.map(toLine),
    discountLine: null,
  };
}
