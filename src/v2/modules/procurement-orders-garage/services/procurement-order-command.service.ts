import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity';
import { ApprovalEventService } from '@/v2/modules/approval-management/services/approval-event.service';
import {
  AbstractProcurementOrderCommandService,
  type OrderActor,
  type OrderDraftHeaderInput,
  OrderDraftLineFields,
  type OrderHeaderPatch,
} from '@/v2/core/data/procurement-orders/services/abstract-procurement-order-command.service';
import type { OrderDraftLineInput } from '@/v2/core/data/procurement-orders/services/procurement-order-engine.service';
import { runInOptionalTransaction } from '@/v2/core/platform/base/helpers/run-in-optional-transaction.util';
import { fillGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import { fillSupplierNames } from '../helpers/garage-supplier.helper';
import { GarageLineItemResolver } from '@/v2/modules/items-garage/services/garage-line-item-resolver.service';
import type { RequestLinkPort } from '@/v2/core/data/procurement-orders/services/request-link.port';
import { GarageProcurementOrder } from '../entities/procurement-order.entity';
import { GarageProcurementOrderLine } from '../entities/procurement-order-line.entity';
import { assertPurchaseInvoice } from '../helpers/garage-order-invoice-link.helper';
import { GARAGE_PROCUREMENT_REQUEST_LINK } from './garage-procurement-request-link.adapter';

/** Chi nhánh trong payload tạo/sửa đơn. */
type BranchInput = { branchId?: string | null; branchName?: string | null };
/** Hóa đơn mua gắn với đơn; có thì phải là hóa đơn mua vào còn hiệu lực. */
type InvoiceInput = { supplierInvoiceId?: string | null };

@Injectable()
export class GarageProcurementOrderCommandService extends AbstractProcurementOrderCommandService<
  GarageProcurementOrder,
  GarageProcurementOrderLine
> {
  protected readonly headerEntity = GarageProcurementOrder;
  protected readonly lineEntity = GarageProcurementOrderLine;
  protected readonly lineForeignKey = 'orderId' as const;
  protected readonly docType = 'GARAGE_PROCUREMENT_ORDER';
  protected readonly numberPrefix = 'GDMH';
  /** Garage: NCC có thể gõ tự do (không bắt buộc danh mục) khi gửi duyệt. */
  protected readonly requireSupplierId = false;
  protected readonly restrictApproverToDecision = true;

  constructor(
    dataSource: DataSource,
    events: ApprovalEventService,
    @Inject(GARAGE_PROCUREMENT_REQUEST_LINK) link: RequestLinkPort,
    private readonly itemResolver: GarageLineItemResolver,
  ) {
    super(dataSource, events, link);
  }

  /** Đơn garage luôn có chi nhánh: trống thì chi nhánh mặc định. */
  async createDraft(
    actor: OrderActor,
    input: OrderDraftHeaderInput & BranchInput & InvoiceInput,
    lines: Array<OrderDraftLineInput & OrderDraftLineFields>,
    outerManager?: EntityManager,
  ): Promise<GarageProcurementOrder> {
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (m) => {
        if (input.supplierInvoiceId) {
          await assertPurchaseInvoice(m, input.supplierInvoiceId);
        }
        const header = { ...input, ...(await fillGarageBranch(m, input)) };
        await fillSupplierNames(m, [header]);
        return super.createDraft(actor, header, lines, m);
      },
    );
  }

  /** Đổi hoặc xóa chi nhánh trên đơn nháp: xóa là về mặc định; chỉ sửa tên thì giữ nguyên cách cũ. */
  async updateHeader<P extends OrderHeaderPatch>(
    id: string,
    patch: P & BranchInput & InvoiceInput,
    outerManager?: EntityManager,
  ): Promise<GarageProcurementOrder> {
    if (patch.branchId === undefined && !patch.supplierInvoiceId) {
      return super.updateHeader(id, patch, outerManager);
    }
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (m) => {
        if (patch.supplierInvoiceId) {
          await assertPurchaseInvoice(m, patch.supplierInvoiceId);
        }
        if (patch.branchId === undefined)
          return super.updateHeader(id, patch, m);
        return super.updateHeader(
          id,
          { ...patch, ...(await fillGarageBranch(m, patch)) },
          m,
        );
      },
    );
  }

  /** Chuẩn hóa mã hàng theo danh mục garage trước khi ghi dòng; mã chưa có sẽ được tạo. */
  protected prepareLines(
    manager: EntityManager,
    lines: Array<OrderDraftLineInput & OrderDraftLineFields>,
  ): Promise<Array<OrderDraftLineInput & OrderDraftLineFields>> {
    return this.itemResolver.resolveLines(manager, lines);
  }

  /** Phiếu nhập garage (kể cả đã hủy) giữ khóa ngoại RESTRICT tới đơn mua. */
  protected async assertNoDependentReceipts(
    manager: EntityManager,
    id: string,
  ): Promise<void> {
    const count = await manager.count(GarageGoodsReceipt, {
      where: { garageProcurementOrderId: id },
    });
    if (count > 0) {
      throw new ConflictException(
        'Không xóa cứng được đơn mua đã có phiếu nhập tham chiếu',
      );
    }
  }
}
