import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { withCounts } from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import type { ReconciliationGarageChange } from '../helpers/reconciliation-garage-changes.helper';
import type { ReconciliationGarageRowError } from '../helpers/reconciliation-garage-rows.helper';
import { buildReconciliationGarageReview } from '../helpers/reconciliation-garage-review.helper';
import type { ReconciliationGarageReview } from '../helpers/reconciliation-garage-review.types';
import type { WorkParsedRow } from '../helpers/reconciliation-garage-work-parse.helper';
import type { WorkSnapshot } from '../helpers/reconciliation-garage-work.types';
import type { ReconciliationGarageExportSnapshot } from '../helpers/reconciliation-garage.types';
import { ReconciliationGarageBatchService } from './reconciliation-garage-batch.service';
import { ReconciliationGarageDataService } from './reconciliation-garage-data.service';
import { ReconciliationGarageWorkPreviewService } from './reconciliation-garage-work-preview.service';

export interface ReconciliationGaragePreviewInput {
  exported: ReconciliationBatchGarage;
  /** Các hàng có ô đã điền. */
  workRows: WorkParsedRow[];
  /** Số hàng → khóa hàng nháp, để bỏ ô đã ghi khỏi nháp sau khi áp. */
  draftKeys?: Record<string, string>;
  userId: string | null;
}

export interface ReconciliationGaragePreviewResult {
  batchId: string;
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
  /** Các hàng đã điền nhóm theo PDV cho drawer xem trước; không lưu vào lô. */
  review: ReconciliationGarageReview;
}

/** Kiểm các hàng đã điền với hệ thống và lưu lô chờ áp dụng. Không ghi phiếu. */
@Injectable()
export class ReconciliationGaragePreviewService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly data: ReconciliationGarageDataService,
    private readonly lifecycle: ReconciliationGarageBatchService,
    private readonly work: ReconciliationGarageWorkPreviewService,
  ) {}

  async preview(
    input: ReconciliationGaragePreviewInput,
  ): Promise<ReconciliationGaragePreviewResult> {
    const { exported, workRows, draftKeys, userId } = input;
    const snapshot =
      exported.snapshot as unknown as ReconciliationGarageExportSnapshot & {
        work: WorkSnapshot;
      };
    const current = await this.data.current(Object.keys(snapshot.cases));
    const read = await this.work.changes({
      snapshot,
      rows: workRows,
      current,
      userId,
    });
    const { changes } = read;
    const errors = [...read.errors].sort((a, b) => a.rowNumber - b.rowNumber);
    const batch = await this.batches.save(
      this.batches.create({
        kind: 'UPLOAD',
        channel: 'WEB',
        status: 'PREVIEWED',
        parentId: exported.id,
        branchId: exported.branchId,
        dateFrom: exported.dateFrom,
        dateTo: exported.dateTo,
        caseIds: exported.caseIds,
        snapshot: {
          rows: [],
          errors,
          ...(draftKeys ? { draftKeys } : {}),
        },
        changes,
        ...withCounts(changes),
        actorId: userId,
      }),
    );
    // Lô chờ cũ của cùng phiên không còn dùng: chỉ lô mới nhất được áp.
    await this.lifecycle.discardSiblings(this.batches.manager, batch);
    const review = buildReconciliationGarageReview({
      snapshot,
      parsedRows: [],
      invoiceRows: null,
      workRows,
      uploaded: [],
      current,
      changes,
      errors,
    });
    return { batchId: batch.id, changes, errors, review };
  }
}
