import type {
  TableColumnMap,
  TableSummaryColumn,
} from '@/common/utils/table-query';

const branchName =
  '(SELECT b.name FROM branches_management b WHERE b.id = a.branchId)';
const categoryName =
  '(SELECT c.name FROM fixed_asset_categories_finance c WHERE c.id = a.categoryId)';
const orderNo =
  '(SELECT o.order_no FROM proc_orders_erp o WHERE o.id = a.orderId)';

/** Cột của sổ tài sản; khóa khớp `key` cột phía web, alias `a`. */
export const ASSET_COLUMNS: TableColumnMap = {
  assetCode: { sql: 'a.assetCode', type: 'text' },
  name: { sql: 'a.name', type: 'text' },
  assetClass: { sql: 'a.assetClass', type: 'status' },
  categoryName: { sql: categoryName, type: 'text' },
  branchName: { sql: branchName, type: 'text' },
  invoiceFlag: { sql: 'a.invoiceFlag', type: 'status' },
  status: { sql: 'a.status', type: 'status' },
  originalCost: { sql: 'a.originalCost', type: 'number' },
  accumulated: { sql: 'a.accumulated', type: 'number' },
  remaining: { sql: '(a.originalCost - a.accumulated)', type: 'number' },
  monthlyAmount: { sql: 'a.monthlyAmount', type: 'number' },
  months: { sql: 'a.months', type: 'number' },
  inUseDate: { sql: 'a.inUseDate', type: 'date' },
  holderName: { sql: 'a.holderName', type: 'text' },
  location: { sql: 'a.location', type: 'text' },
  serialNo: { sql: 'a.serialNo', type: 'text' },
  orderNo: { sql: orderNo, type: 'text' },
  createdAt: { sql: 'a.createdAt', type: 'date' },
};

export const ASSET_SUMMARIES: TableSummaryColumn[] = [
  { key: 'originalCost', sql: 'a.originalCost' },
  { key: 'accumulated', sql: 'a.accumulated' },
  { key: 'remaining', sql: '(a.originalCost - a.accumulated)' },
  { key: 'monthlyAmount', sql: 'a.monthlyAmount' },
];

export const ASSET_SEARCH = [
  'a.assetCode',
  'a.name',
  'a.serialNo',
  'a.holderName',
];
