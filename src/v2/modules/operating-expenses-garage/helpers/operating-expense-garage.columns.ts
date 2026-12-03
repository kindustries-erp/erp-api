import { NO_BRANCH_FILTER } from '@/common/utils/branch-ids-filter.util';
import {
  TableColumnMap,
  TableFilterPayload,
  TableSummaryColumn,
} from '@/common/utils/table-query';

/** Cột được phép lọc và sắp xếp (whitelist), nhận cả camelCase lẫn snake_case. */
export const OPEX_TABLE_COLUMNS: TableColumnMap = {
  createdAt: { sql: 'o.createdAt', type: 'date' },
  created_at: { sql: 'o.createdAt', type: 'date' },
  updatedAt: { sql: 'o.updatedAt', type: 'date' },
  periodStart: { sql: 'o.periodStart', type: 'date' },
  period_start: { sql: 'o.periodStart', type: 'date' },
  period: { sql: 'o.periodStart', type: 'date' },
  periodYear: { sql: 'o.periodYear', type: 'number' },
  period_year: { sql: 'o.periodYear', type: 'number' },
  periodMonth: { sql: 'o.periodMonth', type: 'number' },
  period_month: { sql: 'o.periodMonth', type: 'number' },
  categoryKey: { sql: 'o.categoryKey', type: 'status' },
  category_key: { sql: 'o.categoryKey', type: 'status' },
  categoryName: { sql: 'o.categoryName', type: 'text' },
  category_name: { sql: 'o.categoryName', type: 'text' },
  costGroup: { sql: 'o.costGroup', type: 'status' },
  cost_group: { sql: 'o.costGroup', type: 'status' },
  amount: { sql: 'o.amount', type: 'number' },
  ojAmount: { sql: 'o.ojAmount', type: 'number' },
  oj_amount: { sql: 'o.ojAmount', type: 'number' },
  note: { sql: 'o.note', type: 'text' },
  recurrenceType: { sql: 'o.recurrenceType', type: 'status' },
  recurrence_type: { sql: 'o.recurrenceType', type: 'status' },
  source: { sql: 'o.source', type: 'status' },
  sourceCashflowVoucherId: { sql: 'o.sourceCashflowVoucherId', type: 'status' },
  recurrenceAnchorId: { sql: 'o.recurrenceAnchorId', type: 'status' },
};

/** Cột tiền được phép tổng. */
export const OPEX_SUMMARY_COLUMNS: TableSummaryColumn[] = [
  { key: 'amount', sql: 'o.amount' },
  { key: 'ojAmount', sql: 'o.ojAmount' },
];

/** Ô tìm kiếm chung (ILIKE, nhiều từ khóa cách nhau bằng `;`). */
export const OPEX_SEARCH_COLUMNS = [
  'o.categoryName',
  'o.categoryKey',
  'o.note',
];

/**
 * Key lọc chi nhánh trên bảng (cột mảng nên không qua `OPEX_TABLE_COLUMNS`):
 * dòng áp dụng cho BẤT KỲ chi nhánh nào được chọn; `__BLANK__` = chưa gán.
 */
const BRANCH_FILTER_KEYS = ['branchIds', 'branch_ids', 'branchId', 'branch_id'];
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tách giá trị lọc chi nhánh khỏi payload; bỏ giá trị không phải UUID để không lỗi ép kiểu SQL. */
export function takeBranchFilter(payload: TableFilterPayload): {
  payload: TableFilterPayload;
  branchValues: string[];
} {
  const columnFilters = { ...(payload.columnFilters ?? {}) };
  const branchValues: string[] = [];
  for (const key of BRANCH_FILTER_KEYS) {
    const values = columnFilters[key];
    if (Array.isArray(values)) {
      branchValues.push(
        ...values.filter(
          (v) => v === NO_BRANCH_FILTER || UUID_PATTERN.test(String(v)),
        ),
      );
    }
    delete columnFilters[key];
  }
  return {
    payload: { ...payload, columnFilters },
    branchValues: [...new Set(branchValues)],
  };
}
