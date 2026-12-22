import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CasePnlDetailService } from '@/v2/modules/cases-garage/services/case-pnl-detail.service';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  RECONCILIATION_GARAGE_MAX_CASES,
  RECONCILIATION_GARAGE_MAX_ROWS,
} from '../helpers/reconciliation-garage-columns';
import { reconciliationGarageInvoiceLabels } from '../helpers/reconciliation-garage-case-row.helper';
import { buildReconciliationGarageInvoiceSnapshot } from '../helpers/reconciliation-garage-invoice-sheet.helper';
import { buildReconciliationGarageSnapshot } from '../helpers/reconciliation-garage-snapshot.helper';
import { buildReconciliationGarageWorkbook } from '../helpers/reconciliation-garage-workbook.helper';
import {
  ReconciliationGarageDataService,
  type ReconciliationGarageScope,
} from './reconciliation-garage-data.service';
import { ReconciliationGarageFileService } from './reconciliation-garage-file.service';

export interface ReconciliationGarageExportResult {
  batchId: string;
  fileName: string;
  buffer: Buffer;
  caseCount: number;
}

/** Sinh file đối chiếu thu chi PDV: dòng PDV theo "Chi tiết trong kỳ", chụp PDV + phiếu, lưu lô EXPORT và file. */
@Injectable()
export class ReconciliationGarageExportService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly data: ReconciliationGarageDataService,
    private readonly files: ReconciliationGarageFileService,
    private readonly pnl: CasePnlDetailService,
  ) {}

  async export(
    scope: ReconciliationGarageScope,
    userId: string | null,
  ): Promise<ReconciliationGarageExportResult> {
    const cases = await this.data.cases(
      scope,
      RECONCILIATION_GARAGE_MAX_CASES + 1,
    );
    if (!cases.length) {
      throw new BadRequestException('Không có phiếu dịch vụ nào trong phạm vi');
    }
    if (cases.length > RECONCILIATION_GARAGE_MAX_CASES) {
      this.tooLarge(RECONCILIATION_GARAGE_MAX_CASES, 'phiếu dịch vụ');
    }
    const caseIds = cases.map((c) => c.id);
    const vouchers = await this.data.vouchers(caseIds);
    const links = await this.data.invoiceLinks(caseIds);
    const pnlRows = await this.pnl.loadForCases(caseIds);
    const { snapshot, sheet } = buildReconciliationGarageSnapshot({
      cases,
      vouchers,
      pnl: new Map(pnlRows.map((r) => [r.caseId ?? '', r])),
      invoiceLabels: reconciliationGarageInvoiceLabels(links),
    });
    const invoice = buildReconciliationGarageInvoiceSnapshot(cases, links);
    if (sheet.length > RECONCILIATION_GARAGE_MAX_ROWS) {
      this.tooLarge(RECONCILIATION_GARAGE_MAX_ROWS, 'dòng');
    }
    const batch = await this.batches.save(
      this.batches.create({
        kind: 'EXPORT',
        status: 'EXPORTED',
        parentId: null,
        branchId: null,
        dateFrom: scope.dateFrom,
        dateTo: scope.dateTo,
        caseIds: cases.map((c) => c.id),
        snapshot: { ...snapshot, invoices: invoice.invoices },
        changes: [],
        actorId: userId,
      }),
    );
    const buffer = await buildReconciliationGarageWorkbook({
      batchId: batch.id,
      rows: sheet,
      invoiceRows: invoice.sheet,
    });
    const fileName = exportFileName(scope, cases[0].code);
    await this.files.storeOrDiscard(batch, fileName, buffer, userId);
    return { batchId: batch.id, fileName, buffer, caseCount: cases.length };
  }

  private tooLarge(max: number, unit: string): never {
    throw new BadRequestException(
      `Vượt ${max} ${unit}, hãy thu hẹp khoảng ngày`,
    );
  }
}

export function exportFileName(
  scope: ReconciliationGarageScope,
  firstCode: string,
): string {
  if (scope.caseIds?.length === 1) return `doi-chieu-pdv-${firstCode}.xlsx`;
  if (scope.dateFrom || scope.dateTo) {
    return `doi-chieu-pdv-${scope.dateFrom ?? ''}_${scope.dateTo ?? ''}.xlsx`;
  }
  return 'doi-chieu-pdv.xlsx';
}
