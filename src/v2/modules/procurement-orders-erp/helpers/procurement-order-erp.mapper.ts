import { toProcurementOrderResponse } from '@/v2/core/data/procurement-orders/helpers/procurement-order.mapper';
import type { ApprovalEmailLookup } from '@/v2/core/engines/approval/helpers/approval-summary.mapper';
import type { ProcurementOrderErpResponseDto } from '../dto/procurement-order-detail-response.dto';
import type { ProcurementOrder } from '../entities/procurement-order.entity';
import type { ProcurementOrderAcceptance } from '../entities/procurement-order-acceptance.entity';
import type { ProcurementOrderLine } from '../entities/procurement-order-line.entity';

/** Chuyển entity đơn mua chung sang response DTO. Không trả entity ra ngoài. */
export function toErpProcurementOrderResponse(
  header: ProcurementOrder,
  lines: ProcurementOrderLine[] = [],
  acceptances: ProcurementOrderAcceptance[] = [],
  emailOf: ApprovalEmailLookup = () => null,
): ProcurementOrderErpResponseDto {
  const base = toProcurementOrderResponse(header, lines, emailOf);
  const lineOf = new Map(lines.map((l) => [l.id, l]));
  return {
    ...base,
    branchId: header.branchId,
    branchName: header.branchName,
    paymentStatus: header.paymentStatus,
    supplierInvoiceNo: header.supplierInvoiceNo,
    supplierInvoiceId: header.supplierInvoiceId,
    issuedAt: header.issuedAt,
    lines: base.lines.map((line) => ({
      ...line,
      assetClass: lineOf.get(line.id)?.assetClass ?? null,
      assetCategoryId: lineOf.get(line.id)?.assetCategoryId ?? null,
    })),
    acceptances: acceptances.map((a) => ({
      id: a.id,
      orderLineId: a.orderLineId,
      qty: Number(a.qty),
      amount: a.amount == null ? null : Number(a.amount),
      invoiceStatus: a.invoiceStatus,
      acceptedAt: a.acceptedAt,
      note: a.note,
      isVoided: a.isVoided,
    })),
  };
}
