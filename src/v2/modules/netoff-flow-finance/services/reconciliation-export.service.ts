import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ReconciliationBatch } from '../entities/reconciliation-batch.entity';
import {
  RECON_MAX_INVOICES,
  RECON_MAX_ROWS,
} from '../helpers/reconciliation-columns';
import { buildReconSnapshot } from '../helpers/reconciliation-snapshot.helper';
import { buildReconciliationWorkbook } from '../helpers/reconciliation-workbook.helper';
import { NetoffFlowCommandService } from './netoff-flow-command.service';
import {
  ReconciliationDataService,
  type ReconExportScope,
} from './reconciliation-data.service';
import { ReconciliationFileService } from './reconciliation-file.service';

/** Sinh file đối chiếu: đồng bộ V1, chụp số liệu, lưu lô và file. */
@Injectable()
export class ReconciliationExportService {
  constructor(
    @InjectRepository(ReconciliationBatch)
    private readonly batches: Repository<ReconciliationBatch>,
    private readonly data: ReconciliationDataService,
    private readonly flow: NetoffFlowCommandService,
    private readonly files: ReconciliationFileService,
  ) {}

  async export(scope: ReconExportScope, userId: string | null) {
    const sources = await this.data.exportSources(scope);
    if (!sources.length) {
      throw new BadRequestException('Không có dòng tiền nào trong phạm vi');
    }
    const ids = sources.map((s) => s.id);
    if (ids.length > RECON_MAX_ROWS) this.tooLarge(RECON_MAX_ROWS, 'dòng tiền');
    await this.flow.refresh(ids);
    const pairs = await this.data.pairs(ids);
    const invoices = await this.data.invoices(
      pairs.map((p) => p.target_id),
      scope.dateFrom,
      scope.dateTo,
    );
    if (invoices.length > RECON_MAX_INVOICES) {
      this.tooLarge(RECON_MAX_INVOICES, 'hóa đơn');
    }
    const { snapshot, sheet, lists } = buildReconSnapshot({
      sources,
      pairs,
      invoices,
      partners: await this.data.partners(),
      branches: await this.data.branches(),
    });
    if (sheet.length > RECON_MAX_ROWS) this.tooLarge(RECON_MAX_ROWS, 'dòng');

    const batch = await this.batches.save(
      this.batches.create({
        kind: 'EXPORT',
        status: 'EXPORTED',
        parentId: null,
        sourceType: scope.sourceType,
        accountId: scope.accountId,
        dateFrom: scope.dateFrom,
        dateTo: scope.dateTo,
        snapshot: { ...snapshot },
        changes: [],
        actorId: userId,
      }),
    );
    const buffer = await buildReconciliationWorkbook({
      batchId: batch.id,
      rows: sheet,
      ...lists,
    });
    const fileName = `doi-chieu-${scope.sourceType.toLowerCase()}-${scope.dateFrom}_${scope.dateTo}.xlsx`;
    await this.files.store(batch, fileName, buffer, userId);
    return { batchId: batch.id, fileName, buffer };
  }

  private tooLarge(max: number, unit: string): never {
    throw new BadRequestException(
      `Vượt ${max} ${unit}, hãy thu hẹp khoảng ngày`,
    );
  }
}
