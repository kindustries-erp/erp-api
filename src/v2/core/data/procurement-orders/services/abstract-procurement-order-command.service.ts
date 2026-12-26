import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityTarget,
  FindOptionsWhere,
} from 'typeorm';
import { nextDocumentNo } from '../../../../../common/numbering/document-numbering';
import { ApprovalEventRecorder } from '../../../engines/approval/approval-event.recorder';
import {
  assertCanDecide,
  loadApprovalMode,
  resolveSubmitDecision,
} from '../../../engines/approval/approval-gate.helper';
import {
  assertApproverOnlyDecides,
  assertCreatorOnly,
  assertNotSelfApproval,
  requireReason,
  resolveTransition,
} from '../../../engines/approval/approval.engine';
import {
  PROCUREMENT_ORDER_ACTIONS_REQUIRING_APPROVER,
  PROCUREMENT_ORDER_ACTIONS_REQUIRING_REASON,
  PROCUREMENT_ORDER_TRANSITIONS,
  ProcurementOrderAction,
  ProcurementOrderStatus,
} from '../contracts/procurement-orders.contract';
import {
  assertValidExtraData,
  ExtraData,
  mergeExtraData,
} from '../../../platform/base/helpers/extra-data.util';
import { runInOptionalTransaction } from '../../../platform/base/helpers/run-in-optional-transaction.util';
import { BaseProcurementOrderEntity } from '../entities/base-procurement-order.entity';
import { BaseProcurementOrderLineEntity } from '../entities/base-procurement-order-line.entity';
import {
  assertCanCancel,
  assertEditable,
  assertReadyToSubmit,
  assertValidOrderLines,
  OrderDraftLineInput,
  orderTotalOf,
  OrderLineQty,
} from './procurement-order-engine.service';
import { RequestLinkPort } from './request-link.port';

/** Trạng thái được phép nhân bản: đã từ chối hoặc đã hủy. */
const CLONABLE_ORDER_STATUSES: readonly string[] = ['REJECTED', 'CANCELLED'];

export interface OrderDraftHeaderInput {
  /** Đơn gốc khi nhân bản (null/undefined khi tạo mới). */
  clonedFromId?: string | null;
  orderDate: string;
  expectedDate?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  remarks?: string | null;
  requestId?: string | null;
  /** Dữ liệu tùy biến. Khi tạo: mặc định `{}`. */
  extraData?: ExtraData;
}

export interface OrderDraftLineFields {
  itemId?: string | null;
  itemCode?: string | null;
  itemName?: string | null;
  description?: string | null;
  extraData?: ExtraData;
}

/** Các trường đầu đơn được phép sửa khi DRAFT (không gồm requestId, status, số phiếu). */
export type OrderHeaderPatch = Partial<
  Pick<
    OrderDraftHeaderInput,
    | 'orderDate'
    | 'expectedDate'
    | 'supplierId'
    | 'supplierName'
    | 'remarks'
    | 'extraData'
  >
>;

export interface OrderActor {
  id: string;
  roles: string[];
}

/**
 * Command trừu tượng cho đơn mua. Mọi chuyển trạng thái chạy trong một transaction:
 * khóa header trước, kiểm tra điều kiện, cập nhật, rồi ghi nhật ký cùng lúc.
 * Khi hủy đơn có liên kết PR, số lượng được trả lại qua RequestLinkPort.
 */
export abstract class AbstractProcurementOrderCommandService<
  H extends BaseProcurementOrderEntity = BaseProcurementOrderEntity,
  L extends BaseProcurementOrderLineEntity = BaseProcurementOrderLineEntity,
> {
  protected abstract readonly headerEntity: EntityTarget<H>;
  protected abstract readonly lineEntity: EntityTarget<L>;
  protected abstract readonly lineForeignKey: keyof L & string;
  protected abstract readonly docType: string;
  /** Tiền tố số phiếu, ví dụ DMH (thường) hoặc GDMH (Garage). */
  protected abstract readonly numberPrefix: string;
  /** Gửi duyệt bắt buộc NCC có supplierId. Garage đặt false để chấp nhận NCC gõ tự do. */
  protected readonly requireSupplierId: boolean = true;
  /** Bật ở họ Garage: người duyệt được chỉ định chỉ duyệt/từ chối được (xem assertApproverOnlyDecides). */
  protected readonly restrictApproverToDecision: boolean = false;
  /** Cột riêng của dòng ở họ con, giữ lại khi nhân bản (ví dụ loại tài sản). */
  protected readonly extraLineFields: readonly string[] = [];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: ApprovalEventRecorder,
    protected readonly requestLink: RequestLinkPort,
  ) {}

  /**
   * Chuyển trạng thái. `approverId` chỉ dùng cho submit: người được chọn duyệt.
   * Khi khóa duyệt tắt, submit tự duyệt (APPROVED, chốt approvedTotal) và ghi AUTO_APPROVED.
   */
  async transition(
    id: string,
    action: ProcurementOrderAction,
    actor: OrderActor,
    reason?: string,
    approverId?: string | null,
    outerManager?: EntityManager,
  ): Promise<H> {
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (manager) => {
        const header = await this.lockHeader(manager, id);
        const from = header.status as ProcurementOrderStatus;
        const lines = await this.loadLines(manager, id);
        const mode = await loadApprovalMode(manager, this.docType);

        if (action === 'recall') {
          assertCreatorOnly(actor.id, header.createdBy, 'thu hồi');
        }
        if (this.restrictApproverToDecision) {
          assertApproverOnlyDecides(actor.id, header, action);
        }
        if (PROCUREMENT_ORDER_ACTIONS_REQUIRING_APPROVER.includes(action)) {
          assertNotSelfApproval(actor.id, header.createdBy);
          assertCanDecide(header.approverId, actor.id);
        }
        const cleanReason = PROCUREMENT_ORDER_ACTIONS_REQUIRING_REASON.includes(
          action,
        )
          ? requireReason(reason)
          : null;

        if (action === 'submit') {
          assertReadyToSubmit(
            header.supplierId,
            lines.map((l) => ({ unitPrice: l.unitPrice })),
            {
              supplierName: header.supplierName,
              requireSupplierId: this.requireSupplierId,
            },
          );
        }
        if (action === 'cancel') {
          assertCanCancel(lines.map((l) => this.toQty(l)));
        }

        const to = resolveTransition(
          PROCUREMENT_ORDER_TRANSITIONS,
          from,
          action,
        );
        const decision =
          action === 'submit'
            ? resolveSubmitDecision(mode, actor.id, approverId)
            : null;

        this.applyFields(header, action, actor.id, cleanReason);
        if (decision) {
          header.approverId = decision.approverId;
          if (decision.autoApprove) {
            this.applyFields(header, 'approve', actor.id, null);
          }
        }
        if (action === 'recall' || action === 'reject') {
          header.approverId = null;
        }
        const finalTo = decision?.autoApprove ? 'APPROVED' : to;
        header.status = finalTo;
        await manager.save(this.headerEntity, header);

        // Từ chối là trạng thái cuối: phải trả số đã giữ trên PR như khi hủy
        if ((action === 'cancel' || action === 'reject') && header.requestId) {
          await this.requestLink.release(
            manager,
            header.requestId,
            lines
              .map((l) => ({
                requestLineId: l.requestLineId as string,
                qty: Number(l.qtyOrdered),
              }))
              .filter((i) => i.requestLineId),
          );
        }

        await this.events.record(manager, {
          docType: this.docType,
          docId: id,
          action: decision?.autoApprove ? 'AUTO_APPROVED' : action,
          fromStatus: from,
          toStatus: finalTo,
          actorId: actor.id,
          actorRoles: actor.roles,
          comment: cleanReason,
        });
        return header;
      },
    );
  }

  /**
   * Nhân bản đơn ĐÃ TỪ CHỐI hoặc ĐÃ HỦY thành nháp mới: số đơn mới, người tạo là người
   * nhân bản, copy đầu đơn và dòng. Giữ liên kết PR nguồn (nếu có) và giữ lại số lượng
   * qua createDraft, nên vẫn bị chặn nếu PR đã hết phần còn lại.
   * `copyHeaderFields` là các trường riêng của họ con cần giữ (ví dụ chi nhánh).
   */
  async cloneDraft(
    sourceId: string,
    actor: OrderActor,
    copyHeaderFields: readonly string[] = [],
  ): Promise<H> {
    const source = (await this.dataSource.manager.findOne(this.headerEntity, {
      where: { id: sourceId } as unknown as FindOptionsWhere<H>,
    })) as H | null;
    if (!source) throw new NotFoundException('Không tìm thấy đơn mua');
    if (!CLONABLE_ORDER_STATUSES.includes(source.status)) {
      throw new ConflictException(
        'Chỉ nhân bản đơn mua đã từ chối hoặc đã hủy',
      );
    }
    const sourceLines = (await this.dataSource.manager.find(this.lineEntity, {
      where: {
        [this.lineForeignKey]: sourceId,
      } as unknown as FindOptionsWhere<L>,
      order: { lineNo: 'ASC' } as never,
    })) as unknown as BaseProcurementOrderLineEntity[];

    const header: OrderDraftHeaderInput & Record<string, unknown> = {
      orderDate: new Date().toISOString().slice(0, 10),
      expectedDate: source.expectedDate,
      supplierId: source.supplierId,
      supplierName: source.supplierName,
      remarks: source.remarks,
      requestId: source.requestId,
      extraData: {},
      clonedFromId: sourceId,
    };
    for (const field of copyHeaderFields) {
      header[field] = (source as unknown as Record<string, unknown>)[field];
    }
    const lines = sourceLines.map((l) => ({
      lineType: l.lineType,
      qtyOrdered: Number(l.qtyOrdered),
      unitPrice: l.unitPrice === null ? null : Number(l.unitPrice),
      requestLineId: l.requestLineId,
      itemId: l.itemId,
      itemCode: l.itemCode,
      itemName: l.itemName,
      description: l.description,
      ...Object.fromEntries(
        this.extraLineFields.map((field) => [
          field,
          (l as unknown as Record<string, unknown>)[field],
        ]),
      ),
    }));
    return this.createDraft(actor, header, lines);
  }

  /**
   * Tạo đơn nháp. Nếu có PR nguồn thì giữ số lượng trên PR trong cùng transaction,
   * cổng sẽ từ chối nếu vượt phần còn lại hoặc khác họ.
   */
  async createDraft(
    actor: OrderActor,
    input: OrderDraftHeaderInput,
    lines: Array<OrderDraftLineInput & OrderDraftLineFields>,
    outerManager?: EntityManager,
  ): Promise<H> {
    if (input.extraData !== undefined) assertValidExtraData(input.extraData);
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (manager) => {
        await this.assertLines(manager, lines, input.requestId ?? null);
        const orderNo = await nextDocumentNo(
          manager,
          this.headerEntity,
          'orderNo' as keyof H & string,
          this.numberPrefix,
          input.orderDate,
        );
        const header = await manager.save(
          this.headerEntity,
          manager.create(this.headerEntity, {
            ...input,
            orderNo,
            sourceType: input.requestId ? 'REQUEST' : 'DIRECT',
            status: 'DRAFT',
            fulfillmentStatus: 'NONE',
            totalAmount: String(orderTotalOf(lines)),
            createdBy: actor.id,
            isDeleted: false,
            extraData: input.extraData ?? {},
          } as DeepPartial<H>),
        );
        await this.writeLines(manager, header, lines);
        if (input.requestId) {
          await this.requestLink.reserve(
            manager,
            input.requestId,
            this.toRequestItems(lines),
          );
        }
        return header;
      },
    );
  }

  /** Thay dòng khi còn DRAFT: trả số cũ về PR, rồi giữ số mới. */
  async replaceDraftLines(
    id: string,
    lines: Array<OrderDraftLineInput & OrderDraftLineFields>,
    outerManager?: EntityManager,
  ): Promise<H> {
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (manager) => {
        const header = await this.lockHeader(manager, id);
        assertEditable(header.status as ProcurementOrderStatus);
        await this.assertLines(manager, lines, header.requestId);

        const oldLines = await this.loadLines(manager, id);
        if (header.requestId) {
          await this.requestLink.release(
            manager,
            header.requestId,
            this.toRequestItems(oldLines.map((l) => this.asInput(l))),
          );
        }
        await manager.delete(this.lineEntity, {
          [this.lineForeignKey]: id,
        } as never);
        await this.writeLines(manager, header, lines);
        header.totalAmount = String(orderTotalOf(lines));
        await manager.save(this.headerEntity, header);
        if (header.requestId) {
          await this.requestLink.reserve(
            manager,
            header.requestId,
            this.toRequestItems(lines),
          );
        }
        return header;
      },
    );
  }

  /** Sửa thông tin đầu đơn khi còn DRAFT. Chỉ các trường được truyền mới bị ghi đè. */
  async updateHeader<P extends OrderHeaderPatch>(
    id: string,
    patch: P,
    outerManager?: EntityManager,
  ): Promise<H> {
    const { extraData, ...fields } = patch;
    if (extraData !== undefined) assertValidExtraData(extraData);
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (manager) => {
        const header = await this.lockHeader(manager, id);
        assertEditable(header.status as ProcurementOrderStatus);
        const changes = Object.fromEntries(
          Object.entries(fields).filter(([, value]) => value !== undefined),
        );
        Object.assign(header, changes);
        if (extraData !== undefined) {
          header.extraData = mergeExtraData(header.extraData, extraData);
        }
        return manager.save(this.headerEntity, header);
      },
    );
  }

  /**
   * Xóa mềm đơn nháp và trả số lượng đã giữ trên PR nguồn (nếu có) trong cùng transaction.
   * Chỉ áp dụng cho DRAFT; đơn đã duyệt phải hủy qua transition 'cancel'.
   */
  async softDeleteDraft(id: string): Promise<H> {
    return this.dataSource.transaction(async (manager) => {
      const header = await this.lockHeader(manager, id);
      assertEditable(header.status as ProcurementOrderStatus);
      await this.releaseHeldQty(manager, header);
      header.isDeleted = true;
      return manager.save(this.headerEntity, header);
    });
  }

  /**
   * Xóa cứng đơn nháp cùng dòng, sau khi trả số lượng đã giữ trên PR nguồn.
   * Chặn khi còn chứng từ phụ thuộc (lớp con kiểm qua assertNoDependentReceipts).
   */
  async hardDeleteDraft(id: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const header = await this.lockHeader(manager, id, true);
      assertEditable(header.status as ProcurementOrderStatus);
      await this.assertNoDependentReceipts(manager, id);
      // Đơn đã xóa mềm đã trả số lượng giữ ở softDeleteDraft; không trả lần nữa.
      if (!header.isDeleted) await this.releaseHeldQty(manager, header);
      await manager.delete(this.lineEntity, {
        [this.lineForeignKey]: id,
      } as never);
      await manager.delete(this.headerEntity, id);
    });
  }

  /**
   * Chặn xóa cứng khi có chứng từ nhận hàng tham chiếu. Lớp con ghi đè bằng entity phiếu nhập của mình.
   * Lớp cơ sở không biết entity phiếu nhập nên không kiểm gì.
   */
  protected async assertNoDependentReceipts(
    manager: EntityManager,
    id: string,
  ): Promise<void> {
    await Promise.resolve([manager, id]);
  }

  /** Kiểm dòng đơn; PR nguồn không có dòng (cổng báo `isLineless`) thì cho nhập dòng tự do. */
  private async assertLines(
    manager: EntityManager,
    lines: OrderDraftLineInput[],
    requestId: string | null,
  ): Promise<void> {
    const freeLines =
      !!requestId &&
      !!(await this.requestLink.isLineless?.(manager, requestId));
    assertValidOrderLines(lines, requestId, { freeLines });
  }

  /** Trả số lượng đã giữ trên PR nguồn về PR, nếu đơn có liên kết. */
  private async releaseHeldQty(
    manager: EntityManager,
    header: H,
  ): Promise<void> {
    if (!header.requestId) return;
    const lines = await this.loadLines(manager, header.id);
    await this.requestLink.release(
      manager,
      header.requestId,
      this.toRequestItems(lines.map((l) => this.asInput(l))),
    );
  }

  /**
   * CUSTOM: chuẩn bị dòng trước khi ghi, trong cùng transaction (ví dụ chuẩn hóa mã hàng theo danh mục).
   * Không đổi số lượng hay đơn giá. Mặc định trả nguyên dòng.
   */
  protected prepareLines(
    _manager: EntityManager,
    lines: Array<OrderDraftLineInput & OrderDraftLineFields>,
  ): Promise<Array<OrderDraftLineInput & OrderDraftLineFields>> {
    return Promise.resolve(lines);
  }

  private async writeLines(
    manager: EntityManager,
    header: H,
    input: Array<OrderDraftLineInput & OrderDraftLineFields>,
  ): Promise<void> {
    const lines = await this.prepareLines(manager, input);
    lines.forEach((l) => {
      if (l.extraData !== undefined) assertValidExtraData(l.extraData);
    });
    const rows = lines.map((l, i) => {
      const amount =
        l.unitPrice == null
          ? null
          : String(Math.round(l.qtyOrdered * l.unitPrice * 1000) / 1000);
      return manager.create(this.lineEntity, {
        ...l,
        lineNo: i + 1,
        [this.lineForeignKey]: header.id,
        qtyOrdered: String(l.qtyOrdered),
        qtyFulfilled: '0',
        unitPrice: l.unitPrice == null ? null : String(l.unitPrice),
        amount,
        requestLineId: l.requestLineId ?? null,
        extraData: l.extraData ?? {},
      } as DeepPartial<L>);
    });
    await manager.save(this.lineEntity, rows);
  }

  private toRequestItems(
    lines: Array<{
      requestLineId?: string | null;
      qtyOrdered: number | string;
      lineType: string;
    }>,
  ): Array<{
    requestLineId: string;
    qty: number;
    lineType: 'GOODS' | 'SERVICE' | 'EXPENSE';
  }> {
    return lines
      .filter(
        (l): l is typeof l & { requestLineId: string } => !!l.requestLineId,
      )
      .map((l) => ({
        requestLineId: l.requestLineId,
        qty: Number(l.qtyOrdered),
        lineType: l.lineType as 'GOODS' | 'SERVICE' | 'EXPENSE',
      }));
  }

  private asInput(l: L): OrderDraftLineInput {
    return {
      lineType: l.lineType,
      qtyOrdered: Number(l.qtyOrdered),
      unitPrice: l.unitPrice == null ? null : Number(l.unitPrice),
      requestLineId: l.requestLineId,
    };
  }

  /** Khóa dòng đơn mua. `includeDeleted` chỉ dùng cho xóa cứng phiếu đã xóa mềm. */
  protected async lockHeader(
    manager: EntityManager,
    id: string,
    includeDeleted = false,
  ): Promise<H> {
    const header = await manager.findOne(this.headerEntity, {
      where: (includeDeleted
        ? { id }
        : { id, isDeleted: false }) as FindOptionsWhere<H>,
      lock: { mode: 'pessimistic_write' },
    });
    if (!header) throw new NotFoundException('Không tìm thấy đơn mua');
    return header;
  }

  protected async loadLines(manager: EntityManager, id: string): Promise<L[]> {
    return manager.find(this.lineEntity, {
      where: { [this.lineForeignKey]: id } as FindOptionsWhere<L>,
    });
  }

  protected toQty(line: L): OrderLineQty {
    return {
      qtyOrdered: Number(line.qtyOrdered),
      qtyFulfilled: Number(line.qtyFulfilled),
    };
  }

  /** Ghi cột duyệt theo hành động. approve chốt tổng tiền đã duyệt. */
  protected applyFields(
    header: H,
    action: ProcurementOrderAction,
    actorId: string,
    reason: string | null,
  ): void {
    const now = new Date();
    switch (action) {
      case 'submit':
        header.submittedBy = actorId;
        header.submittedAt = now;
        break;
      case 'approve':
        header.approvedBy = actorId;
        header.approvedAt = now;
        header.approvedTotal = header.totalAmount;
        break;
      case 'reject':
        header.rejectedBy = actorId;
        header.rejectedAt = now;
        header.rejectReason = reason;
        break;
      case 'issue':
        header.issuedBy = actorId;
        header.issuedAt = now;
        break;
      case 'cancel':
        header.cancelledBy = actorId;
        header.cancelledAt = now;
        header.cancelReason = reason;
        break;
      case 'close':
        header.closedBy = actorId;
        header.closedAt = now;
        header.closeReason = reason;
        break;
      case 'recall':
        break;
    }
  }
}
