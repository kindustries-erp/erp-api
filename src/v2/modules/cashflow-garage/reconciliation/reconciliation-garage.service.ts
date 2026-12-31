import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import type {
  ExportReconciliationGarageDto,
  QueryReconciliationGarageDto,
} from './dto/reconciliation-garage.dto';
import type { ReconciliationBatchGarage } from './entities/reconciliation-batch-garage.entity';
import { RECONCILIATION_GARAGE_MAX_FILE_BYTES } from './helpers/reconciliation-garage-columns';
import { parseReconciliationGarageFile } from './helpers/reconciliation-garage-parse.helper';
import { ReconciliationGarageAccessService } from './services/reconciliation-garage-access.service';
import { ReconciliationGarageApplyService } from './services/reconciliation-garage-apply.service';
import { ReconciliationGarageExportService } from './services/reconciliation-garage-export.service';
import { ReconciliationGarageFileService } from './services/reconciliation-garage-file.service';
import { ReconciliationGaragePreviewService } from './services/reconciliation-garage-preview.service';
import { ReconciliationGarageQueryService } from './services/reconciliation-garage-query.service';

export interface ReconciliationGarageCallerInput {
  userId: string | null;
}

export interface ReconciliationGarageUploadedFile {
  originalname: string;
  buffer: Buffer;
}

/**
 * Facade đối soát thu chi, hóa đơn PDV: kiểm đầu vào rồi gọi service. Không lọc theo chi nhánh.
 * Quyền theo tài nguyên GARAGE_CASHFLOW nằm ở controller.
 */
@Injectable()
export class ReconciliationGarageService {
  private readonly logger = new Logger(ReconciliationGarageService.name);

  constructor(
    private readonly exporter: ReconciliationGarageExportService,
    private readonly previewer: ReconciliationGaragePreviewService,
    private readonly applier: ReconciliationGarageApplyService,
    private readonly query: ReconciliationGarageQueryService,
    private readonly files: ReconciliationGarageFileService,
    private readonly access: ReconciliationGarageAccessService,
  ) {}

  export(
    caller: ReconciliationGarageCallerInput,
    dto: ExportReconciliationGarageDto,
  ) {
    const byCases = !!dto.caseIds?.length;
    if (!byCases && (!dto.dateFrom || !dto.dateTo)) {
      throw new BadRequestException(
        'Chọn khoảng ngày hoặc phiếu dịch vụ cần đối chiếu',
      );
    }
    if (dto.dateFrom && dto.dateTo && dto.dateFrom > dto.dateTo) {
      throw new BadRequestException('Từ ngày phải trước đến ngày');
    }
    return this.exporter.export(
      {
        dateFrom: byCases ? null : (dto.dateFrom ?? null),
        dateTo: byCases ? null : (dto.dateTo ?? null),
        caseIds: byCases ? [...new Set(dto.caseIds)] : null,
      },
      caller.userId,
    );
  }

  async preview(
    caller: ReconciliationGarageCallerInput,
    file: ReconciliationGarageUploadedFile | undefined,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Chưa chọn file đối chiếu');
    }
    if (file.buffer.length > RECONCILIATION_GARAGE_MAX_FILE_BYTES) {
      throw new BadRequestException('File vượt 10 MB');
    }
    const parsed = await parseReconciliationGarageFile(file.buffer);
    const exported = await this.query.require(parsed.batchId).catch(() => {
      throw new BadRequestException('Mã lô trong file không hợp lệ');
    });
    if (exported.kind !== 'EXPORT') {
      throw new BadRequestException('Mã lô trong file không hợp lệ');
    }
    return this.previewer.preview({
      exported,
      parsed,
      file,
      userId: caller.userId,
    });
  }

  async apply(
    caller: ReconciliationGarageCallerInput,
    batchId: string,
    changeIds: string[],
  ) {
    const batch = await this.batch(caller, batchId);
    await this.access.assertCanAllocate(caller.userId, batch, changeIds);
    const result = await this.applier.apply(batchId, changeIds, caller);
    // File kết quả lưu sau commit; lỗi (vd. kho lưu trữ) không làm hỏng lần áp, tải lần đầu sẽ dựng lại.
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

  async file(
    caller: ReconciliationGarageCallerInput,
    batchId: string,
    variant: 'original' | 'result' = 'original',
  ) {
    const batch = await this.batch(caller, batchId);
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
