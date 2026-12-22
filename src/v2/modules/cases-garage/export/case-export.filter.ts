import type { ExportCasesDto } from '../dto/case-export.dto';
import { CaseStatus } from '../entities/case-garage.enums';
import type { CaseListFilter } from '../services/case-list-query.service';

const PERIOD_SORT = '-completedAt,-issuedAt,-caseCode';
/** Xe ngoài có hai mã phân loại: mã cũ `OJ` và mã danh mục `OJ_NGOAI`. */
const OJ_CODES = ['OJ', 'OJ_NGOAI'];

const isAll = (v: string | undefined) => !v || v === 'ALL';

/** Điều kiện xuất → bộ lọc của danh sách v2, để file và bảng dùng cùng một truy vấn. */
export function toExportListFilter(
  branchId: string | undefined,
  dto: ExportCasesDto,
): CaseListFilter {
  if (dto.mode === 'by-current-filter') {
    return {
      branchId,
      caseSource: dto.caseSource,
      from: dto.date_from,
      to: dto.date_to,
      origin: dto.origin,
      search: dto.search,
      sort: dto.sort,
      column_filters: dto.column_filters,
      column_search: dto.column_search,
      column_operators: dto.column_operators,
      date_ranges: dto.date_ranges,
    };
  }
  const columns: Record<string, string[]> = {};
  if (dto.status !== 'all') columns.status = [CaseStatus.COMPLETED];
  const classification = dto.classification;
  if (!isAll(classification)) {
    columns.classification = OJ_CODES.includes(classification as string)
      ? OJ_CODES
      : [classification as string];
  }
  const dateKey = dto.date_type === 'case_date' ? 'caseDate' : 'completedAt';
  const range = { from: dto.date_from, to: dto.date_to };
  return {
    branchId,
    caseSource: dto.caseSource,
    sort: PERIOD_SORT,
    column_filters: JSON.stringify(columns),
    date_ranges:
      range.from || range.to ? JSON.stringify({ [dateKey]: range }) : undefined,
  };
}
