import { Injectable } from '@nestjs/common';
import type { ExportCasesDto } from '../dto/case-export.dto';
import { buildCaseWorkbook } from '../export/case-workbook.builder';
import { toExportListFilter } from '../export/case-export.filter';
import type {
  CaseExportMeta,
  CaseExportRow,
} from '../export/case-export.types';
import {
  LegacyCaseExportReader,
  type LegacyCaseExportExtra,
} from '../legacy-source/legacy-case-export.reader';
import { splitCost, splitRevenue } from '../rules/case-export.rules';
import {
  commissionOutsidePayable,
  getCaseCommissions,
} from '../rules/case-commission.rules';
import { CaseListEnrichmentService } from './case-list-enrichment.service';
import { CaseListQueryService } from './case-list-query.service';

const NO_EXTRA: LegacyCaseExportExtra = {
  commissionSource: null,
  journalItems: null,
  sourceNote: null,
  dataAsOf: null,
  invoiceNos: null,
  expectedIn: 0,
  plannedOut: 0,
};

export interface CaseExportFile {
  buffer: Buffer;
  caseCount: number;
}

const dateBasisOf = (dto: ExportCasesDto): CaseExportMeta['dateBasis'] => {
  if (dto.mode === 'by-current-filter') return 'issued';
  return dto.date_type === 'case_date' ? 'received' : 'completion';
};

/** Xuất Excel vụ việc v2. Dòng và số tiền lấy từ truy vấn danh sách v2 nên khớp với bảng. */
@Injectable()
export class CaseExportService {
  constructor(
    private readonly list: CaseListQueryService,
    private readonly legacy: LegacyCaseExportReader,
    private readonly enrichment: CaseListEnrichmentService,
  ) {}

  async build(
    branchId: string | undefined,
    dto: ExportCasesDto,
  ): Promise<CaseExportFile> {
    const rows = await this.rows(branchId, dto);
    const branchLabel = branchId
      ? (await this.enrichment.branchNames([branchId])).get(branchId)
      : undefined;
    const buffer = await buildCaseWorkbook(
      rows,
      {
        dateFrom: dto.date_from,
        dateTo: dto.date_to,
        branchLabel,
        byCurrentFilter: dto.mode === 'by-current-filter',
        dateBasis: dateBasisOf(dto),
      },
      dto.selectedColumns,
    );
    return { buffer, caseCount: rows.length };
  }

  async rows(
    branchId: string | undefined,
    dto: ExportCasesDto,
  ): Promise<CaseExportRow[]> {
    // `findAll` đã áp chi nhánh, nên id đưa sang cổng đọc V1 đều trong quyền xem.
    const { items, lines } = await this.list.findAll(
      toExportListFilter(branchId, dto),
    );
    const extras = await this.legacy.read(items.map((i) => i.id));
    return items.map((item) => {
      const extra = extras.get(item.id) ?? NO_EXTRA;
      const own = lines.get(item.id) ?? [];
      return {
        item,
        lines: own,
        extra,
        costSplit: splitCost(
          item.cost,
          extra.journalItems,
          commissionOutsidePayable(item),
          getCaseCommissions(item.status, extra.commissionSource),
        ),
        revenueSplit: splitRevenue(item.revenue, own, extra.journalItems),
      };
    });
  }
}
