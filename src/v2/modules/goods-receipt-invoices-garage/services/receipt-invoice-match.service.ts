import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { lockInvoice } from '@/v2/modules/inventory-movements-garage-invoice-ledger/helpers/invoice-stock.queries';
import type { ReceiptInvoiceMatchedBy } from '../entities/goods-receipt-invoice-match.entity';
import {
  isClearPair,
  type OpenInvoiceLine,
  type OpenReceiptLine,
  pairKey,
  planAutoMatches,
  planDocumentMatches,
} from '../helpers/receipt-invoice-match.planner';
import {
  DROP_STALE_MATCHES_SQL,
  INVOICES_WITH_CODES,
  invoiceLinesSql,
  ITEM_CODES_OF_INVOICES_SQL,
  ITEM_CODES_OF_RECEIPTS_SQL,
  RECEIPTS_WITH_CODES,
  receiptLinesSql,
} from '../helpers/receipt-invoice.sql';
import { lockReceiptLines } from '../helpers/receipt-line-lock.helper';

const EPS = 0.0005;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

export interface MatchItem {
  linkId: string;
  receiptLineId: string;
  qty: number;
}

export interface AutoMatchScope {
  invoiceIds?: string[];
  receiptIds?: string[];
}

interface ExistingPair {
  linkId: string;
  receiptLineId: string;
  qty: number;
  removed: boolean;
}

const fail = (message: string): never => {
  throw new BadRequestException(message);
};

/**
 * Khớp dòng phiếu nhập chờ hóa đơn với dòng hóa đơn mua. Mỗi lần ghi khóa hóa đơn rồi tới dòng phiếu nhập (cùng khóa
 * với việc bù phiếu nhập) và đọc lại số còn lại sau khi có khóa, nên hai người khớp cùng lúc không vượt số lượng.
 */
@Injectable()
export class ReceiptInvoiceMatchService {
  private readonly logger = new Logger(ReceiptInvoiceMatchService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Khớp tay: đặt số lượng của từng cặp (gửi lại cặp đã có thì thay số cũ). Trả các hóa đơn cần làm mới bút toán,
   * gồm cả hóa đơn đang gắn ở đơn mua của phiếu.
   */
  async save(
    m: EntityManager,
    items: MatchItem[],
    matchedBy: ReceiptInvoiceMatchedBy,
    actor: string | null,
  ): Promise<string[]> {
    const linkIds = [...new Set(items.map((i) => i.linkId))];
    const lineIds = [...new Set(items.map((i) => i.receiptLineId))];
    if (
      new Set(items.map((i) => pairKey(i.linkId, i.receiptLineId))).size !==
      items.length
    )
      fail('Một cặp hóa đơn và phiếu nhập bị gửi hai lần.');

    const owners = (await m.query(
      `SELECT DISTINCT "invoice_id" AS "id" FROM "invoice_item_links_garage" WHERE "id" = ANY($1::uuid[])`,
      [linkIds],
    )) as { id: string }[];
    for (const id of owners.map((row) => row.id).sort())
      await lockInvoice(m, id);
    await lockReceiptLines(m, lineIds);

    const invoices = new Map(
      (
        (await m.query(invoiceLinesSql('l."id" = ANY($1::uuid[])'), [
          linkIds,
        ])) as OpenInvoiceLine[]
      ).map((row) => [row.linkId, row]),
    );
    const receipts = new Map(
      (
        (await m.query(receiptLinesSql('rl."id" = ANY($1::uuid[])'), [
          lineIds,
        ])) as OpenReceiptLine[]
      ).map((row) => [row.lineId, row]),
    );
    const existing = (await this.pairs(m, linkIds)).filter((p) =>
      lineIds.includes(p.receiptLineId),
    );
    // Cặp gửi lại thay số cũ: trả số cũ về phần còn lại trước khi kiểm.
    for (const pair of existing.filter((p) => !p.removed)) {
      if (
        !items.some(
          (i) =>
            i.linkId === pair.linkId && i.receiptLineId === pair.receiptLineId,
        )
      )
        continue;
      const invoice = invoices.get(pair.linkId);
      const receipt = receipts.get(pair.receiptLineId);
      if (invoice) invoice.openQty = round3(invoice.openQty + pair.qty);
      if (receipt) receipt.openQty = round3(receipt.openQty + pair.qty);
    }

    const affected = new Set<string>();
    for (const item of items) {
      const invoice =
        invoices.get(item.linkId) ??
        fail('Dòng hóa đơn không còn hiệu lực hoặc chưa ghép mã hàng.');
      const receipt =
        receipts.get(item.receiptLineId) ??
        fail('Dòng phiếu nhập không còn ở trạng thái chờ hóa đơn.');
      if (matchedBy === 'AUTO') {
        const removed = existing.some(
          (p) =>
            p.removed &&
            p.linkId === item.linkId &&
            p.receiptLineId === item.receiptLineId,
        );
        if (removed || !isClearPair(invoice, receipt))
          fail('Cặp hóa đơn và phiếu nhập không còn đủ rõ để tự khớp.');
      }
      this.assertPair(invoice, receipt, item.qty);
      invoice.openQty = round3(invoice.openQty - item.qty);
      receipt.openQty = round3(receipt.openQty - item.qty);
      await m.query(
        `INSERT INTO "goods_receipt_invoice_matches_garage"
           ("receipt_line_id", "link_id", "qty", "matched_by", "created_by")
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT ("receipt_line_id", "link_id") DO UPDATE
           SET "qty" = EXCLUDED."qty", "matched_by" = EXCLUDED."matched_by",
               "created_by" = EXCLUDED."created_by", "created_at" = now(),
               "removed_by" = NULL, "removed_at" = NULL`,
        [item.receiptLineId, item.linkId, item.qty, matchedBy, actor],
      );
      affected.add(invoice.invoiceId);
      if (receipt.orderInvoiceId) affected.add(receipt.orderInvoiceId);
    }
    return [...affected];
  }

  private assertPair(
    invoice: OpenInvoiceLine,
    receipt: OpenReceiptLine,
    qty: number,
  ): void {
    if (invoice.itemCode.toUpperCase() !== receipt.itemCode.toUpperCase())
      fail(
        `Phiếu nhập là mã ${receipt.itemCode}, khác mã ${invoice.itemCode} của dòng hóa đơn.`,
      );
    if (
      invoice.taxCode &&
      receipt.taxCode &&
      invoice.taxCode !== receipt.taxCode
    )
      fail('Hóa đơn và phiếu nhập khác mã số thuế nhà cung cấp.');
    if (qty > invoice.openQty + EPS)
      fail(`Dòng hóa đơn chỉ còn ${invoice.openQty} chưa khớp phiếu nhập.`);
    if (qty > receipt.openQty + EPS)
      fail(`Dòng phiếu nhập chỉ còn ${receipt.openQty} chờ hóa đơn.`);
  }

  /** Kế toán gỡ một cặp. Cặp được nhớ lại để không tự khớp lần nữa. */
  async remove(
    m: EntityManager,
    matchId: string,
    actor: string | null,
  ): Promise<string[]> {
    const [row] = (await m.query(
      `SELECT l."invoice_id" AS "invoiceId", o."supplier_invoice_id" AS "orderInvoiceId"
         FROM "goods_receipt_invoice_matches_garage" x
         JOIN "invoice_item_links_garage" l ON l."id" = x."link_id"
         JOIN "goods_receipt_lines_garage" rl ON rl."id" = x."receipt_line_id"
         JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
         LEFT JOIN "proc_orders_garage" o ON o."id" = r."garage_procurement_order_id"
        WHERE x."id" = $1 AND x."removed_at" IS NULL`,
      [matchId],
    )) as { invoiceId: string; orderInvoiceId: string | null }[];
    if (!row) fail('Cặp hóa đơn và phiếu nhập này đã được gỡ.');
    await lockInvoice(m, row.invoiceId);
    await m.query(
      `UPDATE "goods_receipt_invoice_matches_garage"
          SET "removed_at" = now(), "removed_by" = $2 WHERE "id" = $1 AND "removed_at" IS NULL`,
      [matchId, actor],
    );
    return [row.invoiceId, row.orderInvoiceId].filter(
      (id): id is string => !!id,
    );
  }

  /** Bỏ các cặp không còn đúng sau khi hóa đơn hoặc phiếu nhập đổi. Trả các hóa đơn bị ảnh hưởng. */
  async dropStale(scope: AutoMatchScope): Promise<string[]> {
    const rows = (await this.dataSource.query(DROP_STALE_MATCHES_SQL, [
      scope.invoiceIds ?? [],
      scope.receiptIds ?? [],
    ])) as { id: string }[];
    return rows.map((row) => row.id);
  }

  /**
   * Tự khớp trong phạm vi (bỏ trống là toàn bộ): từng cặp rõ ràng, rồi tới phiếu hợp trọn với đúng một hóa đơn. Mỗi
   * cặp hoặc mỗi phiếu một transaction; cặp vừa bị người khác khớp trước thì bỏ qua.
   */
  async autoMatch(
    scope: AutoMatchScope | null,
    actor: string | null,
  ): Promise<{ matched: number; invoiceIds: string[] }> {
    const codes = scope ? await this.scopeCodes(scope) : null;
    if (codes?.length === 0) return { matched: 0, invoiceIds: [] };
    const params = codes ? [codes] : [];
    // Nạp đủ dòng của từng chứng từ, để còn xét được cả phiếu với cả hóa đơn.
    const receipts = (
      (await this.dataSource.query(
        receiptLinesSql(codes ? RECEIPTS_WITH_CODES : 'true'),
        params,
      )) as OpenReceiptLine[]
    ).filter((row) => row.openQty > EPS);
    if (receipts.length === 0) return { matched: 0, invoiceIds: [] };
    const invoices = (await this.dataSource.query(
      invoiceLinesSql(codes ? INVOICES_WITH_CODES : 'true'),
      params,
    )) as OpenInvoiceLine[];
    const removed = new Set(
      (
        await this.pairs(
          this.dataSource.manager,
          invoices.map((row) => row.linkId),
        )
      )
        .filter((p) => p.removed)
        .map((p) => pairKey(p.linkId, p.receiptLineId)),
    );

    const known = codes ? new Set(codes) : undefined;
    const inScope = <T extends { itemCode: string }>(rows: T[]) =>
      known ? rows.filter((r) => known.has(r.itemCode.toUpperCase())) : rows;
    const single = planAutoMatches(
      inScope(invoices),
      inScope(receipts),
      removed,
    );
    const done = new Set(single.map((p) => pairKey(p.linkId, p.lineId)));
    const whole = planDocumentMatches(invoices, receipts, removed, known)
      .map((pairs) =>
        pairs.filter((p) => !done.has(pairKey(p.linkId, p.lineId))),
      )
      .filter((pairs) => pairs.length > 0);

    const affected = new Set<string>();
    let matched = 0;
    for (const pairs of [...single.map((pair) => [pair]), ...whole]) {
      try {
        const ids = await this.dataSource.transaction((m) =>
          this.save(
            m,
            pairs.map((pair) => ({
              linkId: pair.linkId,
              receiptLineId: pair.lineId,
              qty: pair.qty,
            })),
            'AUTO',
            actor,
          ),
        );
        ids.forEach((id) => affected.add(id));
        matched += pairs.length;
      } catch (error) {
        this.logger.warn(
          `Không tự khớp được phiếu nhập với hóa đơn: ${(error as Error).message}`,
        );
      }
    }
    return { matched, invoiceIds: [...affected] };
  }

  /** Mã cần xét: mã của chứng từ vừa đổi, cộng mọi mã trên các phiếu nhập đang chờ có chung mã đó. */
  private async scopeCodes(scope: AutoMatchScope): Promise<string[]> {
    const codes = await this.itemCodes(scope);
    if (codes.length === 0) return [];
    const waiting = (await this.dataSource.query(
      receiptLinesSql(RECEIPTS_WITH_CODES),
      [codes],
    )) as OpenReceiptLine[];
    return [
      ...new Set([
        ...codes,
        ...waiting.map((row) => row.itemCode.toUpperCase()),
      ]),
    ];
  }

  private async itemCodes(scope: AutoMatchScope): Promise<string[]> {
    const codes = new Set<string>();
    for (const [sql, ids] of [
      [ITEM_CODES_OF_INVOICES_SQL, scope.invoiceIds],
      [ITEM_CODES_OF_RECEIPTS_SQL, scope.receiptIds],
    ] as const) {
      if (!ids?.length) continue;
      const rows = (await this.dataSource.query(sql, [ids])) as {
        code: string;
      }[];
      rows.forEach((row) => codes.add(row.code));
    }
    return [...codes];
  }

  private pairs(m: EntityManager, linkIds: string[]): Promise<ExistingPair[]> {
    return m.query(
      `SELECT "link_id" AS "linkId", "receipt_line_id" AS "receiptLineId", "qty"::float8 AS "qty",
              "removed_at" IS NOT NULL AS "removed"
         FROM "goods_receipt_invoice_matches_garage" WHERE "link_id" = ANY($1::uuid[])`,
      [linkIds],
    );
  }
}
