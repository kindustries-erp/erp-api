import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { randomUUID } from 'crypto';

import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { UNCOUNTED_TAX_STATUSES } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { StockMovementEngineService } from '@/v2/core/flows/inventory-movements';
import {
  GARAGE_INVOICE_STOCK_DOCUMENT,
  INVENTORY_MOVEMENTS_GARAGE_INVOICE_LEDGER as LEDGER,
} from '../config/inventory-movements-garage-invoice-ledger.config';
import type { UpdateInvoiceItemLinkDto } from '../dto/invoice-stock.dto';
import { InvoiceItemLinkGarage } from '../entities/invoice-item-link-garage.entity';
import {
  emptyResult,
  type InvoiceStockSyncResult,
} from '../helpers/invoice-stock-result';
import {
  parseInvoiceStockFrom,
  planInvoiceStock,
} from '../helpers/invoice-stock.planner';
import {
  loadInvoice,
  lockInvoice,
  type InvoiceRow,
} from '../helpers/invoice-stock.queries';
import {
  InvoiceItemMatchService,
  lineUnitCost,
  stockCodeOf,
  type InvoiceLineRow,
} from './invoice-item-match.service';
import { InvoiceReceiptOffsetService } from './invoice-receipt-offset.service';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validUuid = (value: string | null | undefined) =>
  value && UUID_RE.test(value) ? value : null;

/** Số hóa đơn mỗi lô tự ghép khi quét lại. */
const RESCAN_BATCH = 500;
/** Trần số hóa đơn lệch sổ xử lý mỗi lượt; phần còn lại vào lượt sau. */
const STALE_LIMIT = 500;
const sameQty = (a: unknown, b: unknown) =>
  Math.abs(Number(a ?? 0) - Number(b ?? 0)) < 0.0005;

/**
 * Giữ sổ kho hóa đơn garage khớp với hóa đơn: hóa đơn mua vào ghi tăng, hóa đơn bán ra ghi giảm, theo các dòng
 * đã ghép mã hàng. Mỗi hóa đơn chạy trong một transaction riêng, idempotent. Hóa đơn bán vượt tồn kho hóa đơn
 * không bị chặn (hóa đơn đã phát hành): dòng đó ở `SHORT` và được thử lại ở lần khớp sau.
 * Kho hóa đơn chỉ theo dõi số lượng toàn garage nên không tách chi nhánh (`branchId` null), khác kho thật.
 * Tắt khi chưa đặt `GARAGE_INVOICE_STOCK_FROM`: vẫn ghép được dòng, chỉ không ghi sổ.
 */
@Injectable()
export class GarageInvoiceStockService {
  private readonly logger = new Logger(GarageInvoiceStockService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly engine: StockMovementEngineService,
    private readonly matcher: InvoiceItemMatchService,
    private readonly bus: FlowEventBus,
    private readonly offsets: InvoiceReceiptOffsetService,
  ) {}

  /** Sau commit: ghép mã hàng đổi tài khoản của dòng hóa đơn, hạch toán dựng lại bút toán đang có. */
  private published(ids: string[], actorId: string | null): Promise<void> {
    return this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'INVOICE',
        ids: [...new Set(ids)],
        actorId: validUuid(actorId),
      },
    ]);
  }

  /** Ngày bật kho hóa đơn; null là tắt. */
  enabledFrom(): Date | null {
    return parseInvoiceStockFrom(process.env.GARAGE_INVOICE_STOCK_FROM);
  }

  /** Tự ghép và ghi sổ cho từng hóa đơn. Lỗi của một hóa đơn chỉ ghi log, các hóa đơn khác vẫn chạy. */
  async syncInvoices(
    invoiceIds: string[],
    actorId: string | null = null,
  ): Promise<InvoiceStockSyncResult> {
    const total = emptyResult();
    const rematched: string[] = [];
    for (const invoiceId of [...new Set(invoiceIds)]) {
      try {
        const one = await this.dataSource.transaction((m) =>
          this.syncInvoice(m, invoiceId, actorId, true),
        );
        total.invoices += 1;
        total.matched += one.matched;
        if (one.matched > 0) rematched.push(invoiceId);
        total.posted += one.posted;
        total.short += one.short;
        total.reversed += one.reversed;
      } catch (error) {
        this.logger.error(
          `Kho hóa đơn: hóa đơn ${invoiceId} lỗi: ${(error as Error).message}`,
        );
      }
    }
    if (rematched.length) await this.published(rematched, actorId);
    return total;
  }

  /**
   * Quét lại hóa đơn trong khoảng ngày (bật tính năng cho hóa đơn cũ, hoặc sau khi học thêm tên hàng).
   * Tự ghép chạy theo lô; chỉ hóa đơn có liên kết đã ghép mới khớp sổ từng cái, nên khoảng ngày nhiều hóa đơn
   * không liên quan garage vẫn nhẹ. Kèm các hóa đơn lệch sổ ngoài khoảng ngày (xem `findStaleInvoiceIds`).
   *
   * Thứ tự: đảo hóa đơn lệch sổ trước (bán rồi mới mua, để hàng đã bán về kho rồi mới rút số đã nhập),
   * sau đó khớp hóa đơn mua rồi mới tới hóa đơn bán, để hàng vào kho trước khi xuất.
   */
  async rescan(
    dateFrom: string,
    dateTo: string,
    actorId: string | null,
  ): Promise<InvoiceStockSyncResult> {
    const days =
      (new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86_400_000;
    if (!(days >= 0) || days > 366) {
      throw new BadRequestException(
        'Khoảng ngày không hợp lệ (tối đa 366 ngày).',
      );
    }
    const rows = (await this.dataSource.query(
      `SELECT "id" FROM "finance_invoices"
        WHERE "is_deleted" = false AND "invoice_date" BETWEEN $1 AND $2`,
      [dateFrom, dateTo],
    )) as { id: string }[];
    const ids = rows.map((row) => row.id);
    let matched = 0;
    for (let at = 0; at < ids.length; at += RESCAN_BATCH) {
      matched += await this.matcher.autoMatch(
        this.dataSource.manager,
        ids.slice(at, at + RESCAN_BATCH),
      );
    }
    const linked = (await this.dataSource.query(
      `SELECT l."invoice_id" AS "id"
         FROM "invoice_item_links_garage" l
         JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
        WHERE inv."invoice_date" BETWEEN $1 AND $2
          AND l."status" IN ('MATCHED', 'SHORT', 'POSTED')
        GROUP BY l."invoice_id"
        ORDER BY (MIN(l."direction") = 'OUT'), MIN(inv."invoice_date"), l."invoice_id"`,
      [dateFrom, dateTo],
    )) as { id: string }[];
    const result = await this.syncInvoices(
      [...(await this.findStaleInvoiceIds()), ...linked.map((row) => row.id)],
      actorId,
    );
    // Tự ghép theo lô ở trên nằm ngoài `syncInvoices` nên phải tự báo.
    if (matched > 0) {
      await this.published(
        linked.map((row) => row.id),
        actorId,
      );
    }
    return { ...result, matched: result.matched + matched };
  }

  /**
   * Hóa đơn còn dòng đã ghi sổ nhưng không còn đúng: hóa đơn đã xóa, bị thay thế, bị hủy, hoặc dòng hóa đơn
   * đã mất (hóa đơn được sửa tay, dòng tạo lại với id mới). Các hóa đơn này không nằm trong danh sách "vừa
   * đồng bộ" của hook nên phải quét riêng. Hóa đơn bán đứng trước hóa đơn mua.
   */
  async findStaleInvoiceIds(): Promise<string[]> {
    const rows = (await this.dataSource.query(
      `SELECT l."invoice_id" AS "id"
         FROM "invoice_item_links_garage" l
         JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
        WHERE l."status" = 'POSTED'
          AND (inv."is_deleted" = true
               OR COALESCE(inv."tax_invoice_status", 0) = ANY($1::int[])
               OR NOT EXISTS (SELECT 1 FROM "finance_invoice_items" ii
                               WHERE ii."id" = l."invoice_item_id"))
        GROUP BY l."invoice_id"
        ORDER BY (MIN(l."direction") = 'IN'), l."invoice_id"
        LIMIT ${STALE_LIMIT}`,
      [[...UNCOUNTED_TAX_STATUSES]],
    )) as { id: string }[];
    return rows.map((row) => row.id);
  }

  /** Ghép tay, bỏ qua hoặc đưa một dòng hóa đơn về chờ ghép, rồi khớp lại sổ của hóa đơn đó. */
  async setLink(
    invoiceItemId: string,
    dto: UpdateInvoiceItemLinkDto,
    actorId: string | null,
  ): Promise<void> {
    const hasCode = typeof dto.itemCode === 'string' && dto.itemCode.trim();
    if (Boolean(hasCode) === (dto.ignored !== undefined)) {
      throw new BadRequestException(
        'Gửi `itemCode` để ghép, hoặc `ignored` để bỏ qua; không gửi cả hai.',
      );
    }
    let invoiceId: string | null = null;
    await this.dataSource.transaction(async (m) => {
      const line = await this.matcher.findLine(m, invoiceItemId);
      invoiceId = line.invoiceId;
      await lockInvoice(m, line.invoiceId);
      const invoice = await loadInvoice(m, line.invoiceId);
      if (!invoice) return;
      const actor = validUuid(actorId);
      let link = await m.findOne(InvoiceItemLinkGarage, {
        where: { invoiceItemId },
      });
      if (!link) {
        link = m.create(InvoiceItemLinkGarage, {
          invoiceId: line.invoiceId,
          invoiceItemId,
          direction: line.direction,
          qty: String(line.quantity ?? 0),
          unitCost: String(lineUnitCost(line)),
          status: 'PENDING',
        });
      }

      if (hasCode) {
        if (!(Number(line.quantity) > 0)) {
          throw new BadRequestException(
            'Dòng hóa đơn không có số lượng nên không ghi kho được.',
          );
        }
        const item = await this.matcher.requireItem(m, dto.itemCode!);
        const sameOffset = this.offsets.same(link, item.itemCode, dto);
        if (!sameOffset) await this.offsets.release(m, link, invoice, actor);
        // Dòng thay thế: kho hóa đơn theo món ghi trên hóa đơn, tài khoản và phần bù theo hàng thực
        const stockCode = dto.substitute
          ? await this.matcher.invoiceItemCode(m, line, item, dto)
          : null;
        const unchanged =
          link.itemCode === item.itemCode &&
          (link.invoiceItemCode ?? null) === stockCode &&
          (link.status === 'POSTED' || link.status === 'MATCHED');
        if (!unchanged) {
          await this.mustReverse(m, link, invoice, actor);
          link.itemCode = item.itemCode;
          link.invoiceItemCode = stockCode;
          link.qty = String(line.quantity);
          link.unitCost = String(lineUnitCost(line));
          link.status = 'MATCHED';
          link.note = null;
        }
        link.matchedBy = 'MANUAL';
        link.isSubstitute = Boolean(dto.substitute);
        // Tên trên hóa đơn học về mã kho hóa đơn theo dõi: dòng thay thế là món ghi trên hóa đơn
        await this.matcher.learnAlias(
          m,
          line,
          stockCode ?? item.itemCode,
          actor,
        );
        if (!sameOffset) await this.offsets.apply(m, link, invoice, dto, actor);
      } else {
        await this.offsets.release(m, link, invoice, actor);
        link.isSubstitute = false;
        await this.mustReverse(m, link, invoice, actor);
        link.itemCode = null;
        link.invoiceItemCode = null;
        link.matchedBy = dto.ignored ? 'MANUAL' : null;
        link.status = dto.ignored ? 'IGNORED' : 'PENDING';
        link.note = null;
      }
      if (link.status === 'PENDING') {
        // Về chờ ghép: bỏ bản ghi liên kết để dòng lại được tự ghép ở lần quét sau
        if (link.id) await m.delete(InvoiceItemLinkGarage, { id: link.id });
      } else {
        link.updatedBy = actor;
        await m.save(InvoiceItemLinkGarage, link);
      }
      await this.syncInvoice(m, line.invoiceId, actorId, false);
    });
    if (invoiceId) await this.published([invoiceId], actorId);
  }

  /** Trước khi đổi mã hoặc bỏ ghép: số đã ghi sổ phải đảo được, không thì dừng và báo lý do. */
  private async mustReverse(
    m: EntityManager,
    link: InvoiceItemLinkGarage,
    invoice: InvoiceRow,
    actor: string | null,
  ): Promise<void> {
    if (link.status !== 'POSTED') return;
    await this.reverse(m, link, invoice, actor);
    if (link.status === 'POSTED') {
      throw new BadRequestException(
        link.note ?? 'Không đảo được số đã ghi kho hóa đơn của dòng này.',
      );
    }
  }

  private async syncInvoice(
    m: EntityManager,
    invoiceId: string,
    actorId: string | null,
    autoMatch: boolean,
  ): Promise<InvoiceStockSyncResult> {
    const result = emptyResult();
    if (autoMatch) await lockInvoice(m, invoiceId);
    const invoice = await loadInvoice(m, invoiceId);
    if (!invoice) return result;
    if (autoMatch && !invoice.isDeleted) {
      result.matched = await this.matcher.autoMatch(m, [invoiceId]);
    }
    const actor = validUuid(actorId);
    const enabledFrom = this.enabledFrom();
    let links = await m.find(InvoiceItemLinkGarage, { where: { invoiceId } });
    if (enabledFrom) {
      links = await this.reconcileLines(m, invoice, links, actor, result);
    }
    await this.offsets.reconcile(m, invoice, links, actor);
    const plan = planInvoiceStock({
      direction: invoice.direction,
      invoiceDate: invoice.invoiceDate,
      taxInvoiceStatus: invoice.taxInvoiceStatus,
      invoiceDeleted: invoice.isDeleted,
      enabledFrom,
      links,
    });
    for (const step of plan.steps) {
      const link = links.find((row) => row.id === step.linkId)!;
      if (step.action === 'REVERSE') {
        await this.reverse(m, link, invoice, actor);
        if (link.status !== 'POSTED') result.reversed += 1;
      } else {
        await this.post(m, link, invoice, actor);
        if (link.status === 'POSTED') result.posted += 1;
        else if (link.status === 'SHORT') result.short += 1;
      }
      await m.save(InvoiceItemLinkGarage, link);
    }
    return result;
  }

  /**
   * Đối chiếu liên kết với dòng hóa đơn hiện có (hóa đơn có thể đã được sửa tay hoặc đồng bộ lại).
   * Dòng đã mất: đảo số đã ghi rồi bỏ liên kết. Số lượng đổi: đảo, cập nhật số lượng và đơn giá, để lần lập
   * kế hoạch ngay sau đó ghi lại. Không đảo được (hàng đã bán hết) thì giữ nguyên kèm ghi chú.
   */
  private async reconcileLines(
    m: EntityManager,
    invoice: InvoiceRow,
    links: InvoiceItemLinkGarage[],
    actor: string | null,
    result: InvoiceStockSyncResult,
  ): Promise<InvoiceItemLinkGarage[]> {
    if (links.length === 0) return links;
    const lines = new Map<string, InvoiceLineRow>(
      (await this.matcher.findInvoiceLines(m, invoice.id)).map((line) => [
        line.id,
        line,
      ]),
    );
    const kept: InvoiceItemLinkGarage[] = [];
    const current = await this.matcher.rebindOrphans(
      m,
      links,
      new Set(lines.keys()),
    );
    for (const link of current) {
      const line = lines.get(link.invoiceItemId);
      if (line && sameQty(line.quantity, link.qty)) {
        kept.push(link);
        continue;
      }
      if (link.status === 'POSTED') {
        await this.reverse(m, link, invoice, actor);
        if (link.status === 'POSTED') {
          await m.save(InvoiceItemLinkGarage, link);
          kept.push(link);
          continue;
        }
        result.reversed += 1;
      }
      if (!line) {
        // Phần bù phiếu nhập phải gỡ được trước khi bỏ liên kết, không thì giữ lại kèm ghi chú
        if (await this.offsets.tryRelease(m, link, invoice, actor)) {
          await m.delete(InvoiceItemLinkGarage, { id: link.id });
        } else {
          await m.save(InvoiceItemLinkGarage, link);
          kept.push(link);
        }
        continue;
      }
      link.qty = String(line.quantity ?? 0);
      if (invoice.direction === 'IN')
        link.unitCost = String(lineUnitCost(line));
      if (link.status === 'SHORT') link.status = 'MATCHED';
      await m.save(InvoiceItemLinkGarage, link);
      kept.push(link);
    }
    return kept;
  }

  /** Ghi một dòng vào sổ trong savepoint: sổ từ chối (bán vượt tồn) thì dòng ở `SHORT`, không hỏng cả hóa đơn. */
  private async post(
    m: EntityManager,
    link: InvoiceItemLinkGarage,
    invoice: InvoiceRow,
    actor: string | null,
  ): Promise<void> {
    let item: Awaited<ReturnType<InvoiceItemMatchService['requireItem']>>;
    try {
      item = await this.matcher.requireItem(m, stockCodeOf(link)!);
    } catch (error) {
      // Mã hàng đã ngừng dùng: dòng giữ nguyên kèm lý do, các dòng khác của hóa đơn vẫn chạy
      if (!(error instanceof BadRequestException)) throw error;
      link.note = error.message;
      return;
    }
    const postingId = randomUUID();
    const incoming = invoice.direction === 'IN';
    try {
      const [posted] = await m.transaction((savepoint) =>
        this.engine.post(
          savepoint,
          LEDGER,
          this.context(postingId, invoice, actor),
          [
            {
              itemCode: item.itemCode,
              itemName: item.itemName,
              unit: item.unit ?? 'Cái',
              qty: Number(link.qty),
              direction: incoming ? 'IN' : 'OUT',
              transactionType: incoming ? 'RECEIPT' : 'ISSUE',
              unitCost: incoming ? Number(link.unitCost) : null,
            },
          ],
        ),
      );
      link.status = 'POSTED';
      link.postingId = postingId;
      link.note = null;
      if (!incoming) link.unitCost = String(posted.appliedUnitCost);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      link.status = 'SHORT';
      link.postingId = null;
      link.note = error.message;
    }
  }

  /** Đảo số đã ghi của một dòng. Hóa đơn mua mà hàng đã bán hết thì không đảo được: giữ `POSTED` kèm ghi chú. */
  private async reverse(
    m: EntityManager,
    link: InvoiceItemLinkGarage,
    invoice: InvoiceRow,
    actor: string | null,
  ): Promise<void> {
    if (!link.postingId) {
      link.status = 'MATCHED';
      return;
    }
    try {
      await m.transaction((savepoint) =>
        this.engine.reverse(
          savepoint,
          LEDGER,
          this.context(link.postingId!, invoice, actor),
        ),
      );
      link.status = 'MATCHED';
      link.postingId = null;
      link.note = null;
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      link.note = error.message;
    }
  }

  private context(
    postingId: string,
    invoice: InvoiceRow,
    actor: string | null,
  ) {
    return {
      branchId: null,
      documentType: GARAGE_INVOICE_STOCK_DOCUMENT,
      documentId: postingId,
      transactionDate: new Date(invoice.invoiceDate),
      createdBy: actor,
    };
  }
}
