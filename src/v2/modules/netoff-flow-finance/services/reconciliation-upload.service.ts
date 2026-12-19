import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { MAX_NETOFF_BATCH_LINES } from '@/v2/core/flows/netoff';

import {
  diffReconciliation,
  type ReconRowError,
} from '@/v2/core/engines/reconciliation';

import { ReconciliationBatch } from '../entities/reconciliation-batch.entity';
import {
  describeChanges,
  toNetoffCommand,
} from '../helpers/reconciliation-changes.helper';
import type { ReconParsedFile } from '../helpers/reconciliation-parse.helper';
import { readReconciliationRows } from '../helpers/reconciliation-rows.helper';
import { squashText } from '../helpers/reconciliation-snapshot.helper';
import type {
  ReconExportSnapshot,
  ReconStoredChange,
} from '../helpers/reconciliation.types';
import { NetoffFlowCommandService } from './netoff-flow-command.service';
import { ReconciliationDataService } from './reconciliation-data.service';
import { ReconciliationFileService } from './reconciliation-file.service';

export interface ReconUploadInput {
  exported: ReconciliationBatch;
  parsed: ReconParsedFile;
  file: { originalname: string; buffer: Buffer };
  /** Dòng tiền còn tồn tại và nằm trong chi nhánh đang chọn. */
  visibleIds: Set<string>;
  userId: string | null;
}

/** Đọc file upload, so ba chiều và lưu lô chờ xác nhận. Không ghi số liệu nghiệp vụ. */
@Injectable()
export class ReconciliationUploadService {
  constructor(
    @InjectRepository(ReconciliationBatch)
    private readonly batches: Repository<ReconciliationBatch>,
    private readonly data: ReconciliationDataService,
    private readonly flow: NetoffFlowCommandService,
    private readonly files: ReconciliationFileService,
  ) {}

  async preview(input: ReconUploadInput) {
    const { exported, parsed, file, visibleIds, userId } = input;
    const snapshot = exported.snapshot as unknown as ReconExportSnapshot;
    const typedInvoices = await this.data.invoicesByCode(
      parsed.rows
        .map((r) => squashText(r.cells.invoice))
        .filter((label) => label && !snapshot.invoices[label]),
    );
    const read = readReconciliationRows({
      parsed: parsed.rows,
      snapshot,
      typedInvoices,
    });
    const errors: ReconRowError[] = [...read.errors];
    const rows = read.rows.filter((row) => {
      if (visibleIds.has(row.entityId)) return true;
      errors.push({
        rowNumber: row.rowNumber,
        message: 'Dòng tiền không còn hoặc ngoài chi nhánh đang chọn',
      });
      return false;
    });
    const ids = [...new Set(rows.map((r) => r.entityId))];
    const { current, pairs } = await this.data.current(ids);
    const diff = diffReconciliation({
      snapshot: snapshot.rows,
      uploaded: rows,
      current,
    });
    errors.push(...diff.errors);
    const changes = describeChanges(diff.changes, snapshot, typedInvoices);
    errors.push(...(await this.netoffErrors(changes, pairs)));
    errors.sort((a, b) => a.rowNumber - b.rowNumber);

    const batch = await this.batches.save(
      this.batches.create({
        kind: 'UPLOAD',
        status: 'PREVIEWED',
        parentId: exported.id,
        sourceType: exported.sourceType,
        accountId: exported.accountId,
        dateFrom: exported.dateFrom,
        dateTo: exported.dateTo,
        snapshot: { rows, errors },
        changes,
        actorId: userId,
      }),
    );
    await this.files.store(batch, file.originalname, file.buffer, userId);
    return { batchId: batch.id, changes, errors };
  }

  /** Chạy thử phần cấn trừ qua lõi để báo vượt dư, sai chiều... ngay ở màn xem trước. */
  private async netoffErrors(
    changes: ReconStoredChange[],
    pairs: Parameters<typeof toNetoffCommand>[1],
  ): Promise<ReconRowError[]> {
    const command = toNetoffCommand(
      changes.filter((c) => !c.conflict),
      pairs,
      (c) => Number(c.after),
    );
    if (!command.lines.length && !command.reversalIds.length) return [];
    const { issues } = await this.flow.apply(
      command,
      { actorId: null, idempotencyKey: null, dryRun: true, note: null },
      { maxLines: MAX_NETOFF_BATCH_LINES },
    );
    return issues.map(({ rowNumber, message }) => {
      // `rowNumber` của lõi là thứ tự dòng trong lệnh, đổi về dòng trong file Excel.
      const line = rowNumber ? command.lines[rowNumber - 1] : undefined;
      const change = changes.find(
        (c) => c.entityId === line?.sourceId && c.linkId === line.targetId,
      );
      return { rowNumber: change?.rowNumber ?? 0, message };
    });
  }
}
