import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import type {
  ExportReconciliationDto,
  QueryReconciliationDto,
} from './dto/reconciliation-finance.dto';
import type { ReconciliationBatchFinance } from './entities/reconciliation-batch-finance.entity';
import { parseReconciliationFile } from './helpers/reconciliation-finance-parse.helper';
import {
  NetoffAccessService,
  type NetoffCaller,
} from './services/netoff-access.service';
import { ReconciliationFinanceApplyService } from './services/reconciliation-finance-apply.service';
import { ReconciliationFinanceExportService } from './services/reconciliation-finance-export.service';
import { ReconciliationFinanceFileService } from './services/reconciliation-finance-file.service';
import { ReconciliationFinanceQueryService } from './services/reconciliation-finance-query.service';
import { ReconciliationFinanceUploadService } from './services/reconciliation-finance-upload.service';

export interface ReconUploadedFile {
  originalname: string;
  buffer: Buffer;
}

/** Facade file đối chiếu: kiểm quyền và phạm vi chi nhánh trước khi gọi service. */
@Injectable()
export class ReconciliationFinanceService {
  private readonly logger = new Logger(ReconciliationFinanceService.name);

  constructor(
    private readonly access: NetoffAccessService,
    private readonly exporter: ReconciliationFinanceExportService,
    private readonly uploader: ReconciliationFinanceUploadService,
    private readonly applier: ReconciliationFinanceApplyService,
    private readonly query: ReconciliationFinanceQueryService,
    private readonly files: ReconciliationFinanceFileService,
  ) {}

  async export(caller: NetoffCaller, dto: ExportReconciliationDto) {
    await this.access.assertSource(caller, dto.sourceType, ErpAction.READ);
    if (dto.dateFrom > dto.dateTo) {
      throw new BadRequestException('Từ ngày phải trước đến ngày');
    }
    return this.exporter.export(
      {
        sourceType: dto.sourceType,
        accountId: dto.accountId ?? null,
        dateFrom: dto.dateFrom,
        dateTo: dto.dateTo,
        branchId: caller.branchId ?? null,
      },
      caller.userId || null,
    );
  }

  async preview(caller: NetoffCaller, file: ReconUploadedFile | undefined) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Chưa chọn file đối chiếu');
    }
    const parsed = await parseReconciliationFile(file.buffer);
    const exported = await this.query.require(parsed.batchId);
    if (exported.kind !== 'EXPORT') {
      throw new BadRequestException('Mã lô trong file không hợp lệ');
    }
    await this.access.assertSource(
      caller,
      exported.sourceType,
      ErpAction.UPDATE,
    );
    const visible = await this.access.visibleVouchers(
      caller,
      this.query.entityIds(exported),
    );
    return this.uploader.preview({
      exported,
      parsed,
      file,
      visibleIds: new Set(visible.map((v) => v.id)),
      userId: caller.userId || null,
    });
  }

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
    return { userId: caller.userId || null, branchId: caller.branchId };
  }

  /** Đang chọn chi nhánh thì mọi dòng tiền của lô phải thuộc chi nhánh đó. */
  private async guardBatch(
    caller: NetoffCaller,
    batchId: string,
    action: ErpAction,
  ): Promise<ReconciliationBatchFinance> {
    const batch = await this.query.require(batchId);
    await this.access.assertSource(caller, batch.sourceType, action);
    if (caller.branchId) {
      const ids = this.query.entityIds(batch);
      const visible = await this.access.visibleVouchers(caller, ids);
      if (visible.length !== ids.length) {
        throw new NotFoundException('Không tìm thấy lô đối chiếu');
      }
    }
    return batch;
  }
}
