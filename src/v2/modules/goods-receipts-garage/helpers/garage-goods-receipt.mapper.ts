import { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';
import { GarageGoodsReceiptLine } from '../entities/garage-goods-receipt-line.entity';
import { CreateGarageGoodsReceiptDto } from '../dto/create-garage-goods-receipt.dto';
import {
  GarageGoodsReceiptResponseDto,
  GarageGoodsReceiptLineResponseDto,
} from '../dto/garage-goods-receipt-response.dto';
import type { GarageReceiptOrderSummary } from '../services/garage-goods-receipt-query.service';
import type { ReceiptLineInvoiceInfo } from '@/v2/modules/goods-receipt-invoices-garage/helpers/receipt-invoice-states.reader';
import { receiptInvoiceStatus } from '@/v2/modules/goods-receipt-invoices-garage/helpers/receipt-invoice-status';

export function toGarageGoodsReceiptLineResponse(
  line: GarageGoodsReceiptLine,
): GarageGoodsReceiptLineResponseDto {
  return {
    id: line.id,
    extraData: line.extraData ?? {},
    lineNo: line.lineNo,
    itemCode: line.itemCode ?? undefined,
    itemName: line.itemName,
    unit: line.unit,
    qtyReceived: Number(line.qtyReceived || 0),
    unitCost: Number(line.unitCost || 0),
    amount: Number(line.amount || 0),
    notes: line.notes ?? undefined,
    procurementOrderLineId: line.procurementOrderLineId ?? undefined,
    hasInvoice: line.hasInvoice ?? true,
    createdAt: line.createdAt,
  };
}

/** Chuyển entity sang response DTO. Hàm thuần, không gọi DB. */
export function toGarageGoodsReceiptResponse(
  entity: GarageGoodsReceipt,
  order?: GarageReceiptOrderSummary,
): GarageGoodsReceiptResponseDto {
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    receiptNo: entity.receiptNo,
    receiptDate: entity.receiptDate,
    supplierId: entity.supplierId ?? undefined,
    supplierName: entity.supplierName ?? undefined,
    branchId: entity.branchId ?? undefined,
    branchName: entity.branchName ?? undefined,
    warehouseId: entity.warehouseId ?? null,
    totalAmount:
      entity.totalAmount == null ? undefined : Number(entity.totalAmount),
    status: entity.status,
    paymentStatus: entity.paymentStatus,
    garageProcurementOrderId: entity.garageProcurementOrderId ?? undefined,
    garageProcurementOrderNo: order?.orderNo,
    orderTotalAmount: order?.totalAmount,
    orderGoodsAmount: order?.goodsAmount,
    orderReceivedAmount: order?.receivedAmount,
    orderSupplierPicked: order?.supplierPicked,
    remarks: entity.remarks ?? undefined,
    lines: entity.lines?.map(toGarageGoodsReceiptLineResponse),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

/** Gắn trạng thái hóa đơn vào phiếu và từng dòng. Phiếu không có dòng thì `invoiceStatus` null. */
export function withInvoiceStates(
  response: GarageGoodsReceiptResponseDto,
  states: ReceiptLineInvoiceInfo[] = [],
): GarageGoodsReceiptResponseDto {
  const byLine = new Map(states.map((state) => [state.lineId, state]));
  return {
    ...response,
    invoiceStatus: receiptInvoiceStatus(states.map((s) => s.invoiceStatus)),
    lines: response.lines?.map((line) => {
      const state = byLine.get(line.id);
      if (!state) return line;
      const { invoiceStatus, matchedQty, noInvoiceQty } = state;
      return {
        ...line,
        invoiceStatus,
        matchedQty,
        noInvoiceQty,
        matchedInvoices: state.matchedInvoices.map((invoice) => ({
          id: invoice.id,
          invoiceId: invoice.invoiceId,
          invoiceNo: invoice.invoiceNo,
          invoiceDate: invoice.invoiceDate,
          sellerName: invoice.sellerName,
          qty: invoice.qty,
          unitPrice: invoice.unitPrice,
          matchedBy: invoice.matchedBy,
        })),
      };
    }),
  };
}

/**
 * Chuyển dữ liệu DTO sang dạng ghi vào entity.
 * Bỏ các key `undefined` để cập nhật một phần không ghi đè giá trị cũ.
 */
export function toGarageGoodsReceiptEntityFields(
  dto: Partial<CreateGarageGoodsReceiptDto>,
): Partial<GarageGoodsReceipt> {
  return omitUndefined<Partial<GarageGoodsReceipt>>({
    receiptNo: dto.receiptNo,
    receiptDate:
      dto.receiptDate === undefined ? undefined : new Date(dto.receiptDate),
    supplierId: dto.supplierId,
    supplierName: dto.supplierName,
    branchId: dto.branchId,
    branchName: dto.branchName,
    warehouseId: dto.warehouseId,
    totalAmount:
      dto.totalAmount === undefined ? undefined : String(dto.totalAmount),
    status: dto.status,
    paymentStatus: dto.paymentStatus,
    garageProcurementOrderId: dto.garageProcurementOrderId,
    remarks: dto.remarks,
  });
}

function omitUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}
