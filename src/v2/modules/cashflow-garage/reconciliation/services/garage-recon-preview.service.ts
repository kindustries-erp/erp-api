import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  buildGarageReconChanges,
  checkGarageReconCreates,
  type GarageReconCaseState,
  type GarageReconChange,
  type GarageReconCurrent,
} from '../helpers/garage-recon-changes.helper';
import {
  checkGarageReconInvoiceLinks,
  readGarageReconInvoiceRows,
} from '../helpers/garage-recon-invoice-changes.helper';
import {
  checkGarageReconManagementLinks,
  managementLinkCodes,
  toManagementLinks,
} from '../helpers/garage-recon-links.helper';
import type { GarageReconParsedFile } from '../helpers/garage-recon-parse.helper';
import {
  readGarageReconRows,
  type GarageReconRowError,
} from '../helpers/garage-recon-rows.helper';
import { buildGarageReconReview } from '../helpers/garage-recon-review.helper';
import type { GarageReconReview } from '../helpers/garage-recon-review.types';
import type { GarageReconExportSnapshot } from '../helpers/garage-recon.types';
import { GarageReconDataService } from './garage-recon-data.service';
import { GarageReconFileService } from './garage-recon-file.service';

export interface GarageReconPreviewInput {
  exported: ReconciliationBatchGarage;
  parsed: GarageReconParsedFile;
  file: { originalname: string; buffer: Buffer };
  userId: string | null;
}

export interface GarageReconPreviewResult {
  batchId: string;
  changes: GarageReconChange[];
  errors: GarageReconRowError[];
  /** Toàn bộ dòng file nhóm theo PDV cho drawer xem trước; không lưu vào lô. */
  review: GarageReconReview;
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
    const { exported, parsed, file, userId } = input;
    const snapshot = exported.snapshot as unknown as GarageReconExportSnapshot;
    const read = readGarageReconRows({ parsed: parsed.rows, snapshot });
    const caseIds = Object.keys(snapshot.cases);
    const current = await this.data.current(caseIds);
    const diffed = toManagementLinks(
      buildGarageReconChanges({ snapshot, rows: read.rows, current }),
    );
    const codes = [
      ...diffed.map((c) => c.draft?.managementCode ?? ''),
      ...managementLinkCodes(diffed),
    ];
    const caseStates = await this.data.caseStates(caseIds);
    const managements = await this.data.managements(codes);
    const checked = checkGarageReconCreates(diffed, {
      cases: snapshot.cases,
      caseStates,
      managements,
      extraErrors: await this.data.commissionErrors(diffed),
    });
    const linked = checkGarageReconManagementLinks(checked.changes, {
      managements,
      caseStates,
      usedByCode: checked.usedByCode,
      vouchers: await this.data.voucherLinkInfos(
        checked.changes
          .filter((c) => c.kind === 'LINK_ADD')
          .map((c) => c.voucherId ?? ''),
      ),
    });
    const invoices = await this.invoiceChanges(
      snapshot,
      parsed,
      current,
      caseStates,
    );
    const changes = [...linked.changes, ...invoices.changes];
    const errors = [
      ...read.errors,
      ...checked.errors,
      ...linked.errors,
      ...invoices.errors,
    ].sort((a, b) => a.rowNumber - b.rowNumber);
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
        changes,
        actorId: userId,
      }),
    );
    await this.files.storeOrDiscard(
      batch,
      file.originalname,
      file.buffer,
      userId,
    );
    // Lô chờ cũ của cùng file xuất không còn dùng: chỉ lô mới nhất được áp.
    await this.batches.update(
      {
        kind: 'UPLOAD',
        status: 'PREVIEWED',
        parentId: exported.id,
        id: Not(batch.id),
      },
      { status: 'DISCARDED' },
    );
    const review = buildGarageReconReview({
      snapshot,
      parsedRows: parsed.rows,
      invoiceRows: parsed.invoiceRows,
      uploaded: read.rows,
      current,
      changes,
      errors,
    });
    return { batchId: batch.id, changes, errors, review };
  }

  /** Sheet Hóa đơn: dòng mới tra hóa đơn rồi thành LINK_ADD(INVOICE); dòng đã gắn bị xóa hay sửa chỉ để xem. */
  private async invoiceChanges(
    snapshot: GarageReconExportSnapshot,
    parsed: GarageReconParsedFile,
    current: GarageReconCurrent,
    caseStates: Map<string, GarageReconCaseState>,
  ) {
    if (!parsed.invoiceRows || !snapshot.invoices) {
      return { changes: [], errors: [] };
    }
    const linked = await this.data.linkedInvoices(Object.keys(snapshot.cases));
    const read = readGarageReconInvoiceRows({
      snapshot,
      rows: parsed.invoiceRows,
      current,
      linked,
    });
    const checked = checkGarageReconInvoiceLinks(read.candidates, {
      matches: await this.data.findInvoices(read.candidates),
      linked,
      caseStates,
      current,
    });
    return {
      changes: [...read.changes, ...checked.changes],
      errors: [...read.errors, ...checked.errors],
    };
  }
}
