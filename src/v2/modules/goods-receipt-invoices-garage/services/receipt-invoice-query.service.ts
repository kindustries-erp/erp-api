import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';
import type {
  MatchedReceiptDto,
  MatchedReceiptListDto,
  OpenOrderLineDto,
  PendingReceiptLineListDto,
  QueryPendingReceiptLinesDto,
  QueryReceiptInvoiceCandidatesDto,
  ReceiptInvoiceCandidateDto,
  ReceiptInvoiceCandidatesDto,
} from '../dto/goods-receipt-invoice.dto';
import {
  type OpenInvoiceLine,
  type OpenReceiptLine,
  priceDiffRatio,
} from '../helpers/receipt-invoice-match.planner';
import {
  invoiceLinesSql,
  MATCHES_OF_INVOICE_ITEM_SQL,
  OPEN_ORDER_LINES_SQL,
  PAIRS_OF_LINE_SQL,
  receiptLinesSql,
} from '../helpers/receipt-invoice.sql';

const CANDIDATE_LIMIT = 50;
const PENDING_ORDER = 'p."receiptDate", p."receiptNo", p."lineNo", p."lineId"';

type InvoiceLineView = OpenInvoiceLine & {
  invoiceNo: string;
  invoiceDate: string;
  supplierName: string | null;
  itemName: string | null;
  unit: string | null;
};
type ReceiptLineView = OpenReceiptLine & {
  receiptNo: string;
  receiptDate: string;
  supplierName: string | null;
  branchName: string | null;
  orderNo: string | null;
  itemName: string;
  unit: string | null;
};

interface MatchedPair {
  linkId: string;
  receiptLineId: string;
  qty: number;
}

const linked = (invoice: OpenInvoiceLine, receipt: OpenReceiptLine): boolean =>
  receipt.orderInvoiceId === invoice.invoiceId;
const sameSupplier = (invoice: OpenInvoiceLine, receipt: OpenReceiptLine) =>
  linked(invoice, receipt) ||
  (!!invoice.taxCode && invoice.taxCode === receipt.taxCode);
/** Cặp kế toán chọn được: hai bên không có mã số thuế khác nhau. */
const selectable = (invoice: OpenInvoiceLine, receipt: OpenReceiptLine) =>
  !invoice.taxCode || !receipt.taxCode || invoice.taxCode === receipt.taxCode;

const openAmountOf = (row: ReceiptLineView): number =>
  Math.round(row.openQty * row.unitCost * 100) / 100;

/** Cùng nhà cung cấp trước, rồi tới giá gần nhau, rồi chứng từ mới. */
const byRelevance = (
  a: ReceiptInvoiceCandidateDto,
  b: ReceiptInvoiceCandidateDto,
): number =>
  Number(b.sameSupplier) - Number(a.sameSupplier) ||
  Math.abs(a.priceDiff ?? 9) - Math.abs(b.priceDiff ?? 9) ||
  b.documentDate.localeCompare(a.documentDate);

/** Danh sách dòng phiếu nhập chờ hóa đơn và gợi ý khớp. Chỉ đọc. */
@Injectable()
export class ReceiptInvoiceQueryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async pending(
    query: QueryPendingReceiptLinesDto,
  ): Promise<PendingReceiptLineListDto> {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 20));
    const params: unknown[] = [];
    const parts = ['p."openQty" > 0'];
    const add = (sql: (p: string) => string, value: unknown) => {
      params.push(value);
      parts.push(sql(`$${params.length}`));
    };
    if (query.dateFrom) add((p) => `p."receiptDate" >= ${p}`, query.dateFrom);
    if (query.dateTo) add((p) => `p."receiptDate" <= ${p}`, query.dateTo);
    const search = query.search?.trim();
    if (search)
      add(
        (p) =>
          `(p."receiptNo" ILIKE ${p} OR p."supplierName" ILIKE ${p}
            OR p."itemCode" ILIKE ${p} OR p."itemName" ILIKE ${p})`,
        `%${search.replace(/[\\%_]/g, '\\$&')}%`,
      );
    const from = `FROM (${receiptLinesSql('true')}) p WHERE ${parts.join(' AND ')}`;
    const [[{ total, amount }], rows, [{ before }]] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*)::int AS "total",
                COALESCE(SUM(p."openQty" * p."unitCost"), 0)::float8 AS "amount" ${from}`,
        params,
      ) as Promise<[{ total: number; amount: number }]>,
      this.dataSource.query(
        `SELECT p.*, ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - p."receiptDate"::date) AS "daysWaiting"
           ${from} ORDER BY ${PENDING_ORDER}
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, (page - 1) * pageSize],
      ) as Promise<(ReceiptLineView & { daysWaiting: number })[]>,
      this.dataSource.query(
        `SELECT COALESCE(SUM(b."amount"), 0)::float8 AS "before" FROM (
           SELECT p."openQty" * p."unitCost" AS "amount" ${from}
            ORDER BY ${PENDING_ORDER} LIMIT $${params.length + 1}) b`,
        [...params, (page - 1) * pageSize],
      ) as Promise<[{ before: number }]>,
    ]);
    const invoices = await this.invoicesByCodes(rows.map((r) => r.itemCode));
    const pageSubtotal = rows.reduce((sum, r) => sum + openAmountOf(r), 0);
    return {
      items: rows.map((row) => ({
        lineId: row.lineId,
        receiptId: row.receiptId,
        receiptNo: row.receiptNo,
        receiptDate: row.receiptDate,
        supplierName: row.supplierName,
        branchName: row.branchName,
        orderNo: row.orderNo,
        itemCode: row.itemCode,
        itemName: row.itemName,
        unit: row.unit,
        qty: row.qty,
        openQty: row.openQty,
        unitCost: row.unitCost,
        openAmount: openAmountOf(row),
        daysWaiting: Math.max(0, Number(row.daysWaiting)),
        suggestionCount: invoices.filter(
          (inv) =>
            inv.itemCode.toUpperCase() === row.itemCode.toUpperCase() &&
            sameSupplier(inv, row),
        ).length,
      })),
      pagination: buildPagination(page, pageSize, total),
      summaries: {
        openAmount: {
          total: amount,
          pageSubtotal,
          cumulative: before + pageSubtotal,
        },
      },
    };
  }

  async candidates(
    query: QueryReceiptInvoiceCandidatesDto,
  ): Promise<ReceiptInvoiceCandidatesDto> {
    if (Boolean(query.invoiceItemId) === Boolean(query.receiptLineId))
      throw new BadRequestException(
        'Gửi `invoiceItemId` hoặc `receiptLineId`, không gửi cả hai.',
      );
    return query.invoiceItemId
      ? this.forInvoiceItem(query.invoiceItemId)
      : this.forReceiptLine(query.receiptLineId!);
  }

  /** Các dòng phiếu nhập đã khớp với một dòng hóa đơn. */
  async matchesOfInvoiceItem(
    invoiceItemId: string,
  ): Promise<MatchedReceiptListDto> {
    const items = (await this.dataSource.query(MATCHES_OF_INVOICE_ITEM_SQL, [
      invoiceItemId,
    ])) as MatchedReceiptDto[];
    return { items };
  }

  private async forInvoiceItem(
    invoiceItemId: string,
  ): Promise<ReceiptInvoiceCandidatesDto> {
    const [invoice] = (await this.dataSource.query(
      invoiceLinesSql('l."invoice_item_id" = $1'),
      [invoiceItemId],
    )) as InvoiceLineView[];
    if (!invoice) return { openQty: null, items: [], openOrders: [] };
    const receipts = (await this.dataSource.query(
      receiptLinesSql(
        'UPPER(COALESCE(rl."item_code", rl."item_name")) = UPPER($1)',
      ),
      [invoice.itemCode],
    )) as ReceiptLineView[];
    const openOrders = invoice.taxCode
      ? ((await this.dataSource.query(OPEN_ORDER_LINES_SQL, [
          invoice.itemCode,
          invoice.taxCode,
        ])) as OpenOrderLineDto[])
      : [];
    const pairs = await this.pairsOf(invoice.linkId);
    return {
      openQty: invoice.openQty,
      items: receipts
        .filter((row) => row.openQty > 0 && selectable(invoice, row))
        .map((row) => ({
          ...this.pair(invoice, row, pairs),
          documentId: row.receiptId,
          documentNo: row.receiptNo,
          documentDate: row.receiptDate,
          supplierName: row.supplierName,
          branchName: row.branchName,
          itemName: row.itemName,
          unit: row.unit,
          qty: row.qty,
          openQty: row.openQty,
          unitPrice: row.unitCost,
        }))
        .sort(byRelevance)
        .slice(0, CANDIDATE_LIMIT),
      openOrders,
    };
  }

  private async forReceiptLine(
    receiptLineId: string,
  ): Promise<ReceiptInvoiceCandidatesDto> {
    const [receipt] = (await this.dataSource.query(
      receiptLinesSql('rl."id" = $1'),
      [receiptLineId],
    )) as ReceiptLineView[];
    if (!receipt) return { openQty: null, items: [], openOrders: [] };
    const invoices = await this.invoicesByCodes([receipt.itemCode]);
    const pairs = await this.pairsOf(receipt.lineId);
    return {
      openQty: receipt.openQty,
      items: invoices
        .filter((row) => selectable(row, receipt))
        .map((row) => ({
          ...this.pair(row, receipt, pairs),
          documentId: row.invoiceId,
          documentNo: row.invoiceNo,
          documentDate: row.invoiceDate,
          supplierName: row.supplierName,
          branchName: null,
          itemName: row.itemName,
          unit: row.unit,
          qty: row.qty,
          openQty: row.openQty,
          unitPrice: row.unitPrice,
        }))
        .sort(byRelevance)
        .slice(0, CANDIDATE_LIMIT),
      openOrders: [],
    };
  }

  private pairsOf(lineId: string): Promise<MatchedPair[]> {
    return this.dataSource.query(PAIRS_OF_LINE_SQL, [lineId]);
  }

  private pair(
    invoice: OpenInvoiceLine,
    receipt: OpenReceiptLine,
    pairs: MatchedPair[],
  ) {
    return {
      linkId: invoice.linkId,
      receiptLineId: receipt.lineId,
      itemCode: receipt.itemCode,
      matchedQty:
        pairs.find(
          (p) =>
            p.linkId === invoice.linkId && p.receiptLineId === receipt.lineId,
        )?.qty ?? 0,
      priceDiff: priceDiffRatio(invoice.unitPrice, receipt.unitCost),
      sameSupplier: sameSupplier(invoice, receipt),
    };
  }

  private async invoicesByCodes(codes: string[]): Promise<InvoiceLineView[]> {
    const unique = [...new Set(codes.map((code) => code.toUpperCase()))];
    if (unique.length === 0) return [];
    const rows = (await this.dataSource.query(
      invoiceLinesSql('UPPER(l."item_code") = ANY($1::text[])'),
      [unique],
    )) as InvoiceLineView[];
    return rows.filter((row) => row.openQty > 0);
  }
}
