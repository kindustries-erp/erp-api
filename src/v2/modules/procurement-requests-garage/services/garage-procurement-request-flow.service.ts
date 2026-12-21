import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AbstractFlow,
  internalFlowMeta,
  NO_FLOW_EVENTS,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { RequestActor } from '@/v2/core/data/procurement-requests/services/abstract-purchase-request-command.service';
import { GarageProcurementRequest } from '../entities/procurement-request.entity';
import { GarageProcurementRequestCommandService } from './procurement-request-command.service';
import type {
  CreateProcurementRequestDto,
  UpdateProcurementRequestHeaderDto,
} from '../dto/procurement-request.dto';

type RequestLines = NonNullable<CreateProcurementRequestDto['lines']>;

/** Dữ liệu lưu: đầu đề + dòng. `header` rỗng khi cập nhật chỉ đổi dòng. */
export interface SaveRequestInput {
  header: CreateProcurementRequestDto | UpdateProcurementRequestHeaderDto;
  lines: RequestLines;
}

/**
 * Orchestrator PR Garage: lưu nháp (tạo hoặc cập nhật) rồi gửi duyệt trong MỘT transaction.
 * Lỗi gửi duyệt thì rollback cả bước lưu, không để lại đề nghị nháp mồ côi.
 * Thông báo gửi sau commit ở facade (cần header đã commit).
 */
@Injectable()
export class GarageProcurementRequestFlowService extends AbstractFlow<never> {
  protected readonly events = NO_FLOW_EVENTS;

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly command: GarageProcurementRequestCommandService,
  ) {
    super();
  }

  /** `id` null = tạo mới; có id = cập nhật đề nghị nháp. Trả về header sau khi gửi duyệt. */
  async saveAndSubmit(
    id: string | null,
    input: SaveRequestInput,
    actor: RequestActor,
    approverId: string | null,
  ): Promise<GarageProcurementRequest> {
    const result = await this.run(
      {
        operation: 'garage-request.save-and-submit',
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
    { header, lines }: SaveRequestInput,
    actor: RequestActor,
  ): Promise<string> {
    if (!id) {
      const created = await this.command.createDraft(
        actor,
        header as CreateProcurementRequestDto,
        lines,
        manager,
      );
      return created.id;
    }
    await this.command.updateHeader(
      id,
      header as UpdateProcurementRequestHeaderDto,
      manager,
    );
    await this.command.replaceDraftLines(id, lines, manager);
    return id;
  }
}
