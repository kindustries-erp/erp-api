import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AbstractFlow,
  internalFlowMeta,
  NO_FLOW_EVENTS,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { OrderActor } from '@/v2/core/data/procurement-orders/services/abstract-procurement-order-command.service';
import { GarageProcurementOrder } from '../entities/procurement-order.entity';
import type {
  CreateProcurementOrderDto,
  UpdateProcurementOrderHeaderDto,
} from '../dto/procurement-order.dto';
import { GarageProcurementOrderCommandService } from './procurement-order-command.service';

type OrderLines = CreateProcurementOrderDto['lines'];

/** Dữ liệu lưu: đầu đơn + dòng. */
export interface SaveOrderInput {
  header:
    | Omit<CreateProcurementOrderDto, 'lines'>
    | UpdateProcurementOrderHeaderDto;
  lines: OrderLines;
}

/**
 * Orchestrator PO Garage: lưu nháp (tạo hoặc cập nhật) rồi gửi duyệt/ghi nhận trong MỘT transaction.
 * Số lượng giữ trên PR nguồn cũng nằm trong transaction này: lỗi gửi duyệt thì rollback cả việc giữ số lượng,
 * không để lại PO nháp mồ côi chiếm phần còn lại của PR.
 */
@Injectable()
export class GarageProcurementOrderFlowService extends AbstractFlow<never> {
  protected readonly events = NO_FLOW_EVENTS;

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly command: GarageProcurementOrderCommandService,
  ) {
    super();
  }

  /** `id` null = tạo mới; có id = cập nhật đơn nháp. Khóa duyệt tắt thì submit tự duyệt (ghi nhận). */
  async saveAndSubmit(
    id: string | null,
    input: SaveOrderInput,
    actor: OrderActor,
    approverId: string | null,
  ): Promise<GarageProcurementOrder> {
    const result = await this.run(
      {
        operation: 'garage-order.save-and-submit',
        meta: internalFlowMeta(actor.id),
        payload: null,
      },
      async ({ manager }) => {
        const savedId = await this.save(manager, id, input, actor);
        const data = await this.command.transition(
          savedId,
          'submit',
          actor,
          undefined,
          approverId,
          manager,
        );
        return { data };
      },
    );
    return result.data;
  }

  private async save(
    manager: EntityManager,
    id: string | null,
    { header, lines }: SaveOrderInput,
    actor: OrderActor,
  ): Promise<string> {
    if (!id) {
      const created = await this.command.createDraft(
        actor,
        header as Omit<CreateProcurementOrderDto, 'lines'>,
        lines,
        manager,
      );
      return created.id;
    }
    await this.command.updateHeader(
      id,
      header as UpdateProcurementOrderHeaderDto,
      manager,
    );
    await this.command.replaceDraftLines(id, lines, manager);
    return id;
  }
}
