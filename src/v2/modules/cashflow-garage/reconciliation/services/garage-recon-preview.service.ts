import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  buildGarageReconChanges,
  checkGarageReconCreates,
  type GarageReconChange,
} from '../helpers/garage-recon-changes.helper';
import type { GarageReconParsedFile } from '../helpers/garage-recon-parse.helper';
import {
  readGarageReconRows,
  type GarageReconRowError,
} from '../helpers/garage-recon-rows.helper';
import type { GarageReconExportSnapshot } from '../helpers/garage-recon.types';
import { GarageReconDataService } from './garage-recon-data.service';
import { GarageReconFileService } from './garage-recon-file.service';

export interface GarageReconPreviewInput {
  exported: ReconciliationBatchGarage;
  parsed: GarageReconParsedFile;
  file: { originalname: string; buffer: Buffer };
  /** Chi nhánh người dùng đang chọn; null = không giới hạn. */
  branchId: string | null;
  userId: string | null;
}

export interface GarageReconPreviewResult {
  batchId: string;
  changes: GarageReconChange[];
  errors: GarageReconRowError[];
}

/** Đọc file upload, so ba chiều, kiểm quy tắc và lưu lô chờ áp dụng. Không ghi phiếu. */
@Injectable()
export class GarageReconPreviewService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly data: GarageReconDataService,
    private readonly files: GarageReconFileService,
  ) {}

  async preview(
    input: GarageReconPreviewInput,
  ): Promise<GarageReconPreviewResult> {
    const { exported, parsed, file, branchId, userId } = input;
    const snapshot = exported.snapshot as unknown as GarageReconExportSnapshot;
    const read = readGarageReconRows({ parsed: parsed.rows, snapshot });
    const caseIds = Object.keys(snapshot.cases);
    const current = await this.data.current(caseIds);
    const diffed = buildGarageReconChanges({
      snapshot,
      rows: read.rows,
      current,
    });
    const codes = diffed.map((c) => c.draft?.managementCode ?? '');
    const checked = checkGarageReconCreates(diffed, {
      cases: snapshot.cases,
      caseStates: await this.data.caseStates(caseIds),
      managements: await this.data.managements(codes),
      branchId,
      extraErrors: await this.data.commissionErrors(diffed),
    });
    const errors = [...read.errors, ...checked.errors].sort(
      (a, b) => a.rowNumber - b.rowNumber,
    );
    const batch = await this.batches.save(
      this.batches.create({
        kind: 'UPLOAD',
        status: 'PREVIEWED',
        parentId: exported.id,
        branchId: exported.branchId,
        dateFrom: exported.dateFrom,
        dateTo: exported.dateTo,
        caseIds: exported.caseIds,
        snapshot: { rows: read.rows, errors },
        changes: checked.changes,
        actorId: userId,
      }),
    );
    await this.files.store(batch, file.originalname, file.buffer, userId);
    return { batchId: batch.id, changes: checked.changes, errors };
  }
}
