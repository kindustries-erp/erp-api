import {
  createDraftAssets,
  releaseDraftAssets,
} from '@/v2/modules/fixed-assets-finance/helpers/asset-intake';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import type { ProcurementOrderAction } from '@/v2/core/data/procurement-orders/contracts/procurement-orders.contract';
import { ApprovalEventResponseDto } from '@/v2/core/engines/approval/dto/approval-event-response.dto';
import { toApprovalEventResponse } from '@/v2/core/engines/approval/helpers/approval-event.mapper';
import { resolveApprovalEmails } from '@/v2/core/engines/approval/helpers/approval-people';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { ErpResource, RbacAccessService } from '@/v2/core/platform/rbac';
import { ApprovalActorService } from '@/v2/modules/approval-management/services/approval-actor.service';
import { ApproverDirectoryService } from '@/v2/modules/approval-management/services/approver-directory.service';
import {
  ProcurementOrderErpListResponseDto,
  ProcurementOrderErpResponseDto,
} from './dto/procurement-order-detail-response.dto';
import {
  AcceptServicesDto,
  CreateAndConfirmProcurementOrderDto,
  CreateProcurementOrderDto,
  ListProcurementOrdersDto,
  ReceiveGoodsDto,
  ReplaceOrderLinesDto,
  UpdateAndConfirmProcurementOrderDto,
  UpdateProcurementOrderHeaderDto,
} from './dto/procurement-order.dto';
import { setOrderSupplierInvoice } from './helpers/order-invoice-link.helper';
import { toErpProcurementOrderResponse } from './helpers/procurement-order-erp.mapper';
import { ProcurementOrderCommandService } from './services/procurement-order-command.service';
import { ProcurementOrderFlowService } from './services/procurement-order-flow.service';
import { ProcurementOrderFulfilmentService } from './services/procurement-order-fulfilment.service';
import { ProcurementOrderQueryService } from './services/procurement-order-query.service';

type OrderResponse = Promise<ProcurementOrderErpResponseDto>;

/** Facade đơn mua chung: điều phối command, giao nhận, query; báo hạch toán sau khi commit. */
@Injectable()
export class ProcurementOrdersService {
  constructor(
    private readonly command: ProcurementOrderCommandService,
    private readonly fulfilment: ProcurementOrderFulfilmentService,
    private readonly query: ProcurementOrderQueryService,
    private readonly flow: ProcurementOrderFlowService,
    private readonly rbac: RbacAccessService,
    private readonly actors: ApprovalActorService,
    private readonly approvers: ApproverDirectoryService,
    private readonly dataSource: DataSource,
    private readonly bus: FlowEventBus,
  ) {}

  stats(branchId?: string) {
    return this.query.stats(branchId);
  }

  async nextNo(date?: string) {
    return { nextNo: await this.query.nextNo(date) };
  }

  findColumnOptions(
    ...args: Parameters<ProcurementOrderQueryService['findColumnOptions']>
  ) {
    return this.query.findColumnOptions(...args);
  }

  async create(
    dto: CreateProcurementOrderDto,
    actorId: string,
    branchId?: string,
  ): OrderResponse {
    const { lines, ...header } = dto;
    const saved = await this.command.createDraft(
      await this.actor(actorId),
      { ...header, branchId: header.branchId ?? branchId },
      lines,
    );
    return this.findOne(saved.id);
  }

  /** Nhân bản đơn đã từ chối hoặc đã hủy thành nháp mới, giữ chi nhánh và loại tài sản của dòng. */
  async clone(id: string, actorId: string): OrderResponse {
    const saved = await this.command.cloneDraft(id, await this.actor(actorId), [
      'branchId',
    ]);
    return this.findOne(saved.id);
  }

  async list(
    dto: ListProcurementOrdersDto,
    branchId?: string,
  ): Promise<ProcurementOrderErpListResponseDto> {
    const out = await this.query.list({
      ...dto,
      page: dto.page ?? 1,
      pageSize: dto.pageSize ?? 20,
      branchId: dto.branchId ?? branchId,
    });
    const emailOf = await resolveApprovalEmails(this.actors, out.rows);
    return toPaginatedResult(
      out.rows.map((h) => toErpProcurementOrderResponse(h, [], [], emailOf)),
      out.page,
      out.pageSize,
      out.total,
      out.summaries,
    );
  }

  async findOne(id: string): OrderResponse {
    const { header, lines, acceptances } = await this.query.findOne(id);
    const emailOf = await resolveApprovalEmails(this.actors, [header]);
    return toErpProcurementOrderResponse(header, lines, acceptances, emailOf);
  }

  async updateHeader(
    id: string,
    dto: UpdateProcurementOrderHeaderDto,
  ): OrderResponse {
    await this.command.updateHeader(id, dto);
    return this.findOne(id);
  }

  async softDelete(id: string, actorId: string): Promise<{ id: string }> {
    const order = await this.command.softDeleteDraft(id);
    await this.publish('INVOICE', [order.supplierInvoiceId], actorId);
    return { id };
  }

  async replaceLines(id: string, dto: ReplaceOrderLinesDto): OrderResponse {
    await this.command.replaceDraftLines(id, dto.lines);
    return this.findOne(id);
  }

  async transition(
    id: string,
    action: ProcurementOrderAction,
    actorId: string,
    reason?: string,
    approverId?: string | null,
  ): OrderResponse {
    await this.assertApprover(approverId, actorId);
    await this.command.transition(
      id,
      action,
      await this.actor(actorId),
      reason,
      approverId ?? null,
    );
    const order = await this.findOne(id);
    // Hủy hoặc đóng thiếu làm đổi phần tài sản mà hóa đơn phải tất toán.
    if (action === 'cancel' || action === 'close') {
      await this.publish('INVOICE', [order.supplierInvoiceId], actorId);
    }
    return order;
  }

  /** Lưu nháp (tạo mới khi `id` null) rồi gửi duyệt hoặc ghi nhận trong một transaction. */
  async saveAndConfirm(
    id: string | null,
    dto:
      | CreateAndConfirmProcurementOrderDto
      | UpdateAndConfirmProcurementOrderDto,
    actorId: string,
    branchId?: string,
  ): OrderResponse {
    const { lines, approverId, ...header } = dto;
    await this.assertApprover(approverId, actorId);
    const saved = await this.flow.saveAndSubmit(
      id,
      {
        header: id
          ? header
          : { ...header, branchId: header.branchId ?? branchId },
        lines,
      },
      await this.actor(actorId),
      approverId ?? null,
    );
    return this.findOne(saved.id);
  }

  /** Nhận hàng GOODS: lệnh này được gọi từ phiếu nhập kho, trong cùng transaction. */
  async receiveGoods(id: string, dto: ReceiveGoodsDto): OrderResponse {
    await this.dataSource.transaction((m) =>
      this.fulfilment.applyGoodsReceipt(m, id, dto.items),
    );
    return this.findOne(id);
  }

  async acceptServices(
    id: string,
    dto: AcceptServicesDto,
    actorId: string,
  ): OrderResponse {
    await this.dataSource.transaction(async (m) => {
      await this.fulfilment.acceptItems(
        m,
        id,
        actorId,
        dto.items,
        dto.invoiceStatus ?? 'PENDING',
        dto.receivedDate,
      );
      await createDraftAssets(m, id, actorId || null);
    });
    return this.acceptancesChanged(id, actorId);
  }

  async voidAcceptance(
    id: string,
    acceptanceId: string,
    actorId: string,
    reason: string,
  ): OrderResponse {
    await this.dataSource.transaction(async (m) => {
      await this.fulfilment.voidAcceptance(
        m,
        id,
        acceptanceId,
        actorId,
        reason,
      );
      await releaseDraftAssets(m, acceptanceId);
    });
    return this.acceptancesChanged(id, actorId);
  }

  /** Gắn hoặc gỡ hóa đơn mua; sau commit dựng lại bút toán của hóa đơn cũ và mới. */
  async setSupplierInvoice(
    id: string,
    invoiceId: string | null,
    actorId: string,
  ): OrderResponse {
    const change = await this.dataSource.transaction((m) =>
      setOrderSupplierInvoice(m, id, invoiceId),
    );
    await this.publish(
      'INVOICE',
      [change.previousId, change.currentId],
      actorId,
    );
    return this.findOne(id);
  }

  async approvalEvents(id: string): Promise<ApprovalEventResponseDto[]> {
    await this.query.findOne(id);
    const events = await this.query.approvalEvents(id);
    const actors = await this.actors.resolve(events.map((e) => e.actorId));
    return events.map((e) => toApprovalEventResponse(e, actors.get(e.actorId)));
  }

  /** Sau commit: dựng bút toán ghi tăng của các lần nhận còn hiệu lực, gỡ của lần đã hủy, rồi làm mới hóa đơn. */
  private async acceptancesChanged(id: string, actorId: string): OrderResponse {
    const order = await this.findOne(id);
    await this.publish(
      'STOCK',
      order.acceptances.map((a) => a.id),
      actorId,
    );
    await this.publish('INVOICE', [order.supplierInvoiceId], actorId);
    return order;
  }

  private async publish(
    scope: 'STOCK' | 'INVOICE',
    ids: (string | null)[],
    actorId: string,
  ): Promise<void> {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (!unique.length) return;
    await this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope,
        ids: unique,
        actorId: actorId || null,
      },
    ]);
  }

  private async assertApprover(
    approverId: string | null | undefined,
    actorId: string,
  ): Promise<void> {
    if (!approverId) return;
    await this.approvers.assertEligible(
      ErpResource.PROCUREMENT_ORDERS,
      approverId,
      actorId,
    );
  }

  private async actor(userId: string) {
    return { id: userId, roles: await this.rbac.getUserRoleNames(userId) };
  }
}
