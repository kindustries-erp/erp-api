import type { CaseListItem } from '../dto/case-list.types';
import type { CaseServiceResponse } from '../dto/case-response.types';
import type { LegacyCaseExportExtra } from '../legacy-source/legacy-case-export.reader';
import type {
  ExportCostSplit,
  ExportRevenueSplit,
} from '../rules/case-export.rules';

/** Một vụ việc trong file xuất: dòng danh sách v2 cộng phần chỉ file xuất cần. */
export interface CaseExportRow {
  item: CaseListItem;
  lines: CaseServiceResponse[];
  extra: LegacyCaseExportExtra;
  costSplit: ExportCostSplit;
  revenueSplit: ExportRevenueSplit;
}

export interface CaseExportMeta {
  /** `YYYY-MM-DD`. */
  dateFrom?: string;
  dateTo?: string;
  branchLabel?: string;
  byCurrentFilter: boolean;
  /** Ngày xếp phiếu vào kỳ trên biểu đồ. */
  dateBasis: 'completion' | 'received' | 'issued';
}
