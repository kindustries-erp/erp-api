import type { EntityManager } from 'typeorm';
import type { CaseInvoiceLineResponse } from '../dto/case-invoice-line.dto';
import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseInvoiceLineGarage } from '../entities/case-invoice-line-garage.entity';
import {
  summarizeInvoiceLines,
  type InvoiceLinesSummary,
} from './case-invoice-lines.helper';

const num = (v: string | null) => (v == null ? null : Number(v));

/** Dòng xuất hóa đơn còn hiệu lực của phiếu, theo số dòng. */
export function findActiveInvoiceLines(
  m: EntityManager,
  caseId: string,
): Promise<CaseInvoiceLineGarage[]> {
  return m.find(CaseInvoiceLineGarage, {
    where: { caseId, isDeleted: false },
    order: { lineNumber: 'ASC', createdAt: 'ASC' },
  });
}

export function toInvoiceLineResponse(
  l: CaseInvoiceLineGarage,
): CaseInvoiceLineResponse {
  return {
    id: l.id,
    lineNumber: l.lineNumber,
    description: l.description,
    productCode: l.productCode,
    productName: l.productName,
    productTypeCode: l.productTypeCode,
    unitName: l.unitName,
    quantity: num(l.quantity),
    unitPrice: num(l.unitPrice),
    lineDiscountAmount: num(l.lineDiscountAmount),
    taxRate: num(l.taxRate),
    amountBeforeTax: Number(l.amountBeforeTax),
    amountWithTax: Number(l.amountWithTax),
    sourceLineId: l.sourceLineId,
  };
}

/** Tổng dòng hóa đơn so với tổng phiếu. Chế độ tắt thì không đọc dòng. */
export async function loadInvoiceLinesSummary(
  m: EntityManager,
  header: Pick<
    CaseGarage,
    'id' | 'separateInvoiceLines' | 'totalAmountWithTax'
  >,
): Promise<InvoiceLinesSummary> {
  const enabled = header.separateInvoiceLines === true;
  const lines = enabled ? await findActiveInvoiceLines(m, header.id) : [];
  return summarizeInvoiceLines(enabled, lines, header.totalAmountWithTax);
}
