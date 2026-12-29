import { toMoney } from '@/v2/core/flows/debts';
import type {
  DebtAmounts,
  DebtGroupBreakdownRow,
  DebtGroupCaseRow,
  DebtGroupRow,
} from '../dto/debt-group-row.dto';
import type { DebtGroupBy } from './debt-group.sql';
import type { DebtInvoiceCoverageStatus } from './debt-invoice-coverage.sql';

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => toMoney(v as string | number | null);
/** Số hóa đơn: null khi người gọi không được xem hóa đơn. */
const numOrNull = (v: unknown) => (v == null ? null : num(v));
const date = (v: unknown) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : ((v as string) ?? null);

/** `ARRAY_AGG` có thể về mảng (pg) hoặc chuỗi `{a,b}` tùy driver. */
export function toTextArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => !!x);
  const s = text(v).replace(/^\{|\}$/g, '');
  return s ? s.split(',').map((x) => x.replace(/^"|"$/g, '')) : [];
}

function toAmounts(r: Raw): DebtAmounts {
  return {
    caseCount: Number(r.case_count) || 0,
    totalAmount: num(r.total_amount),
    paidAmount: num(r.paid_amount),
    balanceAmount: num(r.balance_amount),
    customerTotal: num(r.customer_total),
    customerPaid: num(r.customer_paid),
    customerBalance: num(r.customer_balance),
    insurerTotal: num(r.insurer_total),
    insurerPaid: num(r.insurer_paid),
    insurerBalance: num(r.insurer_balance),
    supplierTotal: num(r.supplier_total),
    supplierPaid: num(r.supplier_paid),
    supplierBalance: num(r.supplier_balance),
    commissionTotal: num(r.commission_total),
    commissionPaid: num(r.commission_paid),
    commissionBalance: num(r.commission_balance),
    latestDate: date(r.latest_date),
    oldestDate: date(r.oldest_date),
    maxAgingDays: Number(r.max_aging_days) || 0,
    aging0_30: num(r.aging_0_30),
    aging31_60: num(r.aging_31_60),
    aging61_90: num(r.aging_61_90),
    agingOver90: num(r.aging_over_90),
    invoiceRequired: numOrNull(r.invoice_required),
    invoicedAmount: numOrNull(r.invoiced_amount),
    invoiceMissing: numOrNull(r.invoice_missing),
    invoiceStatus: (r.invoice_status as DebtInvoiceCoverageStatus) ?? null,
  };
}

export const toDebtGroupRow = (r: Raw): DebtGroupRow => ({
  groupBy: text(r.group_by) as DebtGroupBy,
  groupKey: text(r.group_key),
  groupLabel: text(r.group_label),
  licensePlates: toTextArray(r.license_plates),
  chassisNumbers: text(r.chassis_numbers),
  vehicleBrandNames: text(r.vehicle_brand_names),
  vehicleModelNames: text(r.vehicle_model_names),
  customerNames: text(r.customer_names),
  customerCodes: text(r.customer_codes),
  partyNames: text(r.party_names),
  accountKey: text(r.account_key),
  branchExternalId: (r.branch_external_id as string | null) ?? null,
  ...toAmounts(r),
});

export function toDebtGroupCaseRow(r: Raw): DebtGroupCaseRow {
  return {
    caseId: (r.case_id as string | null) ?? null,
    caseCode: text(r.case_code),
    statusName: text(r.status_name),
    licensePlate: text(r.license_plate),
    customerName: text(r.customer_name),
    partyNames: text(r.party_names),
    ...toAmounts(r),
  };
}

export const toDebtGroupBreakdownRow = (r: Raw): DebtGroupBreakdownRow => ({
  groupBy: text(r.group_by) as DebtGroupBy,
  groupKey: text(r.group_key),
  groupLabel: text(r.group_label),
  partyType: text(r.party_type),
  ...toAmounts(r),
});
