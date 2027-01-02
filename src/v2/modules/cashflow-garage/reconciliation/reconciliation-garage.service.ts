import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import type { QueryReconciliationGarageDto } from './dto/reconciliation-garage.dto';
import type { ReconciliationBatchGarage } from './entities/reconciliation-batch-garage.entity';
import { ReconciliationGarageAccessService } from './services/reconciliation-garage-access.service';
import { ReconciliationGarageApplyService } from './services/reconciliation-garage-apply.service';
import { ReconciliationGarageFileService } from './services/reconciliation-garage-file.service';
import { ReconciliationGarageQueryService } from './services/reconciliation-garage-query.service';

export interface ReconciliationGarageCallerInput {
  userId: string | null;
}

/**
 * Facade các lô đối soát thu chi, hóa đơn PDV: kiểm đầu vào rồi gọi service. Không lọc theo chi nhánh.
 * Quyền theo tài nguyên GARAGE_CASHFLOW nằm ở controller.
 */
@Injectable()
export class ReconciliationGarageService {
  private readonly logger = new Logger(ReconciliationGarageService.name);

  constructor(
    private readonly applier: ReconciliationGarageApplyService,
    private readonly query: ReconciliationGarageQueryService,
    private readonly files: ReconciliationGarageFileService,
    private readonly access: ReconciliationGarageAccessService,
  ) {}

  async apply(
    caller: ReconciliationGarageCallerInput,
    batchId: string,
    changeIds: string[],
  ) {
    const batch = await this.batch(caller, batchId);
    await this.access.assertCanAllocate(caller.userId, batch, changeIds);
    const result = await this.applier.apply(batchId, changeIds, caller);
    if (batch.channel === 'WEB') return result;
    // Lô file Excel cũ: file kết quả lưu sau commit; lỗi (vd. kho lưu trữ) không làm hỏng lần áp, tải lần đầu sẽ dựng lại.
    try {
      await this.files.storeResult(
        await this.batch(caller, batchId),
        caller.userId,
      );
    } catch (error) {
      this.logger.warn(
        `Không lưu được file kết quả lô ${batchId}: ${String(error)}`,
      );
    }
    return result;
  }

  async discard(caller: ReconciliationGarageCallerInput, batchId: string) {
    await this.batch(caller, batchId);
    return this.applier.discard(batchId, caller);
  }

  async revert(
    caller: ReconciliationGarageCallerInput,
    batchId: string,
    dryRun: boolean,
  ) {
    const batch = await this.batch(caller, batchId);
    await this.access.assertCanAllocate(caller.userId, batch);
    return this.applier.revert(batchId, dryRun, caller);
  }

  history(
    caller: ReconciliationGarageCallerInput,
    dto: QueryReconciliationGarageDto,
  ) {
    return this.query.history({
      page: dto.page ?? 1,
      limit: dto.limit ?? 20,
      caseId: dto.caseId ?? null,
    });
  }

  async detail(caller: ReconciliationGarageCallerInput, batchId: string) {
    return this.query.detail(await this.batch(caller, batchId));
  }

  /** Không có `fromId` thì so với lần ghi liền trước. */
  async compare(
    caller: ReconciliationGarageCallerInput,
    toId: string,
    fromId?: string,
  ) {
    const to = await this.batch(caller, toId);
    const from = fromId ? await this.batch(caller, fromId) : null;
    return this.query.compare(to, from);
  }

  async file(
    caller: ReconciliationGarageCallerInput,
    batchId: string,
    variant: 'original' | 'result' = 'original',
  ) {
    const batch = await this.batch(caller, batchId);
    if (batch.channel === 'WEB') {
      throw new BadRequestException('Lần đối soát trên web không có file');
    }
    await this.access.assertCanReadFile(caller.userId, batch);
    return variant === 'result'
      ? this.files.readResult(batch, caller.userId)
      : this.files.read(batch);
  }

  private batch(
    caller: ReconciliationGarageCallerInput,
    batchId: string,
  ): Promise<ReconciliationBatchGarage> {
    return this.query.require(batchId);
  }
}
