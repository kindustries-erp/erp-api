import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { lockInvoice } from '@/v2/modules/inventory-movements-garage-invoice-ledger/helpers/invoice-stock.queries';
import { InvoiceItemLinkCommandService } from '@/v2/modules/inventory-movements-garage-invoice-ledger/services/invoice-item-link-command.service';
import {
  InvoiceItemMatchService,
  lineUnitCost,
} from '@/v2/modules/inventory-movements-garage-invoice-ledger/services/invoice-item-match.service';
import type {
  MatchReceiptInvoiceItemDto,
  ReceiptInvoiceOptionsDto,
  ReceiptInvoiceProposalDto,
} from '../dto/receipt-invoice-document.dto';
import {
  INVOICES_OF_RECEIPT_SQL,
  LINES_OF_INVOICES_SQL,
  LINKS_WITH_PAIRS_SQL,
  PAIRS_OF_DOCUMENTS_SQL,
  PURCHASE_INVOICE_SQL,
} from '../helpers/receipt-invoice-document.sql';
import type { OpenReceiptLine } from '../helpers/receipt-invoice-match.planner';
import {
  type ProposalInvoiceLine,
  proposeInvoiceLines,
} from '../helpers/receipt-invoice-proposal';
import { receiptLinesSql } from '../helpers/receipt-invoice.sql';
import { lockReceiptLines } from '../helpers/receipt-line-lock.helper';
import { ReceiptInvoiceMatchService } from './receipt-invoice-match.service';

const OPTION_LIMIT = 50;
const EPS = 0.0005;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

type ReceiptLine = OpenReceiptLine & {
  receiptDate: string;
  supplierName: string | null;
  itemName: string;
  unit: string | null;
};

interface InvoiceHeader {
  invoiceId: string;
  invoiceNo: string;
  invoiceDate: string;
  supplierName: string | null;
  taxCode: string | null;
  amount: number;
}

interface InvoiceLineRow {
  invoiceId: string;
  invoiceItemId: string;
  name: string | null;
  unit: string | null;
  printedCode: string | null;
  itemCode: string | null;
  qty: number;
  rawPrice: string | null;
  rawAmount: string | null;
  openQty: number;
}

type InvoiceLine = ProposalInvoiceLine & {
  invoiceId: string;
  unit: string | null;
};

const fail = (message: string): never => {
  throw new BadRequestException(message);
};

/**
 * Chọn một hóa đơn cho cả phiếu nhập. Kế toán làm ở mức chứng từ; bên dưới vẫn lưu từng cặp dòng qua
 * `ReceiptInvoiceMatchService`, nên phiếu nhận nhiều hóa đơn hay hóa đơn chia nhiều phiếu đều dùng chung cách ghi.
 */
@Injectable()
export class ReceiptInvoiceDocumentService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly matches: ReceiptInvoiceMatchService,
    private readonly links: InvoiceItemLinkCommandService,
    private readonly matcher: InvoiceItemMatchService,
  ) {}

  /** Hóa đơn chọn được cho phiếu, hợp nhất đứng đầu. */
  async list(
    receiptId: string,
    search?: string,
  ): Promise<ReceiptInvoiceOptionsDto> {
    const receipts = await this.openLines(receiptId);
    const [first] = receipts;
    if (!first)
      return { openLines: 0, openAmount: 0, supplierName: null, items: [] };
    const openAmount = receipts.reduce(
      (sum, row) => sum + row.openQty * row.unitCost,
      0,
    );
    const term = search?.trim();
    const headers = (await this.dataSource.query(INVOICES_OF_RECEIPT_SQL, [
      first.taxCode,
      first.orderInvoiceId,
      first.receiptDate,
      term ? `%${term.replace(/[\\%_]/g, '\\$&')}%` : null,
    ])) as InvoiceHeader[];
    const lines = await this.invoiceLines(headers.map((row) => row.invoiceId));
    const items = headers
      .map((row) => ({ row, own: lines.get(row.invoiceId) ?? [] }))
      // Hóa đơn không còn dòng nào khớp được thì chọn cũng vô ích.
      .filter(({ own }) => own.some((line) => line.openQty > EPS))
      .map(({ row, own }) => ({
        invoiceId: row.invoiceId,
        invoiceNo: row.invoiceNo,
        invoiceDate: row.invoiceDate,
        supplierName: row.supplierName,
        amount: row.amount,
        matchedLines: proposeInvoiceLines(receipts, own).length,
        linkedToOrder: row.invoiceId === first.orderInvoiceId,
        recommended: false,
      }))
      .sort(
        (a, b) =>
          Number(b.linkedToOrder) - Number(a.linkedToOrder) ||
          b.matchedLines - a.matchedLines ||
          Math.abs(a.amount - openAmount) - Math.abs(b.amount - openAmount),
      )
      .slice(0, OPTION_LIMIT);
    if (items[0] && (items[0].linkedToOrder || items[0].matchedLines > 0))
      items[0].recommended = true;
    return {
      openLines: receipts.length,
      openAmount: Math.round(openAmount * 100) / 100,
      supplierName: first.supplierName,
      items,
    };
  }

  /** Bảng xếp sẵn từng món của phiếu với dòng của hóa đơn. */
  async proposal(
    receiptId: string,
    invoiceId: string,
  ): Promise<ReceiptInvoiceProposalDto> {
    const invoice = await this.invoice(this.dataSource.manager, invoiceId);
    const receipts = await this.openLines(receiptId);
    const own = (await this.invoiceLines([invoiceId])).get(invoiceId) ?? [];
    const proposed = new Map(
      proposeInvoiceLines(receipts, own).map((row) => [row.receiptLineId, row]),
    );
    return {
      invoiceId: invoice.invoiceId,
      invoiceNo: invoice.invoiceNo,
      invoiceDate: invoice.invoiceDate,
      supplierName: invoice.supplierName,
      lines: receipts.map((row) => ({
        receiptLineId: row.lineId,
        itemCode: row.itemCode,
        itemName: row.itemName,
        unit: row.unit,
        openQty: row.openQty,
        unitCost: row.unitCost,
        invoiceItemId: proposed.get(row.lineId)?.invoiceItemId ?? null,
        qty: proposed.get(row.lineId)?.qty ?? 0,
        reason: proposed.get(row.lineId)?.reason ?? null,
      })),
      invoiceLines: own
        .filter((line) => line.openQty > EPS)
        .map((line) => ({
          invoiceItemId: line.invoiceItemId,
          name: line.name,
          unit: line.unit,
          itemCode: line.itemCode,
          openQty: line.openQty,
          unitPrice: line.unitPrice,
        })),
    };
  }

  /**
   * Khớp hóa đơn với phiếu: gắn mã hàng cho dòng hóa đơn chưa có mã, nhớ tên, rồi lưu các cặp. Chạy trong một
   * transaction nên một món sai thì không món nào được lưu. Trả các hóa đơn cần làm mới bút toán.
   */
  async match(
    m: EntityManager,
    receiptId: string,
    invoiceId: string,
    items: MatchReceiptInvoiceItemDto[],
    actor: string | null,
  ): Promise<string[]> {
    const lineIds = [...new Set(items.map((item) => item.receiptLineId))];
    const itemIds = [...new Set(items.map((item) => item.invoiceItemId))];
    await lockInvoice(m, invoiceId);
    await lockReceiptLines(m, lineIds);

    await this.invoice(m, invoiceId);
    const receipts = new Map(
      (await this.openLines(receiptId, m)).map((row) => [row.lineId, row]),
    );
    if (lineIds.some((id) => !receipts.has(id)))
      fail(
        'Có món không còn chờ hóa đơn trên phiếu nhập này. Tải lại rồi thử.',
      );
    const owned = (await m.query(
      `SELECT "id" FROM "finance_invoice_items" WHERE "invoice_id" = $1 AND "id" = ANY($2::uuid[])`,
      [invoiceId, itemIds],
    )) as { id: string }[];
    if (owned.length !== itemIds.length)
      fail('Có dòng không thuộc hóa đơn đã chọn. Tải lại rồi thử.');

    for (const item of items)
      await this.links.assignCode(
        m,
        item.invoiceItemId,
        receipts.get(item.receiptLineId)!.itemCode,
        actor,
      );
    const linked = (await m.query(LINKS_WITH_PAIRS_SQL, [
      itemIds,
      lineIds,
    ])) as {
      linkId: string;
      invoiceItemId: string;
      receiptLineId: string | null;
      qty: number | null;
    }[];
    return this.matches.save(
      m,
      items.map((item) => {
        const own = linked.filter(
          (r) => r.invoiceItemId === item.invoiceItemId,
        );
        const before =
          own.find((r) => r.receiptLineId === item.receiptLineId)?.qty ?? 0;
        return {
          linkId: own[0]?.linkId ?? fail('Dòng hóa đơn chưa gắn được mã hàng.'),
          receiptLineId: item.receiptLineId,
          qty: round3(before + item.qty),
        };
      }),
      'MANUAL',
      actor,
    );
  }

  /** Gỡ hóa đơn khỏi phiếu. Mã hàng đã gắn và tên đã học giữ lại. */
  async remove(
    m: EntityManager,
    receiptId: string,
    invoiceId: string,
    actor: string | null,
  ): Promise<string[]> {
    await lockInvoice(m, invoiceId);
    const rows = (await m.query(PAIRS_OF_DOCUMENTS_SQL, [
      receiptId,
      invoiceId,
    ])) as { id: string }[];
    if (rows.length === 0) fail('Hóa đơn này đã được gỡ khỏi phiếu nhập.');
    const affected = new Set<string>();
    for (const row of rows)
      (await this.matches.remove(m, row.id, actor)).forEach((id) =>
        affected.add(id),
      );
    return [...affected];
  }

  private async openLines(
    receiptId: string,
    m: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<ReceiptLine[]> {
    const rows = (await m.query(
      `SELECT * FROM (${receiptLinesSql('r."id" = $1')}) p ORDER BY p."lineNo", p."lineId"`,
      [receiptId],
    )) as ReceiptLine[];
    return rows.filter((row) => row.openQty > EPS);
  }

  private async invoice(
    m: Pick<EntityManager, 'query'>,
    invoiceId: string,
  ): Promise<InvoiceHeader> {
    const [row] = (await m.query(PURCHASE_INVOICE_SQL, [
      invoiceId,
    ])) as InvoiceHeader[];
    return row ?? fail('Hóa đơn mua không còn hiệu lực.');
  }

  /** Dòng của các hóa đơn, gom theo hóa đơn, kèm mã suy ra được cho dòng chưa gắn mã. */
  private async invoiceLines(
    invoiceIds: string[],
  ): Promise<Map<string, InvoiceLine[]>> {
    const result = new Map<string, InvoiceLine[]>();
    if (invoiceIds.length === 0) return result;
    const rows = (await this.dataSource.query(LINES_OF_INVOICES_SQL, [
      invoiceIds,
    ])) as InvoiceLineRow[];
    const known = await this.matcher.knownCodes(
      this.dataSource.manager,
      rows
        .filter((row) => !row.itemCode)
        .map((row) => ({
          id: row.invoiceItemId,
          itemCode: row.printedCode,
          description: row.name,
          unit: row.unit,
        })),
    );
    for (const row of rows) {
      const list = result.get(row.invoiceId) ?? [];
      list.push({
        invoiceId: row.invoiceId,
        invoiceItemId: row.invoiceItemId,
        name: row.name,
        unit: row.unit,
        itemCode: row.itemCode,
        knownCode: known.get(row.invoiceItemId) ?? null,
        openQty: row.openQty,
        unitPrice: lineUnitCost({
          unitPrice: row.rawPrice,
          quantity: String(row.qty),
          preVatAmount: row.rawAmount,
        }),
      });
      result.set(row.invoiceId, list);
    }
    return result;
  }
}
