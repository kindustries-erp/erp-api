import { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type {
  TableColumnMap,
  TableSortDefault,
} from '@/common/utils/table-query';
import {
  AbstractDebtQueryService,
  type DebtListQuery,
} from '@/v2/core/flows/debts';
import type { DebtGroupRow } from '../dto/debt-group-row.dto';
import { buildDebtGroupQuery } from '../helpers/debt-group-ledger.helper';
import { toDebtGroupRow } from '../helpers/debt-group-row.mapper';
import type { DebtDirection, DebtGroupBy } from '../helpers/debt-group.sql';
import { GARAGE_DEBT_BASELINE_DATE } from '../helpers/garage-debt-sql.helper';
import type { LedgerReadScope } from '../helpers/ledger-read.helper';

export interface DebtGroupListQuery extends DebtListQuery {
  /** Chi nhánh ERP (không bắt buộc); không có thì mọi chi nhánh. */
  branchId?: string;
  /** Ngày từ (YYYY-MM-DD); không sớm hơn mốc theo dõi. */
  from?: string;
  to?: string;
  scope?: 'outstanding' | 'all';
  /** Cách gộp; mặc định theo xe. */
  groupBy?: DebtGroupBy;
  /** Controller đặt theo quyền `INVOICES:READ`, không lấy từ query. */
  withInvoices?: boolean;
}

const col = (sql: string, type: 'text' | 'number' | 'date') => ({ sql, type });

/** Cột chung của dòng đã gộp (bí danh `g`). */
const COLUMNS: TableColumnMap = {
  groupLabel: col('g.group_label', 'text'),
  licensePlates: col('g.vehicle_filter', 'text'),
  chassisNumbers: col('g.chassis_numbers', 'text'),
  vehicleBrandNames: col('g.vehicle_brand_names', 'text'),
  vehicleInfo: col('g.vehicle_info_filter', 'text'),
  customerNames: col('g.customer_filter', 'text'),
  customerCodes: col('g.customer_codes', 'text'),
  partyNames: col('g.party_names', 'text'),
  accountKey: col('g.account_key', 'text'),
  branchExternalId: col('g.branch_external_id', 'text'),
  caseCount: col('g.case_count', 'number'),
  totalAmount: col('g.total_amount', 'number'),
  paidAmount: col('g.paid_amount', 'number'),
  balanceAmount: col('g.balance_amount', 'number'),
  customerTotal: col('g.customer_total', 'number'),
  customerPaid: col('g.customer_paid', 'number'),
  customerBalance: col('g.customer_balance', 'number'),
  insurerTotal: col('g.insurer_total', 'number'),
  insurerPaid: col('g.insurer_paid', 'number'),
  insurerBalance: col('g.insurer_balance', 'number'),
  supplierTotal: col('g.supplier_total', 'number'),
  supplierPaid: col('g.supplier_paid', 'number'),
  supplierBalance: col('g.supplier_balance', 'number'),
  commissionTotal: col('g.commission_total', 'number'),
  commissionPaid: col('g.commission_paid', 'number'),
  commissionBalance: col('g.commission_balance', 'number'),
  latestDate: col('g.latest_date', 'date'),
  oldestDate: col('g.oldest_date', 'date'),
  maxAgingDays: col('g.max_aging_days', 'number'),
  aging0_30: col('g.aging_0_30', 'number'),
  aging31_60: col('g.aging_31_60', 'number'),
  aging61_90: col('g.aging_61_90', 'number'),
  agingOver90: col('g.aging_over_90', 'number'),
  invoiceRequired: col('g.invoice_required', 'number'),
  invoicedAmount: col('g.invoiced_amount', 'number'),
  invoiceMissing: col('g.invoice_missing', 'number'),
  invoiceStatus: col('g.invoice_status', 'text'),
};

const SUMMARY_KEYS = [
  'totalAmount',
  'paidAmount',
  'balanceAmount',
  'customerTotal',
  'customerPaid',
  'customerBalance',
  'insurerTotal',
  'insurerPaid',
  'insurerBalance',
  'supplierTotal',
  'supplierPaid',
  'supplierBalance',
  'commissionTotal',
  'commissionPaid',
  'commissionBalance',
  'aging0_30',
  'aging31_60',
  'aging61_90',
  'agingOver90',
  'invoiceRequired',
  'invoicedAmount',
  'invoiceMissing',
] as const;

/** Kẹp ngày từ về mốc theo dõi. */
export function debtLedgerScope(q: {
  branchId?: string;
  from?: string;
  to?: string;
}): LedgerReadScope {
  const from =
    q.from && q.from > GARAGE_DEBT_BASELINE_DATE
      ? q.from
      : GARAGE_DEBT_BASELINE_DATE;
  return { branchId: q.branchId, from, to: q.to };
}

/**
 * Danh sách công nợ garage V2 đọc sổ nợ `debts_garage`, gộp theo `groupBy` (mặc định theo xe).
 * Lớp con chỉ chọn chiều (phải thu / phải trả). Tổng tiền không phụ thuộc cách gộp.
 */
export abstract class DebtGroupQueryService extends AbstractDebtQueryService<
  DebtGroupRow,
  ObjectLiteral
> {
  protected abstract readonly direction: DebtDirection;
  protected readonly columns = COLUMNS;
  protected readonly summaryColumns = SUMMARY_KEYS.map((key) => ({
    key,
    sql: COLUMNS[key].sql,
  }));
  protected readonly searchColumns = [
    'g.group_label',
    'g.license_plates_text',
    'g.chassis_numbers',
    'g.vehicle_brand_names',
    'g.vehicle_model_names',
    'g.customer_names',
    'g.customer_codes',
    'g.party_names',
  ];
  protected readonly defaultSort = {
    sql: 'g.balance_amount',
    direction: 'DESC' as const,
  };
  protected readonly tieBreaker = 'g.group_key';

  constructor(protected readonly dataSource: DataSource) {
    super();
  }

  protected override resolveColumns(query: DebtListQuery): TableColumnMap {
    const groupBy = (query as DebtGroupListQuery).groupBy ?? 'vehicle';
    if (groupBy === 'vehicle') {
      return { ...this.columns, groupLabel: col('g.vehicle_filter', 'text') };
    }
    if (groupBy === 'customer') {
      return { ...this.columns, groupLabel: col('g.customer_filter', 'text') };
    }
    return this.columns;
  }

  /** Gộp theo tháng thì xếp theo thời gian, tháng cũ trước. */
  protected override resolveDefaultSort(
    query: DebtListQuery,
  ): TableSortDefault {
    return (query as DebtGroupListQuery).groupBy === 'month'
      ? { sql: 'g.group_key', direction: 'ASC' }
      : this.defaultSort;
  }

  protected createBaseQuery(
    query: DebtListQuery,
  ): SelectQueryBuilder<ObjectLiteral> {
    const q = query as DebtGroupListQuery;
    const qb = buildDebtGroupQuery(this.dataSource, debtLedgerScope(q), {
      direction: this.direction,
      groupBy: q.groupBy ?? 'vehicle',
      withInvoices: q.withInvoices,
    });
    if (q.scope === 'outstanding') qb.where('g.balance_amount > 0');
    return qb;
  }

  protected fetchPage(
    qb: SelectQueryBuilder<ObjectLiteral>,
    offset: number,
    limit: number,
  ): Promise<{ rows: DebtGroupRow[]; total: number }> {
    return this.fetchRawPage(qb, offset, limit, toDebtGroupRow);
  }
}
