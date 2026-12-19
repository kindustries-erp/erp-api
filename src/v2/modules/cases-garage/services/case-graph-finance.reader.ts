import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type {
  GraphEdge,
  GraphExpansion,
  GraphNode,
} from '@/v2/core/engines/document-graph';
import { InvoiceRelationQueryService } from '@/v2/modules/invoices-finance/services/invoice-relation-query.service';

import {
  GRAPH_INVOICE_CASES_SQL,
  GRAPH_TRANSACTION_CASES_SQL,
  type CaseGraphRow,
  type TransactionCaseRow,
} from '../helpers/case-graph.sql';
import {
  GRAPH_INVOICE_TRANSACTIONS_SQL,
  GRAPH_INVOICES_SQL,
  GRAPH_JOURNALS_SQL,
  GRAPH_TRANSACTION_INVOICES_SQL,
  GRAPH_TRANSACTIONS_SQL,
  type GraphInvoiceRow,
  type GraphJournalRow,
  type GraphPairRow,
  type GraphTransactionRow,
} from '../helpers/case-graph-finance.sql';
import {
  caseInvoiceEdge,
  caseTransactionEdge,
  invoiceRelationEdge,
  invoiceTransactionEdge,
  journalEdge,
  toCaseNode,
  toInvoiceNode,
  toJournalNode,
  toTransactionNode,
} from '../helpers/case-graph.mapper';

const pairAmount = (pair: GraphPairRow) =>
  pair.amount === null ? null : Number(pair.amount) || 0;

/** Đọc hóa đơn và dòng tiền V2 cho sơ đồ chứng từ liên kết của phiếu dịch vụ. */
@Injectable()
export class CaseGraphFinanceReader {
  constructor(
    private readonly dataSource: DataSource,
    private readonly relations: InvoiceRelationQueryService,
  ) {}

  invoices(ids: string[]): Promise<GraphInvoiceRow[]> {
    return this.byIds(GRAPH_INVOICES_SQL, ids);
  }

  transactions(ids: string[]): Promise<GraphTransactionRow[]> {
    return this.byIds(GRAPH_TRANSACTIONS_SQL, ids);
  }

  invoicePairs(invoiceIds: string[]): Promise<GraphPairRow[]> {
    return this.byIds(GRAPH_INVOICE_TRANSACTIONS_SQL, invoiceIds);
  }

  async expandInvoice(node: GraphNode): Promise<GraphExpansion> {
    const [[invoice], pairs, cases, journals] = await Promise.all([
      this.invoices([node.id]),
      this.invoicePairs([node.id]),
      this.query<CaseGraphRow>(GRAPH_INVOICE_CASES_SQL, [node.id]),
      this.journals(node, ['INVOICE'], 'Bút toán sổ cái'),
    ]);
    if (!invoice) return { nodes: [], edges: [] };
    const [transactions, related] = await Promise.all([
      this.transactions(pairs.map((p) => p.transactionId)),
      this.relatedInvoices(invoice),
    ]);
    return {
      nodes: [
        ...transactions.map(toTransactionNode),
        ...cases.map(toCaseNode),
        ...related.nodes,
        ...journals.nodes,
      ],
      edges: [
        ...pairs.map((p) =>
          invoiceTransactionEdge(node.id, p.transactionId, pairAmount(p)),
        ),
        ...cases.map((row) => caseInvoiceEdge(row.id, invoice)),
        ...related.edges,
        ...journals.edges,
      ],
    };
  }

  async expandTransaction(node: GraphNode): Promise<GraphExpansion> {
    const [pairs, cases, journals] = await Promise.all([
      this.byIds<GraphPairRow>(GRAPH_TRANSACTION_INVOICES_SQL, [node.id]),
      this.query<TransactionCaseRow>(GRAPH_TRANSACTION_CASES_SQL, [node.id]),
      this.journals(node, ['BANK', 'CASH'], 'Bút toán dòng tiền'),
    ]);
    const invoices = await this.invoices(pairs.map((p) => p.invoiceId));
    return {
      nodes: [
        ...invoices.map((row) => toInvoiceNode(row)),
        ...cases.map(toCaseNode),
        ...journals.nodes,
      ],
      edges: [
        ...pairs.map((p) =>
          invoiceTransactionEdge(p.invoiceId, node.id, pairAmount(p)),
        ),
        ...cases.map((row) =>
          caseTransactionEdge(
            row.id,
            node.id,
            Number(row.amount) || 0,
            row.isReceipt,
          ),
        ),
        ...journals.edges,
      ],
    };
  }

  /** Hóa đơn gốc, và hóa đơn điều chỉnh hoặc thay thế hóa đơn này. */
  private async relatedInvoices(
    invoice: GraphInvoiceRow,
  ): Promise<GraphExpansion> {
    const found = await this.relations.findFor([
      {
        id: invoice.id,
        direction: invoice.direction,
        invoiceNo: invoice.invoice_no,
        serialNo: invoice.serial_no,
        sellerTaxCode: invoice.seller_tax_code,
        totalAmount: invoice.total_amount,
        taxInvoiceStatus: invoice.tax_invoice_status,
        relatedInvoiceNo: invoice.related_invoice_no,
        relatedSerialNo: invoice.related_serial_no,
      },
    ]);
    const prefix = new Map<string, string>();
    const edges: GraphEdge[] = [];
    for (const { id, role } of found.get(invoice.id)?.relations ?? []) {
      if (!id) continue;
      const type =
        role === 'ADJUSTS' || role === 'ADJUSTED_BY' ? 'ADJUSTS' : 'REPLACES';
      const isOriginal = role === 'ADJUSTS' || role === 'REPLACES';
      prefix.set(
        id,
        isOriginal
          ? 'HĐ gốc'
          : type === 'ADJUSTS'
            ? 'HĐ điều chỉnh'
            : 'HĐ thay thế',
      );
      edges.push(
        isOriginal
          ? invoiceRelationEdge(invoice.id, id, type)
          : invoiceRelationEdge(id, invoice.id, type),
      );
    }
    const rows = await this.invoices([...prefix.keys()]);
    return {
      nodes: rows.map((row) => toInvoiceNode(row, prefix.get(row.id))),
      edges,
    };
  }

  private async journals(
    node: GraphNode,
    sourceTypes: string[],
    kind: string,
  ): Promise<GraphExpansion> {
    const rows = await this.query<GraphJournalRow>(GRAPH_JOURNALS_SQL, [
      sourceTypes,
      node.id,
    ]);
    return {
      nodes: rows.map((row) => toJournalNode(row, kind)),
      edges: rows.map((row) => journalEdge(node, row.id)),
    };
  }

  private byIds<T>(sql: string, ids: string[]): Promise<T[]> {
    return ids.length
      ? this.query<T>(sql, [[...new Set(ids)]])
      : Promise.resolve([]);
  }

  private query<T>(sql: string, params: unknown[]): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }
}
