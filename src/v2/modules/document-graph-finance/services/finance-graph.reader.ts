import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  EMPTY_EXPANSION,
  type GraphExpansion,
  type GraphNode,
} from '@/v2/core/engines/document-graph';

import {
  caseInvoiceEdge,
  caseManualEdge,
  caseTransactionEdge,
  toCaseNode,
  toInvoiceNode,
  toManualNode,
  toTransactionNode,
} from '../helpers/finance-graph.mapper';
import {
  type CaseGraphRow,
  GRAPH_CASE_INVOICE_IDS_SQL,
  GRAPH_CASE_SQL,
} from '../helpers/garage-graph.sql';
import {
  type CaseSettlementDetail,
  readCaseSettlements,
} from '@/v2/modules/cases-garage/helpers/case-settlement-detail.sql';
import { FinanceDocumentReader } from './finance-document.reader';

/** Loại chứng từ làm gốc được của sơ đồ. */
export type FinanceGraphRootType = 'GARAGE_CASE' | 'INVOICE' | 'BANK_TXN';

/**
 * Bộ đọc sơ đồ chứng từ liên kết của phiếu dịch vụ, hóa đơn và dòng tiền, chỉ đọc bảng V2. Thu chi của
 * phiếu lấy từ `readCaseSettlements` nên luôn khớp danh sách thu chi. Người gọi phải kiểm quyền xem
 * chứng từ gốc trước.
 */
@Injectable()
export class FinanceGraphReader {
  constructor(
    private readonly dataSource: DataSource,
    private readonly finance: FinanceDocumentReader,
  ) {}

  async root(
    docType: FinanceGraphRootType,
    id: string,
  ): Promise<GraphNode | null> {
    if (docType === 'INVOICE') {
      const [invoice] = await this.finance.invoices([id]);
      return invoice ? toInvoiceNode(invoice) : null;
    }
    if (docType === 'BANK_TXN') {
      const [transaction] = await this.finance.transactions([id]);
      return transaction ? toTransactionNode(transaction) : null;
    }
    const rows: CaseGraphRow[] = await this.dataSource.query(GRAPH_CASE_SQL, [
      id,
    ]);
    return rows[0] ? toCaseNode(rows[0]) : null;
  }

  expand(node: GraphNode): Promise<GraphExpansion> {
    if (node.docType === 'GARAGE_CASE') return this.expandCase(node.id);
    if (node.docType === 'INVOICE') return this.finance.expandInvoice(node);
    // Khoản thu chi ngoài hệ thống (`manual-…`) không có dòng tiền để đọc tiếp.
    if (node.docType === 'BANK_TXN' && !node.metadata?.isOffSystem) {
      return this.finance.expandTransaction(node);
    }
    return Promise.resolve(EMPTY_EXPANSION);
  }

  private async expandCase(caseId: string): Promise<GraphExpansion> {
    const [invoiceIds, settlements]: [
      { id: string }[],
      CaseSettlementDetail[],
    ] = await Promise.all([
      this.dataSource.query(GRAPH_CASE_INVOICE_IDS_SQL, [caseId]),
      readCaseSettlements(this.dataSource, caseId),
    ]);
    const ids = invoiceIds.map((row) => row.id);
    const [invoices, pairs, transactions] = await Promise.all([
      this.finance.invoices(ids),
      this.finance.invoicePairs(ids),
      this.finance.transactions(
        settlements.flatMap((s) => s.bankTransactionId ?? []),
      ),
    ]);

    const viaInvoice = new Set(
      pairs.filter((p) => p.amount !== null).map((p) => p.transactionId),
    );
    const known = new Set(transactions.map((t) => t.id));
    const linesOf = (id: string) =>
      settlements.filter((s) => s.bankTransactionId === id);
    const sumOf = (id: string) =>
      linesOf(id).reduce((sum, s) => sum + s.amount, 0);
    // Dòng tiền đã xóa thì khoản thu chi vẫn hiện như khoản ghi tay.
    const manual = settlements.filter(
      (s) => !s.bankTransactionId || !known.has(s.bankTransactionId),
    );
    return {
      nodes: [
        ...invoices.map((row) => toInvoiceNode(row)),
        // Dòng sao kê không ghi tên đối tác thì lấy tên trên phiếu thu chi.
        ...transactions.map(toTransactionNode).map((node) => ({
          ...node,
          netOffAmount: sumOf(node.id),
          partnerName:
            node.partnerName ??
            linesOf(node.id).find((s) => s.partnerName)?.partnerName ??
            null,
        })),
        ...manual.map(toManualNode),
      ],
      edges: [
        ...invoices.map((row) => caseInvoiceEdge(caseId, row)),
        ...transactions.map((row) =>
          caseTransactionEdge(
            caseId,
            row.id,
            sumOf(row.id),
            linesOf(row.id).some((s) => s.settlementType === 'RECEIPT'),
            viaInvoice.has(row.id),
          ),
        ),
        ...manual.map((row) => caseManualEdge(caseId, row)),
      ],
    };
  }
}
