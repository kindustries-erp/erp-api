import type { CaseListItem } from '../dto/case-list.types';
import { CaseStatus } from '../entities/case-garage.enums';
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

/** Phiếu hủy: xuất theo bộ lọc thì vẫn ghi ra file nhưng không cộng tổng, như dòng tổng của bảng. */
export const isCancelledRow = (r: CaseExportRow): boolean =>
  r.item.status === CaseStatus.CANCELLED;

export const UNCOUNTED_LABEL = 'Phiếu hủy (không tính vào tổng)';
