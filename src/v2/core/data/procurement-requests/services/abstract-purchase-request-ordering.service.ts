import { ConflictException, NotFoundException } from '@nestjs/common';
import { EntityManager, EntityTarget, FindOptionsWhere } from 'typeorm';
import { BasePurchaseRequestEntity } from '../entities/base-purchase-request.entity';
import { BasePurchaseRequestLineEntity } from '../entities/base-purchase-request-line.entity';
import {
  PURCHASE_REQUEST_ORDERING_STATUS,
  PURCHASE_REQUEST_STATUS,
  PurchaseRequestStatus,
} from '../contracts/procurement-requests.contract';
import {
  assertOrderable,
  orderingStatusOf,
} from './procurement-request-engine.service';

export interface OrderingItem {
  requestLineId: string;
  qty: number;
  lineType?: 'GOODS' | 'SERVICE' | 'EXPENSE';
}

/** Số lượng lưu cột numeric(18,3): làm tròn 3 chữ số. */
const toQty = (n: number): string => String(Math.round(n * 1000) / 1000);

/**
 * Cổng đặt hàng duy nhất để PO ghi vào PR. Chạy trong transaction của PO,
 * khóa header PR trước, rồi các dòng PR, rồi mới cập nhật số lượng.
 */
export abstract class AbstractPurchaseRequestOrderingService<
  H extends BasePurchaseRequestEntity = BasePurchaseRequestEntity,
  L extends BasePurchaseRequestLineEntity = BasePurchaseRequestLineEntity,
> {
  protected abstract readonly headerEntity: EntityTarget<H>;
  protected abstract readonly lineEntity: EntityTarget<L>;
  protected abstract readonly lineForeignKey: keyof L & string;

  /** Cộng số lượng đã đặt cho các dòng. Kiểm tra không vượt phần còn lại. */
  async reserve(
    manager: EntityManager,
    requestId: string,
    items: OrderingItem[],
  ): Promise<void> {
    const header = await this.lockHeader(manager, requestId);
    const lines = await this.lockLines(manager, requestId);
    if (lines.length === 0) {
      await this.reserveLineless(manager, header, items);
      return;
    }

    for (const item of items) {
      const line = this.findLine(lines, item.requestLineId);
      if (item.lineType && item.lineType !== line.lineType) {
        throw new ConflictException(
          'Loại dòng đơn mua không khớp với dòng đề nghị',
        );
      }
      assertOrderable(
        header.status as PurchaseRequestStatus,
        {
          qtyRequested: Number(line.qtyRequested),
          qtyOrdered: Number(line.qtyOrdered),
        },
        item.qty,
      );
      line.qtyOrdered = toQty(Number(line.qtyOrdered) + item.qty);
    }
    await manager.save(this.lineEntity, lines);
    await this.refreshHeader(manager, header, lines);
  }

  /** Trả lại số lượng khi hủy PO hoặc xóa PO nháp. */
  async release(
    manager: EntityManager,
    requestId: string,
    items: OrderingItem[],
  ): Promise<void> {
    const header = await this.lockHeader(manager, requestId);
    const lines = await this.lockLines(manager, requestId);
    if (lines.length === 0) {
      header.orderingStatus = PURCHASE_REQUEST_ORDERING_STATUS.NONE;
      await manager.save(this.headerEntity, header);
      return;
    }

    for (const item of items) {
      const line = this.findLine(lines, item.requestLineId);
      line.qtyOrdered = toQty(Math.max(0, Number(line.qtyOrdered) - item.qty));
    }
    await manager.save(this.lineEntity, lines);
    await this.refreshHeader(manager, header, lines);
  }

  /** Đề nghị chưa có dòng nào (họ Garage cho phép). PO từ đề nghị này nhập dòng tự do. */
  async isLineless(
    manager: EntityManager,
    requestId: string,
  ): Promise<boolean> {
    const count = await manager.count(this.lineEntity, {
      where: { [this.lineForeignKey]: requestId } as FindOptionsWhere<L>,
    });
    return count === 0;
  }

  /**
   * Đề nghị không có dòng: PO không gắn dòng đề nghị. Chỉ đặt từ đề nghị đã duyệt, mỗi đề nghị
   * một PO còn hiệu lực; có PO thì coi như đã đặt đủ (FULL), PO hủy/xóa thì trả về NONE.
   */
  private async reserveLineless(
    manager: EntityManager,
    header: H,
    items: OrderingItem[],
  ): Promise<void> {
    if (items.length > 0) {
      throw new NotFoundException('Dòng đề nghị không thuộc chứng từ này');
    }
    if (header.status !== PURCHASE_REQUEST_STATUS.APPROVED) {
      throw new ConflictException('Chỉ đặt hàng từ đề nghị đã duyệt');
    }
    if (header.orderingStatus === PURCHASE_REQUEST_ORDERING_STATUS.FULL) {
      throw new ConflictException('Đề nghị không có dòng đã có đơn mua');
    }
    header.orderingStatus = PURCHASE_REQUEST_ORDERING_STATUS.FULL;
    await manager.save(this.headerEntity, header);
  }

  protected async lockHeader(manager: EntityManager, id: string): Promise<H> {
    const header = await manager.findOne(this.headerEntity, {
      where: { id, isDeleted: false } as FindOptionsWhere<H>,
      lock: { mode: 'pessimistic_write' },
    });
    if (!header) throw new NotFoundException('Không tìm thấy đề nghị mua');
    return header;
  }

  protected async lockLines(
    manager: EntityManager,
    requestId: string,
  ): Promise<L[]> {
    return manager.find(this.lineEntity, {
      where: { [this.lineForeignKey]: requestId } as FindOptionsWhere<L>,
      lock: { mode: 'pessimistic_write' },
    });
  }

  private findLine(lines: L[], lineId: string): L {
    const line = lines.find((l) => l.id === lineId);
    if (!line)
      throw new NotFoundException('Dòng đề nghị không thuộc chứng từ này');
    return line;
  }

  /**
   * Tính lại tiến độ đặt hàng. Chỉ ghi orderingStatus: PR không tự đổi status.
   * Đóng PR là thao tác thủ công (có lý do), không suy ra từ số lượng đã đặt.
   */
  private async refreshHeader(
    manager: EntityManager,
    header: H,
    lines: L[],
  ): Promise<void> {
    header.orderingStatus = orderingStatusOf(
      lines.map((l) => ({
        qtyRequested: Number(l.qtyRequested),
        qtyOrdered: Number(l.qtyOrdered),
      })),
    );
    await manager.save(this.headerEntity, header);
  }
}
