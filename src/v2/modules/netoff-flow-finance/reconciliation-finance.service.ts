import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import type { QueryReconciliationDto } from './dto/reconciliation-finance.dto';
import { isInvoiceField } from './helpers/reconciliation-finance-web.types';
import type { ReconciliationBatchFinance } from './entities/reconciliation-batch-finance.entity';
import {
  NetoffAccessService,
  type NetoffCaller,
} from './services/netoff-access.service';
import { ReconciliationFinanceApplyService } from './services/reconciliation-finance-apply.service';
import { ReconciliationFinanceFileService } from './services/reconciliation-finance-file.service';
import { ReconciliationFinanceQueryService } from './services/reconciliation-finance-query.service';

/** Facade lô đối soát (áp, bỏ, hoàn tác, lịch sử, tải lại file của lô cũ): kiểm quyền trước khi gọi service.
 * Dành cho kế toán tổng: không lọc theo chi nhánh đang chọn. */
@Injectable()
export class ReconciliationFinanceService {
  private readonly logger = new Logger(ReconciliationFinanceService.name);

  constructor(
    private readonly access: NetoffAccessService,
    private readonly applier: ReconciliationFinanceApplyService,
    private readonly query: ReconciliationFinanceQueryService,
    private readonly files: ReconciliationFinanceFileService,
  ) {}

  async apply(caller: NetoffCaller, batchId: string, changeIds: string[]) {
    const batch = await this.guardBatch(caller, batchId, ErpAction.UPDATE);
    const result = await this.applier.apply(
      batchId,
      changeIds,
      this.writer(caller),
    );
    if (batch.channel === 'WEB') return result;
    // File kết quả lưu sau commit; lỗi (vd. kho lưu trữ) không làm hỏng lần áp, tải lần đầu sẽ dựng lại.
    try {
      await this.files.storeResult(
        await this.query.require(batchId),
        caller.userId || null,
      );
    } catch (error) {
      this.logger.warn(
        `Không lưu được file kết quả lô ${batchId}: ${String(error)}`,
      );
    }
    return result;
  }

  async discard(caller: NetoffCaller, batchId: string) {
    await this.guardBatch(caller, batchId, ErpAction.UPDATE);
    return this.applier.discard(batchId, this.writer(caller));
  }

  async revert(caller: NetoffCaller, batchId: string, dryRun: boolean) {
    await this.guardBatch(caller, batchId, ErpAction.UPDATE);
    return this.applier.revert(batchId, dryRun, this.writer(caller));
  }

  async history(caller: NetoffCaller, query: QueryReconciliationDto) {
    const allowed = await this.access.allowedSources(caller);
    const sources = query.sourceType
      ? allowed.filter((s) => s === query.sourceType)
      : allowed;
    return this.query.history(sources, query.page ?? 1, query.limit ?? 20);
  }

  async detail(caller: NetoffCaller, batchId: string) {
    const batch = await this.guardBatch(caller, batchId, ErpAction.READ);
    return this.query.detail(batch);
  }

  /** Không có `fromId` thì so với lần ghi liền trước. */
  async compare(caller: NetoffCaller, toId: string, fromId?: string) {
    const to = await this.guardBatch(caller, toId, ErpAction.READ);
    const from = fromId
      ? await this.guardBatch(caller, fromId, ErpAction.READ)
      : null;
    return this.query.compare(to, from);
  }

  async file(
    caller: NetoffCaller,
    batchId: string,
    variant: 'original' | 'result' = 'original',
  ) {
    const batch = await this.guardBatch(caller, batchId, ErpAction.READ);
    if (batch.channel === 'WEB') {
      throw new BadRequestException('Lô đối soát trên web không có file');
    }
    return variant === 'result'
      ? this.files.readResult(batch, caller.userId || null)
      : this.files.read(batch);
  }

  private writer(caller: NetoffCaller) {
    return { userId: caller.userId || null, branchId: undefined };
  }

  /** Ghi, hoàn tác lô có sửa hóa đơn thì cần thêm quyền sửa hóa đơn. */
  private async guardBatch(
    caller: NetoffCaller,
    batchId: string,
    action: ErpAction,
  ): Promise<ReconciliationBatchFinance> {
    const batch = await this.query.require(batchId);
    await this.access.assertSource(caller, batch.sourceType, action);
    const changes = batch.changes as { field: string | null }[];
    if (
      action === ErpAction.UPDATE &&
      changes.some((c) => isInvoiceField(c.field))
    ) {
      await this.access.assertInvoiceUpdate(caller);
    }
    return batch;
  }
}
