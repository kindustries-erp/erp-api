import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import {
  QueryStockBalanceColumnOptionsDto,
  QueryStockBalanceDto,
  QueryStockTransactionDto,
  StockLedgerQueryService,
} from '@/v2/core/flows/inventory-movements';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import {
  GARAGE_INVOICE_STOCK_DOCUMENT,
  INVENTORY_MOVEMENTS_GARAGE_INVOICE_LEDGER,
} from './config/inventory-movements-garage-invoice-ledger.config';
import type {
  QueryInvoiceItemLinkDto,
  RescanInvoiceStockDto,
  UpdateInvoiceItemLinkDto,
} from './dto/invoice-stock.dto';
import { GarageInvoiceStockService } from './services/garage-invoice-stock.service';
import { InvoiceItemLinkCommandService } from './services/invoice-item-link-command.service';
import { InvoiceItemLinkQueryService } from './services/invoice-item-link-query.service';
import { InvoiceReceiptOffsetService } from './services/invoice-receipt-offset.service';

/**
 * Facade kho hóa đơn garage: danh mục xuất hóa đơn (tồn kho hóa đơn kèm tồn kho thật), thẻ kho hóa đơn,
 * danh sách dòng hóa đơn theo trạng thái ghép và lệnh ghép tay.
 */
@Injectable()
export class InventoryMovementsGarageInvoiceLedgerService {
  private readonly ledger: StockLedgerQueryService;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly links: InvoiceItemLinkQueryService,
    private readonly stock: GarageInvoiceStockService,
    private readonly offsets: InvoiceReceiptOffsetService,
    private readonly linkCommands: InvoiceItemLinkCommandService,
  ) {
    this.ledger = new StockLedgerQueryService(
      dataSource,
      INVENTORY_MOVEMENTS_GARAGE_INVOICE_LEDGER,
    );
  }

  async listBalances(query: QueryStockBalanceDto) {
    const result = await this.ledger.listBalances(query);
    const codes = result.items.map((item) => item.itemCode);
    const real = new Map<string, number>();
    const invoiceOnly = new Set<string>();
    if (codes.length > 0) {
      const flagged = (await this.dataSource.query(
        `SELECT "item_code" AS "itemCode" FROM "items_garage"
          WHERE "is_deleted" = false AND "is_invoice_only" = true
            AND "item_code" = ANY($1::varchar[])`,
        [codes],
      )) as { itemCode: string }[];
      for (const row of flagged) invoiceOnly.add(row.itemCode);
      const rows = (await this.dataSource.query(
        `SELECT "item_code" AS "itemCode", COALESCE(SUM("qty_on_hand"), 0) AS "qty"
           FROM "garage_stock_balances"
          WHERE "ledger_scope" = $1 AND "item_code" = ANY($2::varchar[])
          GROUP BY "item_code"`,
        [INVENTORY_MOVEMENTS_GARAGE_LEDGER.ledgerScope, codes],
      )) as { itemCode: string; qty: string }[];
      for (const row of rows) real.set(row.itemCode, Number(row.qty));
    }
    return {
      ...result,
      items: result.items.map((item) => ({
        ...item,
        realQtyOnHand: real.get(item.itemCode) ?? 0,
        isInvoiceOnly: invoiceOnly.has(item.itemCode),
      })),
    };
  }

  stats() {
    return this.ledger.getBalanceStats();
  }

  columnOptions(query: QueryStockBalanceColumnOptionsDto) {
    return this.ledger.findBalanceColumnOptions(query);
  }

  /** Thẻ kho hóa đơn; số chứng từ là số hóa đơn của dòng đã ghi sổ. */
  async listTransactions(query: QueryStockTransactionDto) {
    const result = await this.ledger.listTransactions(query);
    const ids = result.items
      .filter((item) => item.documentType === GARAGE_INVOICE_STOCK_DOCUMENT)
      .map((item) => item.documentId);
    if (ids.length > 0) {
      const rows = (await this.dataSource.query(
        `SELECT l."posting_id" AS "postingId", inv."invoice_no" AS "invoiceNo"
           FROM "invoice_item_links_garage" l
           JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
          WHERE l."posting_id" = ANY($1::uuid[])`,
        [ids],
      )) as { postingId: string; invoiceNo: string }[];
      const numbers = new Map(rows.map((r) => [r.postingId, r.invoiceNo]));
      for (const item of result.items) {
        const invoiceNo = numbers.get(item.documentId);
        if (invoiceNo) item.documentNo = invoiceNo;
      }
    }
    return result;
  }

  listLinks(query: QueryInvoiceItemLinkDto) {
    return this.links.list(query);
  }

  async setLink(
    invoiceItemId: string,
    dto: UpdateInvoiceItemLinkDto,
    actorId: string | null,
  ) {
    await this.linkCommands.setLink(invoiceItemId, dto, actorId);
    return { message: 'Đã cập nhật ghép dòng hóa đơn' };
  }

  /** Dòng phiếu nhập không hóa đơn có thể bù cho dòng hóa đơn (đã biết mã hàng thực). */
  offsetCandidates(invoiceItemId: string, itemCode: string) {
    return this.offsets.candidates(invoiceItemId, itemCode);
  }

  /** Các dòng hóa đơn đang bù cho từng dòng của một phiếu nhập. */
  receiptOffsets(receiptId: string) {
    return this.offsets.byReceipt(receiptId);
  }

  rescan(dto: RescanInvoiceStockDto, actorId: string | null) {
    return this.stock.rescan(dto.dateFrom, dto.dateTo, actorId);
  }
}
