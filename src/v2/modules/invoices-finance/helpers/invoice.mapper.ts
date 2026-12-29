import {
  readLineOrigin,
  resolveInvoiceLineAmounts,
} from '@/v2/core/engines/einvoice-gdt';

import { isCountedTaxStatus } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { inferDiscountLineIds } from './discount-line.helper';
import type { InvoiceAmounts } from './invoice-netoff.helper';
import type { InvoiceListRow } from '../services/finance-invoice-query.service';
import { CreateInvoiceDto } from '../dto/create-invoice.dto';
import {
  InvoiceBranchDto,
  InvoiceItemResponseDto,
  InvoiceResponseDto,
} from '../dto/invoice-response.dto';

/** Chuyển entity sang response DTO. Hàm thuần, không gọi DB. `items` chỉ có khi truyền vào. */
export function toInvoiceResponse(
  entity: Invoice,
  items?: InvoiceItem[],
  branches: ReadonlyMap<string, InvoiceBranchDto> = new Map(),
): InvoiceResponseDto {
  const branchIds = entity.branchIds ?? [];
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    invoiceNo: entity.invoiceNo,
    invoiceNoNormalized: entity.invoiceNoNormalized ?? undefined,
    serialNo: entity.serialNo ?? undefined,
    invoiceDate: entity.invoiceDate,
    direction: entity.direction,
    status: entity.status ?? undefined,
    taxInvoiceStatus: entity.taxInvoiceStatus ?? undefined,
    taxProcessStatus: entity.taxProcessStatus ?? undefined,
    sellerName: entity.sellerName ?? undefined,
    sellerTaxCode: entity.sellerTaxCode ?? undefined,
    sellerAddress: entity.sellerAddress ?? undefined,
    sellerBank: entity.sellerBank ?? undefined,
    buyerName: entity.buyerName ?? undefined,
    buyerPersonalName: entity.buyerPersonalName ?? undefined,
    buyerTaxCode: entity.buyerTaxCode ?? undefined,
    buyerCccd: entity.buyerCccd ?? undefined,
    buyerAddress: entity.buyerAddress ?? undefined,
    description: entity.description ?? undefined,
    invoiceType: entity.invoiceType ?? undefined,
    invoiceCategory: entity.invoiceCategory ?? undefined,
    preVatAmount: toNumber(entity.preVatAmount),
    vatRate: toNumber(entity.vatRate),
    vatAmount: toNumber(entity.vatAmount),
    discountAmount: toNumber(entity.discountAmount),
    totalAmount: toNumber(entity.totalAmount),
    grossAmount:
      (toNumber(entity.preVatAmount) ?? 0) +
      (toNumber(entity.discountAmount) ?? 0),
    isCounted: isCountedTaxStatus(entity.taxInvoiceStatus),
    purchaseOrderId: entity.purchaseOrderId ?? undefined,
    salesOrderId: entity.salesOrderId ?? undefined,
    paymentDocumentNos: entity.paymentDocumentNos ?? undefined,
    notes: entity.notes ?? undefined,
    settlementOrder: entity.settlementOrder ?? undefined,
    licensePlate: entity.licensePlate ?? undefined,
    relatedInvoiceNo: entity.relatedInvoiceNo ?? undefined,
    relatedSerialNo: entity.relatedSerialNo ?? undefined,
    branchIds,
    branches: branchIds.flatMap((id) => {
      const b = branches.get(id);
      return b ? [{ id: b.id, code: b.code, name: b.name }] : [];
    }),
    categoryId: entity.categoryId ?? undefined,
    isValid: entity.isValid,
    postingStatus: entity.postingStatus,
    createdBy: entity.createdBy ?? undefined,
    pdfFileKey: entity.pdfFileKey ?? undefined,
    xmlFileKey: entity.xmlFileKey ?? undefined,
    pdfSource: entity.pdfSource ?? undefined,
    pdfError: entity.pdfError ?? undefined,
    providerCode: entity.providerCode ?? undefined,
    lookupUrl: entity.lookupUrl ?? undefined,
    lookupCode: entity.lookupCode ?? undefined,
    effectiveData: entity.effectiveData ?? undefined,
    items: items && toInvoiceItemResponses(items, entity.preVatAmount),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

const pickInvoiceAmounts = (row: InvoiceAmounts): InvoiceAmounts => ({
  adjustmentAmount: row.adjustmentAmount,
  adjustmentCount: row.adjustmentCount,
  effectiveAmount: row.effectiveAmount,
  netOffAmount: row.netOffAmount,
  remainingAmount: row.remainingAmount,
  overpaidAmount: row.overpaidAmount,
});

/** Một dòng trong danh sách: response đầy đủ cột hóa đơn kèm số đã cấn trừ và còn lại. */
export function toInvoiceListItem(
  row: InvoiceListRow,
  branches: ReadonlyMap<string, InvoiceBranchDto> = new Map(),
): InvoiceResponseDto {
  return {
    ...toInvoiceResponse(row, undefined, branches),
    ...pickInvoiceAmounts(row),
    attachmentCount: row.attachmentCount,
    pdfStatus: row.pdfStatus,
  };
}

/** Các dòng của một hóa đơn; dòng chiết khấu cũ chưa có loại dòng thì nhận ra theo tổng hóa đơn. */
export function toInvoiceItemResponses(
  items: InvoiceItem[],
  invoicePreVatAmount: string | null,
): InvoiceItemResponseDto[] {
  const rows = items.map(toInvoiceItemResponse);
  const discounts = inferDiscountLineIds(
    rows.map(({ id, description, preVatAmount, lineKind }) => ({
      id,
      description: description ?? null,
      preVatAmount,
      lineKind,
    })),
    toNumber(invoicePreVatAmount) ?? 0,
  );
  return rows.map((row) =>
    discounts.has(row.id) ? { ...row, lineKind: 'DISCOUNT' } : row,
  );
}

/**
 * Dòng lưu trước khi có thông tin nguồn số liệu (`computedFields` chưa có trong `extraData`)
 * thì số còn thiếu được tính khi đọc và đánh dấu; không ghi xuống DB.
 */
export function toInvoiceItemResponse(
  item: InvoiceItem,
): InvoiceItemResponseDto {
  const origin = readLineOrigin(item.extraData);
  const stored = {
    quantity: toNumber(item.quantity),
    unitPrice: toNumber(item.unitPrice),
    preVatAmount: Number(item.preVatAmount),
    vatRate: toNumber(item.vatRate),
    vatAmount: Number(item.vatAmount),
    discountAmount: Number(item.discountAmount),
    totalAmount: Number(item.totalAmount),
  };
  const amounts = origin
    ? { ...stored, ...origin }
    : resolveInvoiceLineAmounts(stored);
  return {
    id: item.id,
    lineNo: item.lineNo ?? undefined,
    extraData: item.extraData ?? {},
    invoiceSubcategory: item.invoiceSubcategory,
    description: item.description ?? undefined,
    unit: item.unit ?? undefined,
    itemCode: item.itemCode ?? undefined,
    quantity: stored.quantity,
    unitPrice: amounts.unitPrice ?? undefined,
    preVatAmount: stored.preVatAmount,
    vatRate: stored.vatRate,
    vatAmount: amounts.vatAmount,
    discountAmount: stored.discountAmount,
    totalAmount: amounts.totalAmount,
    computedFields: amounts.computedFields,
    lineKind: amounts.lineKind,
    vatRateLabel: amounts.vatRateLabel,
  };
}

/**
 * Chuyển dữ liệu DTO sang dạng ghi vào entity (chỉ cột của hóa đơn).
 * Chi nhánh, items và số hóa đơn chuẩn hóa do command service xử lý.
 * Bỏ các key `undefined` để cập nhật một phần không ghi đè giá trị cũ.
 */
export function toInvoiceEntityFields(
  dto: Partial<CreateInvoiceDto>,
): Partial<Invoice> {
  return omitUndefined<Partial<Invoice>>({
    invoiceNo: dto.invoiceNo,
    serialNo: dto.serialNo,
    invoiceDate: dto.invoiceDate,
    direction: dto.direction,
    status: dto.status,
    taxInvoiceStatus: dto.taxInvoiceStatus,
    taxProcessStatus: dto.taxProcessStatus,
    isValid: dto.isValid,
    categoryId: dto.categoryId,
    sellerName: dto.sellerName,
    sellerTaxCode: dto.sellerTaxCode,
    sellerAddress: dto.sellerAddress,
    sellerBank: dto.sellerBank,
    buyerName: dto.buyerName,
    buyerPersonalName: dto.buyerPersonalName,
    buyerTaxCode: dto.buyerTaxCode,
    buyerCccd: dto.buyerCccd,
    buyerAddress: dto.buyerAddress,
    description: dto.description,
    invoiceType: dto.invoiceType,
    invoiceCategory: dto.invoiceCategory,
    preVatAmount: toDecimalString(dto.preVatAmount),
    vatRate: toDecimalString(dto.vatRate),
    vatAmount: toDecimalString(dto.vatAmount),
    discountAmount: toDecimalString(dto.discountAmount),
    totalAmount: toDecimalString(dto.totalAmount),
    purchaseOrderId: dto.purchaseOrderId,
    salesOrderId: dto.salesOrderId,
    paymentDocumentNos: dto.paymentDocumentNos,
    notes: dto.notes,
    settlementOrder: dto.settlementOrder,
    licensePlate: dto.licensePlate,
    relatedInvoiceNo: dto.relatedInvoiceNo,
    relatedSerialNo: dto.relatedSerialNo,
  });
}

function toNumber(
  value: string | number | null | undefined,
): number | undefined {
  return value == null ? undefined : Number(value);
}

function toDecimalString(value: number | undefined): string | undefined {
  return value === undefined ? undefined : String(value);
}

function omitUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}
