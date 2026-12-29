import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AbstractStockLineVoucherCommandService,
  type PostedStockLine,
  type StockAllocation,
  type StockDirection,
  type StockDocumentContext,
  type StockInvoiceFlag,
  StockMovementEngineService,
  type StockTransactionType,
  type StockVoucherAction,
  type StockVoucherActor,
  type StockVoucherTransitions,
} from '@/v2/core/flows/inventory-movements';
import type { BaseCreateStockVoucherLineDto } from '@/v2/core/flows/inventory-movements/dto/base-stock-voucher-line.dto';
import { ApprovalEventService } from '@/v2/modules/approval-management/services/approval-event.service';
import { resolveGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import {
  GARAGE_STOCK_VOUCHER_PREFIX,
  INVENTORY_MOVEMENTS_GARAGE_LEDGER,
} from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { GarageLineItemResolver } from '@/v2/modules/items-garage/services/garage-line-item-resolver.service';
import {
  findSelectableWarehouse,
  transitWarehouseId,
} from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import { assertReceivedGoodsUnused } from '../helpers/transfer-reverse-guard.helper';
import { InventoryMovementsGarageTransferLine } from '../entities/inventory-movements-garage-transfer-line.entity';
import { InventoryMovementsGarageTransfer } from '../entities/inventory-movements-garage-transfer.entity';

export const GARAGE_STOCK_TRANSFER_DOCUMENT = 'GARAGE_STOCK_TRANSFER';

/** Hàng đã gửi của một phiếu, theo mã và ngăn hóa đơn, đọc từ sổ kho. */
interface SentPart {
  itemCode: string;
  invoiceFlag: StockInvoiceFlag;
  qty: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const isCrossBranch = (t: InventoryMovementsGarageTransfer): boolean =>
  t.branchId !== t.toBranchId;

/**
 * Nghiệp vụ phiếu điều chuyển kho. Cùng chi nhánh chỉ đổi số lượng giữa hai kho. Khác chi nhánh: lúc gửi hàng
 * sang kho Hàng đang chuyển của bên gửi (giá trị vẫn ở bên gửi), lúc nhận mới xuất khỏi chi nhánh gửi theo giá
 * vốn của bên gửi và nhập vào chi nhánh nhận đúng giá đó, giữ nguyên ngăn hóa đơn.
 */
@Injectable()
export class InventoryMovementsGarageTransferCommandService extends AbstractStockLineVoucherCommandService<
  InventoryMovementsGarageTransfer,
  InventoryMovementsGarageTransferLine
> {
  protected readonly headerEntity = InventoryMovementsGarageTransfer;
  protected readonly lineEntity = InventoryMovementsGarageTransferLine;
  protected readonly docType = GARAGE_STOCK_TRANSFER_DOCUMENT;
  protected readonly ledger = INVENTORY_MOVEMENTS_GARAGE_LEDGER;
  protected readonly voucherPrefix = GARAGE_STOCK_VOUCHER_PREFIX.transfer;
  protected readonly transactionType: StockTransactionType = 'TRANSFER';
  protected override readonly transitions: StockVoucherTransitions = {
    send: { from: ['DRAFT'], to: 'SENT' },
    post: { from: ['DRAFT', 'SENT'], to: 'POSTED' },
    cancel: { from: ['SENT', 'POSTED'], to: 'CANCELLED' },
  };

  constructor(
    dataSource: DataSource,
    events: ApprovalEventService,
    engine: StockMovementEngineService,
    private readonly itemResolver: GarageLineItemResolver,
  ) {
    super(dataSource, events, engine);
  }

  protected async resolveBranchId(
    manager: EntityManager,
    branchId: string | null,
  ): Promise<string> {
    return (await resolveGarageBranch(manager, branchId)).branchId;
  }

  protected prepareLines(
    manager: EntityManager,
    lines: BaseCreateStockVoucherLineDto[],
  ): Promise<BaseCreateStockVoucherLineDto[]> {
    return this.itemResolver.resolveLines(manager, lines, { create: false });
  }

  protected resolveDirection(): StockDirection {
    return 'OUT';
  }

  /** Hai kho phải đang dùng, đúng chi nhánh và khác nhau; ghi lại tuyến chuyển để hiển thị. */
  protected override async prepareHeader(
    manager: EntityManager,
    header: InventoryMovementsGarageTransfer,
  ): Promise<void> {
    const from = await resolveGarageBranch(manager, header.branchId);
    const to = await resolveGarageBranch(
      manager,
      header.toBranchId || header.branchId,
    );
    header.toBranchId = to.branchId;
    if (header.fromWarehouseId === header.toWarehouseId) {
      throw new BadRequestException('Kho gửi và kho nhận phải khác nhau.');
    }
    const source = await findSelectableWarehouse(
      manager,
      header.branchId,
      header.fromWarehouseId,
    );
    const target = await findSelectableWarehouse(
      manager,
      header.toBranchId,
      header.toWarehouseId,
    );
    if (!source || !target) {
      throw new BadRequestException(
        `${source ? 'Kho nhận' : 'Kho gửi'} không thuộc chi nhánh đã chọn hoặc đã ngừng dùng. Hãy chọn lại kho.`,
      );
    }
    header.routeLabel = isCrossBranch(header)
      ? `${from.branchName} · ${source.name} → ${to.branchName} · ${target.name}`
      : `${source.name} → ${target.name}`;
  }

  protected override async beforeTransition(
    manager: EntityManager,
    header: InventoryMovementsGarageTransfer,
    action: StockVoucherAction,
    actor: StockVoucherActor,
  ): Promise<void> {
    const cross = isCrossBranch(header);
    // Nhận và hủy phiếu khác chi nhánh khóa tồn của hai chi nhánh: xếp hàng để hai phiếu ngược chiều không khóa chéo.
    if (cross && action !== 'send') {
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtext('garage-branch-transfer'))`,
      );
    }
    const ctx: StockDocumentContext = {
      branchId: header.branchId,
      documentType: this.docType,
      documentId: header.id,
      transactionDate: header.voucherDate,
      createdBy: actor.id,
    };
    if (action === 'cancel') {
      if (cross && header.status === 'POSTED') {
        await assertReceivedGoodsUnused(manager, this.docType, header.id);
      }
      // Phiếu đã nhận ghi sổ lần hai vào ngày nhận: đảo từ ngày đó để thẻ kho không trừ trước khi có hàng.
      await this.engine.reverse(manager, this.ledger, {
        ...ctx,
        transactionDate: header.receivedAt ?? header.voucherDate,
      });
      return;
    }
    if (header.status === 'SENT') {
      await this.receive(manager, header, ctx);
      return;
    }
    if (cross !== (action === 'send')) {
      throw new BadRequestException(
        cross
          ? 'Phiếu chuyển sang chi nhánh khác phải gửi hàng trước, bên nhận xác nhận sau.'
          : 'Phiếu chuyển trong chi nhánh ghi sổ thẳng, không có bước gửi.',
      );
    }
    await this.prepareHeader(manager, header);
    const lines = await this.linesOf(manager, header.id);
    const target = cross
      ? await transitWarehouseId(manager, header.branchId)
      : header.toWarehouseId;
    const moved = await this.engine.moveBetweenWarehouses(
      manager,
      this.ledger,
      ctx,
      lines.map((line) => ({
        itemCode: line.itemCode,
        qty: Number(line.qty),
        fromWarehouseId: header.fromWarehouseId,
        toWarehouseId: target,
      })),
    );
    await this.saveCosts(manager, header, lines, moved);
  }

  /** Bên nhận xác nhận: giá trị hàng rời chi nhánh gửi, vào chi nhánh nhận, ngày hạch toán là ngày nhận. */
  private async receive(
    manager: EntityManager,
    header: InventoryMovementsGarageTransfer,
    sent: StockDocumentContext,
  ): Promise<void> {
    const target = await findSelectableWarehouse(
      manager,
      header.toBranchId,
      header.toWarehouseId,
    );
    if (!target) {
      throw new BadRequestException(
        'Kho nhận đã ngừng dùng hoặc đã xóa. Hãy mở lại kho, hoặc hủy phiếu rồi lập phiếu mới.',
      );
    }
    const parts = await this.sentParts(manager, header.id);
    const transit = await transitWarehouseId(manager, header.branchId);
    const ctx = { ...sent, transactionDate: new Date() };
    const base = (part: SentPart) => ({
      itemCode: part.itemCode,
      itemName: part.itemCode,
      unit: 'Cái',
      qty: part.qty,
      invoiceFlag: part.invoiceFlag,
      transactionType: 'TRANSFER_BRANCH' as const,
    });
    const out: PostedStockLine[] = await this.engine.post(
      manager,
      this.ledger,
      ctx,
      parts.map((part) => ({
        ...base(part),
        direction: 'OUT' as const,
        warehouseId: transit,
      })),
    );
    const lines = await this.linesOf(manager, header.id);
    const info = new Map(lines.map((line) => [line.itemCode, line]));
    await this.engine.post(
      manager,
      this.ledger,
      { ...ctx, branchId: header.toBranchId },
      parts.map((part, index) => ({
        ...base(part),
        itemName: info.get(part.itemCode)?.itemName ?? part.itemCode,
        unit: info.get(part.itemCode)?.unit ?? 'Cái',
        direction: 'IN' as const,
        warehouseId: header.toWarehouseId,
        unitCost: out[index].appliedUnitCost,
      })),
    );
    // Giá vốn bên gửi có thể đã đổi từ lúc gửi: phiếu ghi lại giá lúc nhận, khớp với bút toán.
    const value = new Map<string, { qty: number; amount: number }>();
    out.forEach((line) => {
      const sum = value.get(line.itemCode) ?? { qty: 0, amount: 0 };
      sum.qty += line.qty;
      sum.amount += line.appliedAmount;
      value.set(line.itemCode, sum);
    });
    await this.saveCosts(
      manager,
      header,
      lines,
      lines.map((line) => {
        const sum = value.get(line.itemCode);
        const qty = Number(line.qty);
        return [
          {
            invoiceFlag: 0,
            qty,
            unitCost: sum?.qty ? sum.amount / sum.qty : 0,
          },
        ];
      }),
    );
    header.totalAmount = String(
      round2(out.reduce((sum, line) => sum + line.appliedAmount, 0)),
    );
  }

  /** Phần hàng đang nằm trên đường của phiếu: đúng mã, đúng ngăn đã trừ ở kho gửi. */
  private async sentParts(
    manager: EntityManager,
    transferId: string,
  ): Promise<SentPart[]> {
    const rows = (await manager.query(
      `SELECT "item_code" AS "itemCode", "invoice_flag" AS "invoiceFlag",
              SUM("qty_in")::float8 AS "qty"
         FROM "garage_stock_transactions"
        WHERE "document_type" = $1 AND "document_id" = $2
          AND "transaction_type" = 'TRANSFER' AND "qty_in" > 0
        GROUP BY 1, 2 ORDER BY 1, 2`,
      [this.docType, transferId],
    )) as { itemCode: string; invoiceFlag: number; qty: number }[];
    return rows.map((row) => ({
      itemCode: row.itemCode,
      invoiceFlag: Number(row.invoiceFlag) === 1 ? 1 : 0,
      qty: Number(row.qty),
    }));
  }

  private async linesOf(
    manager: EntityManager,
    voucherId: string,
  ): Promise<InventoryMovementsGarageTransferLine[]> {
    const lines = await manager.find(InventoryMovementsGarageTransferLine, {
      where: { voucherId },
      order: { lineNo: 'ASC' },
    });
    if (lines.length === 0) {
      throw new BadRequestException('Phiếu điều chuyển chưa có dòng nào');
    }
    return lines;
  }

  private async saveCosts(
    manager: EntityManager,
    header: InventoryMovementsGarageTransfer,
    lines: InventoryMovementsGarageTransferLine[],
    parts: StockAllocation[][],
  ): Promise<void> {
    let total = 0;
    lines.forEach((line, index) => {
      const amount = round2(
        parts[index].reduce((sum, p) => sum + p.qty * p.unitCost, 0),
      );
      line.amount = String(amount);
      line.unitCost = String(round2(amount / Number(line.qty)));
      total += amount;
    });
    await manager.save(InventoryMovementsGarageTransferLine, lines);
    header.totalAmount = String(round2(total));
  }

  protected override applyFields(
    header: InventoryMovementsGarageTransfer,
    action: StockVoucherAction,
    actor: StockVoucherActor,
  ): void {
    if (action === 'send') {
      Object.assign(header, { sentAt: new Date(), sentBy: actor.id });
    }
    if (action === 'post' && header.status === 'SENT') {
      Object.assign(header, { receivedAt: new Date(), receivedBy: actor.id });
    }
  }
}
