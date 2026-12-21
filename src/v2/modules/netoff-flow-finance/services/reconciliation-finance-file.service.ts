import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  AbstractReconciliationFileService,
  RECONCILIATION_ATTACHMENT_PORT,
  RECONCILIATION_XLSX_MIME,
  type ReconciliationAttachmentPort,
  type ReconciliationFile,
  type ReconRowError,
} from '@/v2/core/engines/reconciliation';
import { FileOwnerType } from '@/v2/core/platform/file-attachments';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import {
  buildReconResultWorkbook,
  reconResultLabels,
  type ReconResultChange,
} from '../helpers/reconciliation-finance-result.helper';

export const XLSX_MIME = RECONCILIATION_XLSX_MIME;

/** Lưu và đọc lại file của lô đối chiếu sao kê; file kết quả dựng từ dòng, thay đổi và lỗi của lô. */
@Injectable()
export class ReconciliationFinanceFileService extends AbstractReconciliationFileService<ReconciliationBatchFinance> {
  constructor(
    @InjectRepository(ReconciliationBatchFinance)
    batches: Repository<ReconciliationBatchFinance>,
    @Inject(RECONCILIATION_ATTACHMENT_PORT)
    attachments: ReconciliationAttachmentPort,
  ) {
    super(batches, attachments, FileOwnerType.NETOFF_RECONCILIATION);
  }

  protected buildResult(
    batch: ReconciliationBatchFinance,
    original: ReconciliationFile,
  ): Promise<Buffer> {
    const saved = batch.snapshot as {
      rows?: { rowNumber: number }[];
      errors?: ReconRowError[];
    };
    return buildReconResultWorkbook(
      original.buffer,
      reconResultLabels(
        saved.rows ?? [],
        batch.changes as ReconResultChange[],
        saved.errors ?? [],
      ),
    );
  }
}
