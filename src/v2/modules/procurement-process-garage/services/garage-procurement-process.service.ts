import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { BaseVoucherEngineService } from '@/v2/core/data/goods-receipts/services/base-voucher-engine.service';
import {
  AbstractProcurementFlowService,
  type ProcurementFlowEvent,
} from '@/v2/core/flows/procurement';
import {
  type Balance,
  type FlowCommandMeta,
  type FlowContext,
  type FlowResult,
  issue,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity';
import { GarageGoodsReceiptLine } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt-line.entity';
import { settleReceiptSupplier } from '@/v2/modules/goods-receipts-garage/helpers/garage-receipt-supplier.helper';
import { GarageLineItemResolver } from '@/v2/modules/items-garage/services/garage-line-item-resolver.service';
import { GarageProcurementOrderFulfilmentService } from '@/v2/modules/procurement-orders-garage/services/procurement-order-fulfilment.service';
import { lockOrderBalances } from '../helpers/garage-order-balances.reader';
import {
  assertGoodsUnused,
  assertReceiptMatchesOrder,
  toFulfilmentItems,
  toStockDocument,
  toStockLines,
} from '../helpers/garage-receipt-process.helper';
import { GarageProcurementProcessEventsService } from './garage-procurement-process-events.service';
import { GarageProcurementProcessStockAdapter } from './garage-procurement-process-stock.adapter';

/** Lệnh trên phiếu nhập do module giữ route gọi. */
export interface ReceiptCommand<T> {
  meta: FlowCommandMeta;
  /** Dựng response của phiếu trong transaction đang mở (kết quả được lưu theo khóa idempotency). */
  present: (manager: EntityManager, receipt: GarageGoodsReceipt) => Promise<T>;
}

/** Phần dùng chung của một lệnh; `balances` giữ lại được cả khi bước sau bị chặn. */
interface ReceiptContext extends Pick<
  FlowContext<ProcurementFlowEvent>,
  'manager' | 'emit'
> {
  meta: FlowCommandMeta;
  balances: Balance[];
}

/**
 * Facade luồng nhận hàng garage: khóa phiếu, kiểm trạng thái, rồi để lõi điều phối
 * (đơn mua → sổ garage_stock_* → sự kiện sau commit) trong một transaction.
 * Lệnh trả `FlowResult`: `balances` là số đặt / đã nhận của các dòng đơn mua; lỗi nghiệp vụ ở bất kỳ
 * bước nào thành `issues` (400), 404 ném thẳng.
 */
@Injectable()
export class GarageProcurementProcessService extends AbstractProcurementFlowService {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageProcurementProcessEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    protected readonly fulfilment: GarageProcurementOrderFulfilmentService,
    protected readonly stock: GarageProcurementProcessStockAdapter,
    private readonly voucherEngine: BaseVoucherEngineService,
    private readonly itemResolver: GarageLineItemResolver,
  ) {
    super();
  }

  postReceipt<T>(
    receiptId: string,
    command: ReceiptCommand<T>,
  ): Promise<FlowResult<T | null>> {
    return this.runReceipt(
      'garage-receipt.post',
      { receiptId },
      command,
      (context) => this.postReceiptIn(context, receiptId),
    );
  }

  /**
   * Lưu phiếu (do `save` đảm nhiệm) rồi ghi sổ, cùng một transaction, sự kiện phát sau commit.
   * `payload` là nội dung phiếu và id, để phát hiện khóa idempotency dùng lại cho phiếu khác.
   */
  saveAndPost<T>(
    save: (manager: EntityManager) => Promise<{ id: string }>,
    payload: unknown,
    command: ReceiptCommand<T>,
  ): Promise<FlowResult<T | null>> {
    return this.runReceipt(
      'garage-receipt.save-and-post',
      payload,
      command,
      async (context) => {
        const { id } = await save(context.manager);
        return this.postReceiptIn(context, id);
      },
    );
  }

  cancelReceipt<T>(
    receiptId: string,
    command: ReceiptCommand<T>,
  ): Promise<FlowResult<T | null>> {
    return this.runReceipt(
      'garage-receipt.cancel',
      { receiptId },
      command,
      (context) => this.cancelReceiptIn(context, receiptId),
    );
  }

  /** Vỏ chung của ba lệnh: gom lỗi nghiệp vụ của phiếu, đơn mua, sổ tồn vào `issues`. */
  private runReceipt<T>(
    operation: string,
    payload: unknown,
    { meta, present }: ReceiptCommand<T>,
    work: (context: ReceiptContext) => Promise<GarageGoodsReceipt>,
  ): Promise<FlowResult<T | null>> {
    return this.run<T | null>(
      { operation, meta, payload },
      async ({ manager, emit, issues }) => {
        const context: ReceiptContext = { manager, emit, meta, balances: [] };
        try {
          const receipt = await work(context);
          const data = await present(manager, receipt);
          return { data, balances: context.balances };
        } catch (error) {
          if (
            !(error instanceof BadRequestException) &&
            !(error instanceof ConflictException)
          ) {
            throw error;
          }
          issues.push(issue('RECEIPT_RULE', error.message));
          return { data: null, balances: context.balances };
        }
      },
    );
  }

  /** Thân ghi sổ: dùng chung cho post riêng lẻ và save-and-post. */
  private async postReceiptIn(
    context: ReceiptContext,
    receiptId: string,
  ): Promise<GarageGoodsReceipt> {
    const { manager, emit, meta } = context;
    const receipt = await this.lockReceipt(manager, receiptId);
    this.voucherEngine.validateVoucherTransition(receipt.status, 'post');
    const lines = await this.loadLines(manager, receipt.id);
    if (lines.length === 0) {
      throw new BadRequestException('Phiếu nhập kho chưa có mặt hàng nào');
    }
    await this.fillMissingItemCodes(manager, lines);
    if (receipt.garageProcurementOrderId) {
      context.balances = await lockOrderBalances(manager, receipt, lines, 1);
      await assertReceiptMatchesOrder(manager, receipt, lines);
    }
    // Sau khi đơn mua đã bị khóa ở trên: hai phiếu của một đơn không ghi hai nhà cung cấp khác nhau
    await settleReceiptSupplier(manager, receipt);
    await this.applyReceipt(manager, emit, {
      orderId: receipt.garageProcurementOrderId ?? null,
      items: receipt.garageProcurementOrderId ? toFulfilmentItems(lines) : [],
      stock: {
        ...toStockDocument(receipt, meta.actorId),
        lines: toStockLines(lines, receipt.warehouseId),
      },
    });
    receipt.lines = lines;
    return this.saveStatus(manager, receipt, 'POSTED', meta);
  }

  private async cancelReceiptIn(
    context: ReceiptContext,
    receiptId: string,
  ): Promise<GarageGoodsReceipt> {
    const { manager, emit, meta } = context;
    const receipt = await this.lockReceipt(manager, receiptId);
    this.voucherEngine.validateVoucherTransition(receipt.status, 'cancel');
    if (receipt.status === 'POSTED') {
      const lines = await this.loadLines(manager, receipt.id);
      context.balances = await lockOrderBalances(manager, receipt, lines, -1);
      await assertGoodsUnused(manager, receipt, lines);
      await this.revertReceipt(manager, emit, {
        orderId: receipt.garageProcurementOrderId ?? null,
        items: receipt.garageProcurementOrderId ? toFulfilmentItems(lines) : [],
        stock: toStockDocument(receipt, meta.actorId),
      });
    }
    return this.saveStatus(manager, receipt, 'CANCELLED', meta);
  }

  /** Ghi chú của lệnh (lý do hủy...) lưu ở `extra_data.statusNote`. */
  private saveStatus(
    manager: EntityManager,
    receipt: GarageGoodsReceipt,
    status: 'POSTED' | 'CANCELLED',
    { note }: FlowCommandMeta,
  ): Promise<GarageGoodsReceipt> {
    receipt.status = status;
    if (note) receipt.extraData = { ...receipt.extraData, statusNote: note };
    return manager.save(GarageGoodsReceipt, receipt);
  }

  /**
   * Phiếu nháp cũ có dòng thiếu mã hàng: cấp mã theo danh mục trước khi ghi sổ (sổ tồn từ chối dòng thiếu mã)
   * và lưu mã vào dòng phiếu, cùng transaction với việc ghi sổ.
   */
  private async fillMissingItemCodes(
    manager: EntityManager,
    lines: GarageGoodsReceiptLine[],
  ): Promise<void> {
    const missing = lines.filter((line) => !line.itemCode?.trim());
    if (missing.length === 0) return;
    const resolved = await this.itemResolver.resolveLines(manager, missing);
    missing.forEach((line, index) => {
      line.itemCode = resolved[index].itemCode ?? line.itemCode;
    });
    await manager.save(GarageGoodsReceiptLine, missing);
  }

  /** Khóa phiếu để post/cancel không chạy song song trên cùng một phiếu. */
  private async lockReceipt(
    manager: EntityManager,
    id: string,
  ): Promise<GarageGoodsReceipt> {
    const receipt = await manager.findOne(GarageGoodsReceipt, {
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!receipt) throw new NotFoundException('Không tìm thấy phiếu nhập kho');
    return receipt;
  }

  private loadLines(manager: EntityManager, receiptId: string) {
    return manager.find(GarageGoodsReceiptLine, {
      where: { garageGoodsReceiptId: receiptId },
      order: { lineNo: 'ASC' },
    });
  }
}
