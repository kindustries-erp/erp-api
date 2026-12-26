import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  AbstractProcurementOrderFulfilmentService,
  type FulfilmentItem,
} from '@/v2/core/data/procurement-orders/services/abstract-procurement-order-fulfilment.service';
import { ProcurementOrder } from '../entities/procurement-order.entity';
import { ProcurementOrderLine } from '../entities/procurement-order-line.entity';
import { ProcurementOrderAcceptance } from '../entities/procurement-order-acceptance.entity';
import {
  assertInvoiceStatusFits,
  assetLineCosts,
  receivedAssetAmount,
  receivedAtOf,
} from '../helpers/asset-lines.rules';

export type ReceiptInvoiceStatus = 'PENDING' | 'NONE';

/** Mục nhận kèm giá gốc và tình trạng hóa đơn, do `acceptItems` tính. */
interface PricedItem extends FulfilmentItem {
  amount?: number | null;
  invoiceStatus: ReceiptInvoiceStatus;
  acceptedAt?: Date;
}

const VOID_WITH_ASSET = 'Hủy theo lần nhận tài sản';

@Injectable()
export class ProcurementOrderFulfilmentService extends AbstractProcurementOrderFulfilmentService<
  ProcurementOrder,
  ProcurementOrderLine,
  ProcurementOrderAcceptance
> {
  protected readonly headerEntity = ProcurementOrder;
  protected readonly lineEntity = ProcurementOrderLine;
  protected readonly acceptanceEntity = ProcurementOrderAcceptance;
  protected readonly lineForeignKey = 'orderId' as const;

  constructor(dataSource: DataSource) {
    super(dataSource);
  }

  /**
   * Xác nhận đã nhận tài sản hoặc nghiệm thu dịch vụ. Giá gốc của lần nhận tài sản gồm phần chi phí kèm theo;
   * dòng chi phí kèm theo tự hoàn tất khi mọi dòng tài sản đã nhận đủ, không nhận riêng.
   */
  async acceptItems(
    manager: EntityManager,
    orderId: string,
    actorId: string,
    items: FulfilmentItem[],
    invoiceStatus: ReceiptInvoiceStatus,
    receivedDate?: string,
  ): Promise<void> {
    const acceptedAt = receivedAtOf(receivedDate);
    if (new Set(items.map((i) => i.orderLineId)).size !== items.length) {
      throw new BadRequestException('Mỗi dòng chỉ nhận một lần trong một lượt');
    }
    const header = await this.lockHeader(manager, orderId);
    assertInvoiceStatusFits(invoiceStatus, header.supplierInvoiceId);
    const lines = await this.lockLines(manager, orderId);
    const active = await this.activeAcceptances(manager, orderId);
    if (active.some((a) => a.invoiceStatus !== invoiceStatus)) {
      throw new ConflictException(
        'Các lần nhận của một đơn phải cùng tình trạng hóa đơn',
      );
    }
    const costs = assetLineCosts(lines);
    const qtyOf = new Map(items.map((i) => [i.orderLineId, i.qty]));

    const priced = items.map((item): PricedItem => {
      const line = lines.find((l) => l.id === item.orderLineId);
      if (line?.lineType === 'ASSET_COST') {
        throw new ConflictException(
          'Chi phí kèm theo tự hoàn tất khi nhận đủ tài sản, không nhận riêng',
        );
      }
      if (line?.lineType !== 'ASSET') return { ...item, invoiceStatus };
      if (!Number.isInteger(item.qty)) {
        throw new BadRequestException('Số lượng tài sản phải là số nguyên');
      }
      return {
        ...item,
        invoiceStatus,
        amount: receivedAssetAmount({
          lineCost: costs.get(line.id) ?? 0,
          qtyOrdered: Number(line.qtyOrdered),
          qtyBefore: Number(line.qtyFulfilled),
          qty: item.qty,
          amountBefore: active
            .filter((a) => a.orderLineId === line.id)
            .reduce((sum, a) => sum + Number(a.amount ?? 0), 0),
        }),
      };
    });

    const assets = lines.filter((l) => l.lineType === 'ASSET');
    const complete =
      assets.length > 0 &&
      assets.every(
        (l) =>
          Number(l.qtyFulfilled) + (qtyOf.get(l.id) ?? 0) >=
          Number(l.qtyOrdered) - 1e-9,
      );
    if (complete) {
      for (const line of lines) {
        const left = Number(line.qtyOrdered) - Number(line.qtyFulfilled);
        if (line.lineType === 'ASSET_COST' && left > 0) {
          priced.push({
            orderLineId: line.id,
            qty: left,
            note: 'Đã cộng vào giá gốc tài sản',
            invoiceStatus,
          });
        }
      }
    }
    await this.accept(
      manager,
      orderId,
      actorId,
      priced.map((item) => ({ ...item, acceptedAt })),
    );
  }

  /** Hủy một lần nhận tài sản thì mở lại luôn các dòng chi phí kèm theo đã tự hoàn tất. */
  async voidAcceptance(
    manager: EntityManager,
    orderId: string,
    acceptanceId: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    await this.lockHeader(manager, orderId);
    const lines = await this.lockLines(manager, orderId);
    const active = await this.activeAcceptances(manager, orderId);
    const typeOf = (a: ProcurementOrderAcceptance | undefined) =>
      lines.find((l) => l.id === a?.orderLineId)?.lineType;
    const target = active.find((a) => a.id === acceptanceId);
    if (typeOf(target) === 'ASSET_COST') {
      throw new ConflictException(
        'Chi phí kèm theo đi cùng tài sản, hãy hủy lần nhận tài sản',
      );
    }
    await super.voidAcceptance(manager, orderId, acceptanceId, actorId, reason);
    if (typeOf(target) !== 'ASSET') return;
    for (const cost of active.filter((a) => typeOf(a) === 'ASSET_COST')) {
      await super.voidAcceptance(
        manager,
        orderId,
        cost.id,
        actorId,
        VOID_WITH_ASSET,
      );
    }
  }

  protected acceptanceFields(item: FulfilmentItem): Record<string, unknown> {
    const { amount, invoiceStatus, acceptedAt } = item as PricedItem;
    return {
      invoiceStatus: invoiceStatus ?? 'PENDING',
      amount: amount == null ? null : String(amount),
      ...(acceptedAt && { acceptedAt }),
    };
  }

  protected acceptanceForeignKey(): string {
    return 'orderId';
  }

  private activeAcceptances(
    manager: EntityManager,
    orderId: string,
  ): Promise<ProcurementOrderAcceptance[]> {
    return manager.find(ProcurementOrderAcceptance, {
      where: { orderId, isVoided: false },
      order: { acceptedAt: 'ASC' },
    });
  }
}
