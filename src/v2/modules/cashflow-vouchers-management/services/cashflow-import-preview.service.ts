import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import type {
  CashflowImportPreview,
  CashflowImportPreviewRow,
} from '../dto/cashflow-import.dto';
import { closingCutoff, vnDateOf } from '../helpers/statement-import.helper';
import type { StatementFile } from '../helpers/statement-parsers';
import {
  checkFileBalances,
  projectBalance,
} from '../import/statement-balance-check';
import {
  changesOf,
  planImport,
  type PlannedRow,
} from '../import/statement-import.planner';
import {
  CashflowImportReaderService,
  type CashflowImportTarget,
} from './cashflow-import-reader.service';
import { CashflowStatementGapService } from './cashflow-statement-gap.service';

function toPreviewRow(
  p: PlannedRow,
  countsInClosing: (at: Date) => boolean,
): CashflowImportPreviewRow {
  const { row, suspectOf } = p;
  return {
    key: p.key,
    fileIndex: p.fileIndex,
    rowNumber: row.rowNumber ?? 0,
    status: p.status,
    transactedAt: row.transactedAt.toISOString(),
    transDate: vnDateOf(row.transactedAt),
    referenceNumber: row.referenceNumber,
    debitAmount: row.debitAmount,
    creditAmount: row.creditAmount,
    balance: row.balance,
    description: row.description,
    correspondentName: row.correspondentName,
    countsInClosing: countsInClosing(row.transactedAt),
    changes: p.status === 'UPDATE' && p.existing ? changesOf(p) : [],
    suspectOf: suspectOf
      ? {
          voucherCode: suspectOf.voucherCode,
          source: suspectOf.source,
          description: suspectOf.description ?? null,
        }
      : null,
  };
}

/** Kiểm tra file trước khi import: cùng cách đọc và cùng kế hoạch với import, không ghi gì vào DB. */
@Injectable()
export class CashflowImportPreviewService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly reader: CashflowImportReaderService,
    private readonly gaps: CashflowStatementGapService,
  ) {}

  async preview(
    files: StatementFile[],
    target: CashflowImportTarget,
  ): Promise<CashflowImportPreview> {
    const read = await this.reader.read(files, target);
    const existing = await this.reader.findExisting(
      this.dataSource.manager,
      read.account,
      read.rows.flat(),
    );
    const plan = planImport(read.rows, existing);

    const file = checkFileBalances(read.rows);
    const cutoff = file.closingAt && closingCutoff(file.closingAt);
    const system = cutoff
      ? await this.reader.systemBalance(read.account, cutoff)
      : null;
    const countsInClosing = (at: Date) =>
      !!system && !!cutoff && at <= cutoff && vnDateOf(at) >= system.periodDate;

    const issues = read.files.flatMap((f, fileIndex) =>
      f.issues.map((issue) => ({ fileIndex, ...issue })),
    );
    const count = (status: PlannedRow['status']) =>
      plan.filter((p) => p.status === status).length;
    const total = (key: 'creditAmount' | 'debitAmount') =>
      plan
        .filter((p) => p.status === 'NEW')
        .reduce((sum, p) => sum + p.row[key], 0);
    return {
      files: read.files.map((f) => ({
        fileName: f.fileName,
        format: f.format,
        rowCount: f.rows.length,
      })),
      rows: plan.map((p) => toPreviewRow(p, countsInClosing)),
      issues,
      summary: {
        newCount: count('NEW'),
        updateCount: count('UPDATE'),
        duplicateCount: count('DUPLICATE'),
        suspectCount: count('SUSPECT'),
        emptyCount: read.emptyCount,
        errorCount: issues.filter((i) => i.severity === 'error').length,
        newCredit: total('creditAmount'),
        newDebit: total('debitAmount'),
      },
      balanceCheck: {
        breaks: file.breaks,
        fileClosing: file.fileClosing,
        closingAt: file.closingAt?.toISOString() ?? null,
        computedClosing: projectBalance(system, plan, cutoff),
      },
      gapsAfter: await this.gaps.find(read.account, plan),
    };
  }
}
