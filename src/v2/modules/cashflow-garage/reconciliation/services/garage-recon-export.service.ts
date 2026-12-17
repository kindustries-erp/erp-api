import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CasePnlDetailService } from '@/v2/modules/cases-garage/services/case-pnl-detail.service';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  GARAGE_RECON_MAX_CASES,
  GARAGE_RECON_MAX_ROWS,
} from '../helpers/garage-recon-columns';
import { garageReconInvoiceLabels } from '../helpers/garage-recon-case-row.helper';
import { buildGarageReconInvoiceSnapshot } from '../helpers/garage-recon-invoice-sheet.helper';
import { buildGarageReconSnapshot } from '../helpers/garage-recon-snapshot.helper';
import { buildGarageReconWorkbook } from '../helpers/garage-recon-workbook.helper';
import {
  GarageReconDataService,
  type GarageReconScope,
} from './garage-recon-data.service';
import { GarageReconFileService } from './garage-recon-file.service';

export interface GarageReconExportResult {
  batchId: string;
  fileName: string;
  buffer: Buffer;
  caseCount: number;
}

/** Sinh file đối chiếu thu chi PDV: dòng PDV theo "Chi tiết trong kỳ", chụp PDV + phiếu, lưu lô EXPORT và file. */
@Injectable()
export class GarageReconExportService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly data: GarageReconDataService,
    private readonly files: GarageReconFileService,
    private readonly pnl: CasePnlDetailService,
  ) {}

  async export(
    scope: GarageReconScope,
    userId: string | null,
  ): Promise<GarageReconExportResult> {
    const cases = await this.data.cases(scope, GARAGE_RECON_MAX_CASES + 1);
    if (!cases.length) {
      throw new BadRequestException('Không có phiếu dịch vụ nào trong phạm vi');
    }
    if (cases.length > GARAGE_RECON_MAX_CASES) {
      this.tooLarge(GARAGE_RECON_MAX_CASES, 'phiếu dịch vụ');
    }
    const caseIds = cases.map((c) => c.id);
    const vouchers = await this.data.vouchers(caseIds);
    const links = await this.data.invoiceLinks(caseIds);
    const pnlRows = await this.pnl.loadForCases(caseIds);
    const { snapshot, sheet } = buildGarageReconSnapshot({
      cases,
      vouchers,
      pnl: new Map(pnlRows.map((r) => [r.caseId ?? '', r])),
      invoiceLabels: garageReconInvoiceLabels(links),
    });
    const invoice = buildGarageReconInvoiceSnapshot(cases, links);
    if (sheet.length > GARAGE_RECON_MAX_ROWS) {
      this.tooLarge(GARAGE_RECON_MAX_ROWS, 'dòng');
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
    const buffer = await buildGarageReconWorkbook({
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
  scope: GarageReconScope,
  firstCode: string,
): string {
  if (scope.caseIds?.length === 1) return `doi-chieu-pdv-${firstCode}.xlsx`;
  if (scope.dateFrom || scope.dateTo) {
    return `doi-chieu-pdv-${scope.dateFrom ?? ''}_${scope.dateTo ?? ''}.xlsx`;
  }
  return 'doi-chieu-pdv.xlsx';
}
