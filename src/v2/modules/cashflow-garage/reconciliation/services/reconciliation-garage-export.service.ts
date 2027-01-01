import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';
import { CasePnlDetailService } from '@/v2/modules/cases-garage/services/case-pnl-detail.service';
import { vnToday } from '@/v2/modules/cases-garage/services/period-debt-query.helper';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  RECONCILIATION_GARAGE_MAX_CASES,
  RECONCILIATION_GARAGE_MAX_FILE_BYTES,
  RECONCILIATION_GARAGE_MAX_ROWS,
  RECONCILIATION_GARAGE_MAX_SOURCE_ROWS,
} from '../helpers/reconciliation-garage-columns';
import { reconciliationGarageInvoiceLabels } from '../helpers/reconciliation-garage-case-row.helper';
import { buildReconciliationGarageInvoiceSnapshot } from '../helpers/reconciliation-garage-invoice-sheet.helper';
import { buildReconciliationGarageSnapshot } from '../helpers/reconciliation-garage-snapshot.helper';
import {
  buildWorkCases,
  buildWorkSnapshot,
} from '../helpers/reconciliation-garage-work-cases.helper';
import { buildWorkRows } from '../helpers/reconciliation-garage-work-rows.helper';
import type { WorkWorkbookData } from '../helpers/reconciliation-garage-work-lines.helper';
import type { ReconciliationGarageCaseInfo } from '../helpers/reconciliation-garage.types';
import { buildReconciliationGarageWorkbook } from '../helpers/reconciliation-garage-workbook.helper';
import {
  ReconciliationGarageDataService,
  type ReconciliationGarageScope,
} from './reconciliation-garage-data.service';
import { ReconciliationGarageFileService } from './reconciliation-garage-file.service';
import {
  ReconciliationGarageSourcesService,
  type WorkPeriod,
} from './reconciliation-garage-sources.service';

export interface ReconciliationGarageExportResult {
  batchId: string;
  fileName: string;
  buffer: Buffer;
  caseCount: number;
}

/** Sinh file đối soát PDV: sheet cũ có dòng PDV theo "Chi tiết trong kỳ", chụp PDV + phiếu, lưu lô EXPORT và file. */
@Injectable()
export class ReconciliationGarageExportService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly data: ReconciliationGarageDataService,
    private readonly files: ReconciliationGarageFileService,
    private readonly pnl: CasePnlDetailService,
    private readonly sources: ReconciliationGarageSourcesService,
  ) {}

  async export(
    scope: ReconciliationGarageScope,
    userId: string | null,
  ): Promise<ReconciliationGarageExportResult> {
    const { cases, snapshot, sheet, invoiceSheet, work } = await this.collect(
      scope,
      userId,
      RECONCILIATION_GARAGE_MAX_CASES,
    );
    const batch = await this.batches.save(
      this.batches.create({
        kind: 'EXPORT',
        status: 'EXPORTED',
        parentId: null,
        branchId: null,
        dateFrom: scope.dateFrom,
        dateTo: scope.dateTo,
        caseIds: cases.map((c) => c.id),
        snapshot,
        changes: [],
        actorId: userId,
      }),
    );
    const buffer = await buildReconciliationGarageWorkbook({
      batchId: batch.id,
      rows: sheet,
      invoiceRows: invoiceSheet,
      work,
    });
    if (buffer.length > RECONCILIATION_GARAGE_MAX_FILE_BYTES) {
      throw new BadRequestException('File vượt 10 MB, hãy thu hẹp khoảng ngày');
    }
    const fileName = exportFileName(scope, cases[0].code);
    await this.files.storeOrDiscard(batch, fileName, buffer, userId);
    return { batchId: batch.id, fileName, buffer, caseCount: cases.length };
  }

  /** Đọc số liệu và chụp ảnh để so khi ghi, dùng chung cho file Excel và phiên web. Không ghi DB. */
  async collect(
    scope: ReconciliationGarageScope,
    userId: string | null,
    maxCases: number,
    /** Trang web: hóa đơn, sao kê lấy cả năm của kỳ thay vì trong kỳ. */
    wholeYear = false,
  ) {
    const cases = await this.data.cases(scope, maxCases + 1);
    if (!cases.length) {
      throw new BadRequestException('Không có phiếu dịch vụ nào trong phạm vi');
    }
    if (cases.length > maxCases) this.tooLarge(maxCases, 'phiếu dịch vụ');
    const caseIds = cases.map((c) => c.id);
    const vouchers = await this.data.vouchers(caseIds);
    const links = await this.data.invoiceLinks(caseIds);
    const pnlRows = await this.pnl.loadForCases(caseIds);
    const pnl = new Map(pnlRows.map((r) => [r.caseId ?? '', r]));
    const { snapshot, sheet } = buildReconciliationGarageSnapshot({
      cases,
      vouchers,
      pnl,
      invoiceLabels: reconciliationGarageInvoiceLabels(links),
    });
    const invoice = buildReconciliationGarageInvoiceSnapshot(cases, links);
    if (sheet.length > RECONCILIATION_GARAGE_MAX_ROWS) {
      this.tooLarge(RECONCILIATION_GARAGE_MAX_ROWS, 'dòng');
    }
    const work = await this.work(scope, cases, pnl, userId, wholeYear);
    return {
      cases,
      sheet,
      invoiceSheet: invoice.sheet,
      work,
      snapshot: {
        ...snapshot,
        invoices: invoice.invoices,
        work: buildWorkSnapshot(
          work.cases,
          work.rows,
          work.sources.debts,
          work.access,
        ),
      },
    };
  }

  /** Dữ liệu sáu sheet đối soát; chứng từ người gọi không được xem thì không đọc. */
  private async work(
    scope: ReconciliationGarageScope,
    cases: ReconciliationGarageCaseInfo[],
    pnl: Map<string, PeriodCasePnlRow>,
    userId: string | null,
    wholeYear: boolean,
  ): Promise<WorkWorkbookData & { documents: WorkPeriod }> {
    const access = await this.sources.access(userId);
    const flags = await this.sources.caseFlags(cases.map((c) => c.id));
    const period = workPeriod(scope, cases);
    const documents = wholeYear ? sourcePeriod(period) : period;
    const sources = await this.sources.load(
      cases,
      flags,
      period,
      access,
      wholeYear ? documents : null,
    );
    const workCases = buildWorkCases(cases, pnl, flags);
    const rows = buildWorkRows(workCases, sources);
    if (rows.length > RECONCILIATION_GARAGE_MAX_SOURCE_ROWS) {
      this.tooLarge(RECONCILIATION_GARAGE_MAX_SOURCE_ROWS, 'dòng đối soát');
    }
    return { cases: workCases, rows, sources, access, documents };
  }

  private tooLarge(max: number, unit: string): never {
    throw new BadRequestException(
      `Vượt ${max} ${unit}, hãy thu hẹp khoảng ngày`,
    );
  }
}

/** Kỳ của các sheet nguồn. File theo phiếu lấy từ đầu tháng của phiếu cũ nhất tới hôm nay. */
export function workPeriod(
  scope: ReconciliationGarageScope,
  cases: { caseDate: string }[],
  today = vnToday(),
): WorkPeriod {
  if (scope.dateFrom && scope.dateTo) {
    return { from: scope.dateFrom, to: scope.dateTo };
  }
  const first = cases.map((c) => c.caseDate).sort()[0];
  return { from: `${first.slice(0, 7)}-01`, to: today };
}

/** Hóa đơn, sao kê để chọn: từ 01/10 năm trước tới hết năm của kỳ, vì chứng từ hay về khác tháng với phiếu. */
export const sourcePeriod = ({ from, to }: WorkPeriod): WorkPeriod => ({
  from: `${Number(from.slice(0, 4)) - 1}-10-01`,
  to: `${to.slice(0, 4)}-12-31`,
});

export function exportFileName(
  scope: ReconciliationGarageScope,
  firstCode: string,
): string {
  if (scope.caseIds?.length === 1) return `doi-soat-pdv-${firstCode}.xlsx`;
  if (scope.dateFrom || scope.dateTo) {
    return `doi-soat-pdv-${scope.dateFrom ?? ''}_${scope.dateTo ?? ''}.xlsx`;
  }
  return 'doi-soat-pdv.xlsx';
}
