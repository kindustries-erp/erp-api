import { randomUUID } from 'crypto';

import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { StockMovementEngineService } from '@/v2/core/flows/inventory-movements';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER as REAL_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { onSiteWarehouseIds } from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import type { UpdateInvoiceItemLinkDto } from '../dto/invoice-stock.dto';
import { InvoiceItemLinkGarage } from '../entities/invoice-item-link-garage.entity';
import { isInvoiceStockValid } from '../helpers/invoice-stock.planner';
import type { InvoiceRow } from '../helpers/invoice-stock.queries';
import {
  NO_INVOICE_ON_HAND_SQL,
  OFFSET_CANDIDATES_SQL,
  RECEIPT_LINE_SQL,
  RECEIPT_OFFSETS_SQL,
} from '../helpers/receipt-offset.sql';

/** Loại chứng từ trong sổ kho thật của một lần chuyển ngăn Y=0 sang Y=1 do hóa đơn bù. */
export const GARAGE_INVOICE_OFFSET_DOCUMENT = 'GARAGE_INVOICE_OFFSET';

const EPS = 0.0005;

interface ReceiptLineRow {
  id: string;
  receiptId: string;
  receiptNo: string;
  receiptDate: string;
  supplierName: string | null;
  branchId: string | null;
  branchName: string | null;
  status: string;
  itemCode: string | null;
  itemName: string;
  unit: string | null;
  qtyReceived: string;
  unitCost: string;
  hasInvoice: boolean | null;
  usedQty: string;
  onHandNoInvoice?: string;
  sameSupplier?: boolean;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const laterDate = (a: string, b: string): Date => new Date(a > b ? a : b);

/**
 * Dòng hóa đơn thay thế bù cho một dòng phiếu nhập không hóa đơn. Phần hàng còn trong ngăn Y=0 được chuyển
 * sang ngăn Y=1 của sổ kho thật, giữ nguyên giá vốn. Phần đã xuất khỏi kho (phiếu dịch vụ dùng trước khi hóa
 * đơn về) không còn gì để chuyển: ghi ở `offset_issued_qty`, bút toán hóa đơn chuyển phần đó giữa hai sổ.
 * Mỗi lần bù là một chứng từ `GARAGE_INVOICE_OFFSET` có id riêng (`offset_posting_id`, có cả khi không chuyển
 * ngăn dòng nào), gỡ bù thì đảo chứng từ đó.
 */
@Injectable()
export class InvoiceReceiptOffsetService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly engine: StockMovementEngineService,
  ) {}

  /** Yêu cầu trong `dto` có trùng với phần bù đang có của liên kết không (khỏi đảo rồi ghi lại). */
  same(
    link: InvoiceItemLinkGarage,
    itemCode: string,
    dto: UpdateInvoiceItemLinkDto,
  ): boolean {
    // Gửi dòng phiếu nhập mà chưa đánh dấu thay thế là yêu cầu sai: để `apply` từ chối
    if (dto.offsetReceiptLineId && !dto.substitute) return false;
    const wanted = dto.offsetReceiptLineId ?? null;
    if (link.itemCode !== itemCode) return false;
    if ((link.offsetReceiptLineId ?? null) !== wanted) return false;
    if (!wanted) return !link.offsetPostingId;
    return (
      Boolean(link.offsetPostingId) &&
      Math.abs(Number(link.offsetQty) - Number(dto.offsetQty)) < EPS
    );
  }

  /** Gỡ phần bù của liên kết: đảo chứng từ chuyển ngăn. Không đảo được (hàng Y=1 đã xuất) thì 400. */
  async release(
    m: EntityManager,
    link: InvoiceItemLinkGarage,
    invoice: InvoiceRow,
    actor: string | null,
  ): Promise<void> {
    if (link.offsetPostingId) {
      try {
        await m.transaction((savepoint) =>
          this.engine.reverse(savepoint, REAL_LEDGER, {
            branchId: null,
            documentType: GARAGE_INVOICE_OFFSET_DOCUMENT,
            documentId: link.offsetPostingId!,
            transactionDate: new Date(invoice.invoiceDate),
            createdBy: actor,
          }),
        );
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        throw new BadRequestException(
          `Không gỡ được phần bù phiếu nhập: ${error.message}`,
        );
      }
    }
    link.offsetReceiptLineId = null;
    link.offsetQty = null;
    link.offsetIssuedQty = null;
    link.offsetPostingId = null;
  }

  /** Như `release` nhưng không ném lỗi nghiệp vụ: không gỡ được thì ghi lý do vào ghi chú. Trả `true` nếu đã gỡ. */
  async tryRelease(
    m: EntityManager,
    link: InvoiceItemLinkGarage,
    invoice: InvoiceRow,
    actor: string | null,
  ): Promise<boolean> {
    try {
      await this.release(m, link, invoice, actor);
      return true;
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      link.note = error.message;
      return false;
    }
  }

  /** Bù theo `dto` (đã ghép mã thực và đánh dấu thay thế). Sai điều kiện thì 400. */
  async apply(
    m: EntityManager,
    link: InvoiceItemLinkGarage,
    invoice: InvoiceRow,
    dto: UpdateInvoiceItemLinkDto,
    actor: string | null,
  ): Promise<void> {
    if (!dto.offsetReceiptLineId) return;
    const fail = (message: string): never => {
      throw new BadRequestException(message);
    };
    if (!dto.substitute)
      fail('Chỉ dòng đánh dấu thay cho hàng khác mới bù được phiếu nhập.');
    if (invoice.direction !== 'IN')
      fail('Chỉ hóa đơn mua vào mới bù được phiếu nhập.');
    if (!isInvoiceStockValid({ ...invoice, invoiceDeleted: invoice.isDeleted }))
      fail('Hóa đơn không còn hiệu lực nên không bù được phiếu nhập.');
    const qty = Number(dto.offsetQty);
    if (!(qty > 0)) fail('Nhập số lượng bù lớn hơn 0.');
    if (qty > Number(link.qty) + EPS)
      fail('Số lượng bù vượt số lượng của dòng hóa đơn.');

    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `garage-receipt-offset:${dto.offsetReceiptLineId}`,
    ]);
    const rows = (await m.query(RECEIPT_LINE_SQL, [
      link.invoiceItemId,
      dto.offsetReceiptLineId,
    ])) as ReceiptLineRow[];
    const row = rows[0] ?? fail('Không tìm thấy dòng phiếu nhập.');
    if (row.status !== 'POSTED')
      fail('Phiếu nhập chưa ghi sổ hoặc đã hủy nên không bù được.');
    if (row.hasInvoice !== false)
      fail('Dòng phiếu nhập này đã khai có hóa đơn, không cần bù.');
    if ((row.itemCode ?? '').toUpperCase() !== link.itemCode?.toUpperCase())
      fail(
        `Dòng phiếu nhập là mã ${row.itemCode ?? row.itemName}, khác mã đã ghép ${link.itemCode}.`,
      );
    const remaining = Number(row.qtyReceived) - Number(row.usedQty);
    if (qty > remaining + EPS)
      fail(`Dòng phiếu nhập chỉ còn ${remaining} chưa được bù.`);

    const itemCode = row.itemCode || row.itemName;
    const [stock] = (await m.query(NO_INVOICE_ON_HAND_SQL, [
      itemCode,
      row.branchId,
    ])) as { onHand: string; movedAway: string; used: string }[];
    // Chỉ chuyển ngăn phần còn trong kho; phần đã xuất chuyển sổ qua bút toán hóa đơn
    const moveQty = round3(Math.min(qty, Math.max(0, Number(stock?.onHand))));
    const issuedQty = round3(qty - moveQty);
    // Hàng đã điều chuyển đi chưa hề xuất dùng: không chuyển giá vốn sang sổ có hóa đơn cho phần đó được.
    if (Number(stock?.movedAway) > 0 && issuedQty > Number(stock.used) + EPS)
      fail(
        `Kho của chi nhánh nhập chỉ còn ${moveQty}, đã xuất dùng ${Number(stock.used)}; phần còn lại đang chuyển hoặc đã sang chi nhánh khác. Hãy chuyển hàng về trước hoặc giảm số lượng bù.`,
      );

    const postingId = randomUUID();
    const ctx = {
      branchId: row.branchId,
      documentType: GARAGE_INVOICE_OFFSET_DOCUMENT,
      documentId: postingId,
      transactionDate: laterDate(invoice.invoiceDate, row.receiptDate),
      createdBy: actor,
    };
    const base = {
      itemCode,
      itemName: row.itemName,
      unit: row.unit || 'Cái',
      qty: moveQty,
      transactionType: 'ADJUSTMENT' as const,
    };
    const warehouseOrder =
      moveQty > 0 ? await onSiteWarehouseIds(m, row.branchId) : [];
    try {
      if (moveQty > 0)
        await m.transaction(async (savepoint) => {
          const [out] = await this.engine.post(savepoint, REAL_LEDGER, ctx, [
            {
              ...base,
              direction: 'OUT',
              invoiceFlag: 0,
              // Hàng nằm ở kho nào cũng đổi ngăn được, kể cả kho hàng lỗi.
              warehouseOrder,
            },
          ]);
          await this.engine.post(
            savepoint,
            REAL_LEDGER,
            ctx,
            out.allocations.map((part) => ({
              ...base,
              qty: part.qty,
              warehouseId: part.warehouseId,
              direction: 'IN' as const,
              invoiceFlag: 1 as const,
              unitCost: part.unitCost,
            })),
          );
        });
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      fail(`Không chuyển được hàng sang ngăn có hóa đơn: ${error.message}`);
    }
    link.offsetReceiptLineId = row.id;
    link.offsetQty = String(qty);
    link.offsetIssuedQty = issuedQty > 0 ? String(issuedQty) : null;
    link.offsetPostingId = postingId;
  }

  /**
   * Sau khi hóa đơn đổi: gỡ phần bù không còn đúng (hóa đơn hết hiệu lực, dòng hóa đơn mất, hoặc số lượng
   * dòng giảm xuống dưới số đã bù). Không gỡ được thì giữ nguyên kèm ghi chú.
   */
  async reconcile(
    m: EntityManager,
    invoice: InvoiceRow,
    links: InvoiceItemLinkGarage[],
    actor: string | null,
  ): Promise<void> {
    const offsets = links.filter((link) => link.offsetPostingId);
    if (offsets.length === 0) return;
    const valid = isInvoiceStockValid({
      ...invoice,
      invoiceDeleted: invoice.isDeleted,
    });
    const lineIds = new Set(
      (
        (await m.query(
          `SELECT "id" FROM "finance_invoice_items" WHERE "invoice_id" = $1`,
          [invoice.id],
        )) as { id: string }[]
      ).map((row) => row.id),
    );
    for (const link of offsets) {
      const stale =
        !valid ||
        !lineIds.has(link.invoiceItemId) ||
        Number(link.offsetQty) > Number(link.qty) + EPS;
      if (!stale) continue;
      await this.tryRelease(m, link, invoice, actor);
      await m.save(InvoiceItemLinkGarage, link);
    }
  }

  /** Dòng phiếu nhập không hóa đơn có thể bù cho một dòng hóa đơn đã biết mã hàng thực. */
  async candidates(invoiceItemId: string, itemCode: string) {
    const rows = (await this.dataSource.query(OFFSET_CANDIDATES_SQL, [
      invoiceItemId,
      itemCode.trim(),
    ])) as ReceiptLineRow[];
    return {
      items: rows.map((row) => {
        const remaining = Number(row.qtyReceived) - Number(row.usedQty);
        const onHand = Number(row.onHandNoInvoice ?? 0);
        return {
          id: row.id,
          receiptId: row.receiptId,
          receiptNo: row.receiptNo,
          receiptDate: row.receiptDate,
          supplierName: row.supplierName,
          branchName: row.branchName,
          itemCode: row.itemCode,
          itemName: row.itemName,
          unit: row.unit,
          qtyReceived: Number(row.qtyReceived),
          unitCost: Number(row.unitCost),
          remainingQty: remaining,
          onHandNoInvoice: onHand,
          /** Số tối đa bù được: phần chưa bù của dòng, kể cả hàng đã xuất khỏi kho. */
          maxOffsetQty: Math.max(0, remaining),
          /** Trong phần chưa bù, số đã xuất khỏi ngăn không hóa đơn (bù thì chỉ chuyển sổ, không chuyển ngăn). */
          issuedQty: Math.max(0, round3(remaining - Math.max(0, onHand))),
          sameSupplier: Boolean(row.sameSupplier),
        };
      }),
    };
  }

  /** Các dòng hóa đơn đang bù cho từng dòng của một phiếu nhập. */
  async byReceipt(receiptId: string) {
    const rows = (await this.dataSource.query(RECEIPT_OFFSETS_SQL, [
      [receiptId],
    ])) as {
      receiptLineId: string;
      qty: string;
      issuedQty: string;
      invoiceId: string;
      invoiceNo: string;
      invoiceDate: string;
      sellerName: string | null;
    }[];
    return {
      items: rows.map((row) => ({
        ...row,
        qty: Number(row.qty),
        issuedQty: Number(row.issuedQty),
      })),
    };
  }
}
