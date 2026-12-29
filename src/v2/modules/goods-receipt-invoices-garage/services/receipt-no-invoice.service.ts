import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { StockMovementEngineService } from '@/v2/core/flows/inventory-movements';
import { moveInvoiceBucket } from '@/v2/modules/inventory-movements-garage-invoice-ledger/helpers/invoice-bucket-move.helper';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER as REAL_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { GoodsReceiptNoInvoice } from '../entities/goods-receipt-no-invoice.entity';
import type { OpenReceiptLine } from '../helpers/receipt-invoice-match.planner';
import { receiptLinesSql } from '../helpers/receipt-invoice.sql';
import { lockReceiptLines } from '../helpers/receipt-line-lock.helper';

/** Loại chứng từ trong sổ kho thật của một lần chốt không có hóa đơn (chuyển ngăn Y=1 sang Y=0). */
export const GARAGE_RECEIPT_NO_INVOICE_DOCUMENT = 'GARAGE_RECEIPT_NO_INVOICE';

type WaitingLine = OpenReceiptLine & {
  receiptNo: string;
  itemName: string;
  unit: string | null;
  branchId: string | null;
};

/**
 * Chốt dòng phiếu nhập không có hóa đơn, và bỏ chốt. Chốt phần chưa khớp hóa đơn nào: hàng còn trong kho chuyển sang
 * ngăn không hóa đơn, phần đã xuất chỉ chuyển sổ ở bút toán `RECEIPT_NO_INVOICE`. Cả danh sách chạy trong một
 * transaction: một dòng không chốt được thì không dòng nào đổi.
 */
@Injectable()
export class ReceiptNoInvoiceService {
  constructor(private readonly engine: StockMovementEngineService) {}

  /** Trả id chứng từ và id phiếu nhập, để dựng bút toán sau commit. */
  async confirm(
    m: EntityManager,
    lineIds: string[],
    actor: string | null,
  ): Promise<string[]> {
    const ids = [...new Set(lineIds)].sort();
    await lockReceiptLines(m, ids);
    const lines = (await m.query(receiptLinesSql('rl."id" = ANY($1::uuid[])'), [
      ids,
    ])) as WaitingLine[];
    const changed = new Set<string>();
    for (const id of ids) {
      const line = lines.find((row) => row.lineId === id);
      if (!line)
        throw new BadRequestException(
          'Có dòng phiếu nhập không còn ở trạng thái chờ hóa đơn. Hãy tải lại danh sách.',
        );
      if (!(line.openQty > 0))
        throw new BadRequestException(
          `Phiếu ${line.receiptNo}, mã ${line.itemCode} đã có đủ hóa đơn. Hãy gỡ hóa đơn đã khớp trước khi chốt.`,
        );
      const row = await m.save(
        GoodsReceiptNoInvoice,
        m.create(GoodsReceiptNoInvoice, {
          receiptLineId: id,
          qty: String(line.openQty),
          issuedQty: '0',
          createdBy: actor,
        }),
      );
      const { issuedQty } = await moveInvoiceBucket(m, this.engine, {
        line,
        qty: line.openQty,
        from: 1,
        documentType: GARAGE_RECEIPT_NO_INVOICE_DOCUMENT,
        documentId: row.id,
        transactionDate: new Date(),
        actor,
        action: 'chốt',
      });
      if (issuedQty > 0)
        await m.update(
          GoodsReceiptNoInvoice,
          { id: row.id },
          { issuedQty: String(issuedQty) },
        );
      changed.add(row.id).add(line.receiptId);
    }
    return [...changed];
  }

  /** Bỏ chốt: đảo chứng từ chuyển ngăn, dòng trở lại chờ hóa đơn. */
  async revert(
    m: EntityManager,
    lineIds: string[],
    actor: string | null,
  ): Promise<string[]> {
    const ids = [...new Set(lineIds)].sort();
    await lockReceiptLines(m, ids);
    const rows = (await m.query(
      `SELECT n."id", n."receipt_line_id" AS "lineId", r."id" AS "receiptId", r."receipt_no" AS "receiptNo",
              n."qty" > n."issued_qty" AS "moved",
              (SELECT string_agg(inv."invoice_no", ', ') FROM "invoice_item_links_garage" k
                 JOIN "finance_invoices" inv ON inv."id" = k."invoice_id"
                WHERE k."offset_receipt_line_id" = rl."id" AND k."offset_posting_id" IS NOT NULL) AS "offsetBy"
         FROM "goods_receipt_no_invoice_garage" n
         JOIN "goods_receipt_lines_garage" rl ON rl."id" = n."receipt_line_id"
         JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
        WHERE n."receipt_line_id" = ANY($1::uuid[]) AND n."reverted_at" IS NULL
        ORDER BY n."id"`,
      [ids],
    )) as {
      id: string;
      lineId: string;
      receiptId: string;
      receiptNo: string;
      moved: boolean;
      offsetBy: string | null;
    }[];
    if (rows.length !== ids.length)
      throw new BadRequestException(
        'Có dòng phiếu nhập chưa chốt không có hóa đơn, hoặc đã bỏ chốt.',
      );
    for (const row of rows) {
      if (row.offsetBy)
        throw new BadRequestException(
          `Phiếu ${row.receiptNo} đang được hóa đơn ${row.offsetBy} bù. Gỡ phần bù ở tab Ghép dòng hóa đơn trước khi bỏ chốt.`,
        );
      if (row.moved) await this.reverse(m, row, actor);
      await m.update(
        GoodsReceiptNoInvoice,
        { id: row.id },
        { revertedAt: new Date(), revertedBy: actor },
      );
    }
    return [...new Set(rows.flatMap((row) => [row.id, row.receiptId]))];
  }

  private async reverse(
    m: EntityManager,
    row: { id: string; receiptNo: string },
    actor: string | null,
  ): Promise<void> {
    try {
      await m.transaction((savepoint) =>
        this.engine.reverse(savepoint, REAL_LEDGER, {
          branchId: null,
          documentType: GARAGE_RECEIPT_NO_INVOICE_DOCUMENT,
          documentId: row.id,
          transactionDate: new Date(),
          createdBy: actor,
        }),
      );
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      throw new BadRequestException(
        `Không bỏ chốt được phiếu ${row.receiptNo}: ${error.message}`,
      );
    }
  }
}
