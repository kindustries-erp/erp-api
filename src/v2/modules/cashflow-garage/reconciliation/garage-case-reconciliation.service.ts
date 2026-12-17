import { BadRequestException, Injectable } from '@nestjs/common';

import type {
  ExportGarageReconDto,
  QueryGarageReconDto,
} from './dto/garage-recon.dto';
import type { ReconciliationBatchGarage } from './entities/reconciliation-batch-garage.entity';
import { GARAGE_RECON_MAX_FILE_BYTES } from './helpers/garage-recon-columns';
import { parseGarageReconFile } from './helpers/garage-recon-parse.helper';
import { GarageReconApplyService } from './services/garage-recon-apply.service';
import { GarageReconExportService } from './services/garage-recon-export.service';
import { GarageReconFileService } from './services/garage-recon-file.service';
import { GarageReconPreviewService } from './services/garage-recon-preview.service';
import { GarageReconQueryService } from './services/garage-recon-query.service';

export interface GarageReconCallerInput {
  userId: string | null;
  /** Chi nhánh ERP đang chọn (`x-erp-branch-id`); không có = mọi chi nhánh. */
  branchId: string | undefined;
}

export interface GarageReconUploadedFile {
  originalname: string;
  buffer: Buffer;
}

/**
 * Facade đối chiếu thu chi PDV: kiểm đầu vào và phạm vi chi nhánh rồi gọi service.
 * Quyền theo tài nguyên GARAGE_CASHFLOW nằm ở controller.
 */
@Injectable()
export class GarageCaseReconciliationService {
  constructor(
    private readonly exporter: GarageReconExportService,
    private readonly previewer: GarageReconPreviewService,
    private readonly applier: GarageReconApplyService,
    private readonly query: GarageReconQueryService,
    private readonly files: GarageReconFileService,
  ) {}

  export(caller: GarageReconCallerInput, dto: ExportGarageReconDto) {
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
        branchId: caller.branchId ?? null,
        dateFrom: byCases ? null : (dto.dateFrom ?? null),
        dateTo: byCases ? null : (dto.dateTo ?? null),
        caseIds: byCases ? [...new Set(dto.caseIds)] : null,
      },
      caller.userId,
    );
  }

  async preview(
    caller: GarageReconCallerInput,
    file: GarageReconUploadedFile | undefined,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Chưa chọn file đối chiếu');
    }
    if (file.buffer.length > GARAGE_RECON_MAX_FILE_BYTES) {
      throw new BadRequestException('File vượt 10 MB');
    }
    const parsed = await parseGarageReconFile(file.buffer);
    const exported = await this.query
      .require(parsed.batchId, caller.branchId ?? null)
      .catch(() => {
        throw new BadRequestException('Mã lô trong file không hợp lệ');
      });
    if (exported.kind !== 'EXPORT') {
      throw new BadRequestException('Mã lô trong file không hợp lệ');
    }
    return this.previewer.preview({
      exported,
      parsed,
      file,
      branchId: caller.branchId ?? null,
      userId: caller.userId,
    });
  }

  async apply(
    caller: GarageReconCallerInput,
    batchId: string,
    changeIds: string[],
  ) {
    await this.batch(caller, batchId);
    return this.applier.apply(batchId, changeIds, caller);
  }

  async revert(
    caller: GarageReconCallerInput,
    batchId: string,
    dryRun: boolean,
  ) {
    await this.batch(caller, batchId);
    return this.applier.revert(batchId, dryRun, caller);
  }

  history(caller: GarageReconCallerInput, dto: QueryGarageReconDto) {
    return this.query.history({
      page: dto.page ?? 1,
      limit: dto.limit ?? 20,
      branchId: caller.branchId ?? null,
      caseId: dto.caseId ?? null,
    });
  }

  async detail(caller: GarageReconCallerInput, batchId: string) {
    return this.query.detail(await this.batch(caller, batchId));
  }

  async file(caller: GarageReconCallerInput, batchId: string) {
    return this.files.read(await this.batch(caller, batchId));
  }

  private batch(
    caller: GarageReconCallerInput,
    batchId: string,
  ): Promise<ReconciliationBatchGarage> {
    return this.query.require(batchId, caller.branchId ?? null);
  }
}
