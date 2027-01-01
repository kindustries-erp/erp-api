import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { withCounts } from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  buildReconciliationGarageChanges,
  checkReconciliationGarageCreates,
  type ReconciliationGarageCaseState,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
} from '../helpers/reconciliation-garage-changes.helper';
import {
  checkReconciliationGarageInvoiceLinks,
  readReconciliationGarageInvoiceRows,
} from '../helpers/reconciliation-garage-invoice-changes.helper';
import {
  checkReconciliationGarageManagementLinks,
  managementLinkCodes,
  toManagementLinks,
} from '../helpers/reconciliation-garage-links.helper';
import type { ReconciliationGarageParsedFile } from '../helpers/reconciliation-garage-parse.helper';
import {
  readReconciliationGarageRows,
  type ReconciliationGarageRowError,
} from '../helpers/reconciliation-garage-rows.helper';
import { buildReconciliationGarageReview } from '../helpers/reconciliation-garage-review.helper';
import type { ReconciliationGarageReview } from '../helpers/reconciliation-garage-review.types';
import type { ReconciliationGarageExportSnapshot } from '../helpers/reconciliation-garage.types';
import { ReconciliationGarageBatchService } from './reconciliation-garage-batch.service';
import { ReconciliationGarageDataService } from './reconciliation-garage-data.service';
import { ReconciliationGarageFileService } from './reconciliation-garage-file.service';
import { ReconciliationGarageWorkPreviewService } from './reconciliation-garage-work-preview.service';

export interface ReconciliationGaragePreviewInput {
  exported: ReconciliationBatchGarage;
  parsed: ReconciliationGarageParsedFile;
  /** `null`: đối soát trên web, lô không có file. */
  file: { originalname: string; buffer: Buffer } | null;
  /** Phiên web: số hàng → khóa hàng nháp, để bỏ ô đã ghi khỏi nháp sau khi áp. */
  draftKeys?: Record<string, string>;
  userId: string | null;
}

export interface ReconciliationGaragePreviewResult {
  batchId: string;
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
  /** Toàn bộ dòng file nhóm theo PDV cho drawer xem trước; không lưu vào lô. */
  review: ReconciliationGarageReview;
}

/** Đọc file upload, so ba chiều, kiểm quy tắc và lưu lô chờ áp dụng. Không ghi phiếu. */
@Injectable()
export class ReconciliationGaragePreviewService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly data: ReconciliationGarageDataService,
    private readonly files: ReconciliationGarageFileService,
    private readonly lifecycle: ReconciliationGarageBatchService,
    private readonly work: ReconciliationGarageWorkPreviewService,
  ) {}

  async preview(
    input: ReconciliationGaragePreviewInput,
  ): Promise<ReconciliationGaragePreviewResult> {
    const { exported, parsed, file, draftKeys, userId } = input;
    const snapshot =
      exported.snapshot as unknown as ReconciliationGarageExportSnapshot;
    const current = await this.data.current(Object.keys(snapshot.cases));
    const { work } = snapshot;
    if (!!parsed.workRows !== !!work) {
      throw new BadRequestException(
        'File không khớp lần tải, hãy tải lại file mới rồi điền',
      );
    }
    const read =
      parsed.workRows && work
        ? {
            rows: [],
            ...(await this.work.changes({
              snapshot: { ...snapshot, work },
              rows: parsed.workRows,
              current,
              userId,
              canEditLinks: !file,
            })),
          }
        : await this.legacyChanges(snapshot, parsed, current);
    const { changes } = read;
    const errors = [...read.errors].sort((a, b) => a.rowNumber - b.rowNumber);
    const batch = await this.batches.save(
      this.batches.create({
        kind: 'UPLOAD',
        channel: file ? 'FILE' : 'WEB',
        status: 'PREVIEWED',
        parentId: exported.id,
        branchId: exported.branchId,
        dateFrom: exported.dateFrom,
        dateTo: exported.dateTo,
        caseIds: exported.caseIds,
        snapshot: {
          rows: read.rows,
          errors,
          ...(draftKeys ? { draftKeys } : {}),
        },
        changes,
        ...withCounts(changes),
        actorId: userId,
      }),
    );
    if (file) {
      await this.files.storeOrDiscard(
        batch,
        file.originalname,
        file.buffer,
        userId,
      );
    }
    // Lô chờ cũ của cùng file xuất không còn dùng: chỉ lô mới nhất được áp.
    await this.lifecycle.discardSiblings(this.batches.manager, batch);
    const review = buildReconciliationGarageReview({
      snapshot,
      parsedRows: parsed.rows,
      invoiceRows: parsed.invoiceRows,
      workRows: parsed.workRows,
      uploaded: read.rows,
      current,
      changes,
      errors,
    });
    return { batchId: batch.id, changes, errors, review };
  }

  /** File tải từ bản cũ: đọc sheet Đối chiếu và Hóa đơn như trước. */
  private async legacyChanges(
    snapshot: ReconciliationGarageExportSnapshot,
    parsed: ReconciliationGarageParsedFile,
    current: ReconciliationGarageCurrent,
  ) {
    const read = readReconciliationGarageRows({
      parsed: parsed.rows,
      snapshot,
    });
    const caseIds = Object.keys(snapshot.cases);
    const diffed = toManagementLinks(
      buildReconciliationGarageChanges({ snapshot, rows: read.rows, current }),
    );
    const codes = [
      ...diffed.map((c) => c.draft?.managementCode ?? ''),
      ...managementLinkCodes(diffed),
    ];
    const caseStates = await this.data.caseStates(caseIds);
    const managements = await this.data.managements(codes);
    const checked = checkReconciliationGarageCreates(diffed, {
      cases: snapshot.cases,
      caseStates,
      managements,
      extraErrors: await this.data.commissionErrors(diffed),
    });
    const linked = checkReconciliationGarageManagementLinks(checked.changes, {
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
    return {
      rows: read.rows,
      changes: [...linked.changes, ...invoices.changes],
      errors: [
        ...read.errors,
        ...checked.errors,
        ...linked.errors,
        ...invoices.errors,
      ],
    };
  }

  /** Sheet Hóa đơn: dòng mới tra hóa đơn rồi thành LINK_ADD(INVOICE); dòng đã gắn bị xóa hay sửa chỉ để xem. */
  private async invoiceChanges(
    snapshot: ReconciliationGarageExportSnapshot,
    parsed: ReconciliationGarageParsedFile,
    current: ReconciliationGarageCurrent,
    caseStates: Map<string, ReconciliationGarageCaseState>,
  ) {
    if (!parsed.invoiceRows || !snapshot.invoices) {
      return { changes: [], errors: [] };
    }
    const linked = await this.data.linkedInvoices(Object.keys(snapshot.cases));
    const read = readReconciliationGarageInvoiceRows({
      snapshot,
      rows: parsed.invoiceRows,
      current,
      linked,
    });
    const checked = checkReconciliationGarageInvoiceLinks(read.candidates, {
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
