import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  AbstractReconciliationFileService,
  RECONCILIATION_ATTACHMENT_PORT,
  RECONCILIATION_XLSX_MIME,
  type ReconciliationAttachmentPort,
  type ReconciliationFile,
} from '@/v2/core/engines/reconciliation';
import { FileOwnerType } from '@/v2/core/platform/file-attachments';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { parseReconciliationGarageFile } from '../helpers/reconciliation-garage-parse.helper';
import {
  buildReconciliationGarageResultWorkbook,
  type ReconciliationGarageResultChange,
} from '../helpers/reconciliation-garage-result.helper';
import { buildReconciliationGarageReview } from '../helpers/reconciliation-garage-review.helper';
import type {
  ReconciliationGarageRowError,
  ReconciliationGarageUploadedRow,
} from '../helpers/reconciliation-garage-rows.helper';
import type { ReconciliationGarageExportSnapshot } from '../helpers/reconciliation-garage.types';

export const XLSX_MIME = RECONCILIATION_XLSX_MIME;

/** Lưu và đọc lại file của lô đối chiếu PDV; file kết quả dựng lại từ lô và lô xuất. */
@Injectable()
export class ReconciliationGarageFileService extends AbstractReconciliationFileService<ReconciliationBatchGarage> {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    batches: Repository<ReconciliationBatchGarage>,
    @Inject(RECONCILIATION_ATTACHMENT_PORT)
    attachments: ReconciliationAttachmentPort,
  ) {
    super(batches, attachments, FileOwnerType.GARAGE_CASE_RECONCILIATION);
  }

  /** File upload + cột "Kết quả" từng dòng, dựng lại từ lô upload và lô xuất. */
  protected async buildResult(
    batch: ReconciliationBatchGarage,
    original: ReconciliationFile,
  ): Promise<Buffer> {
    const exported = batch.parentId
      ? await this.batches.findOne({ where: { id: batch.parentId } })
      : null;
    if (!exported) throw new NotFoundException('Không tìm thấy lô tải file');
    const parsed = await parseReconciliationGarageFile(original.buffer);
    const saved = batch.snapshot as {
      rows?: ReconciliationGarageUploadedRow[];
      errors?: ReconciliationGarageRowError[];
    };
    const changes = batch.changes as ReconciliationGarageResultChange[];
    const review = buildReconciliationGarageReview({
      snapshot:
        exported.snapshot as unknown as ReconciliationGarageExportSnapshot,
      parsedRows: parsed.rows,
      invoiceRows: parsed.invoiceRows,
      workRows: parsed.workRows,
      uploaded: saved.rows ?? [],
      current: { vouchers: new Map(), groups: new Map() },
      changes,
      errors: saved.errors ?? [],
    });
    return buildReconciliationGarageResultWorkbook(
      original.buffer,
      review,
      changes,
    );
  }
}
