import { Injectable } from '@nestjs/common';
import type { ExportCasesDto } from '../dto/case-export.dto';
import {
  buildProfitReportModel,
  profitPeriodLabel,
  toProfitReportFilter,
} from '../export/profit-report/profit-report.model';
import { buildProfitReportWorkbook } from '../export/profit-report/profit-report-workbook.builder';
import type { CaseExportFile } from './case-export.service';
import { CaseListQueryService } from './case-list-query.service';

/** Xuất "Báo cáo lợi nhuận chi tiết" (mẫu 02-DTCP). Lãi gộp là số V2; doanh thu, chi phí gồm cả chiết khấu. */
@Injectable()
export class CaseProfitReportExportService {
  constructor(private readonly list: CaseListQueryService) {}

  async build(
    branchId: string | undefined,
    dto: Pick<ExportCasesDto, 'date_from' | 'date_to'>,
  ): Promise<CaseExportFile> {
    const { items } = await this.list.findAll(
      toProfitReportFilter(branchId, { from: dto.date_from, to: dto.date_to }),
    );
    const model = buildProfitReportModel(items);
    const buffer = await buildProfitReportWorkbook(
      model,
      profitPeriodLabel(dto.date_from, dto.date_to),
    );
    return { buffer, caseCount: model.caseCount };
  }
}
