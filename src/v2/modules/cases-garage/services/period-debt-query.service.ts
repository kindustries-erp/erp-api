import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { applyBranchScope } from '@/v2/core/branches-core';
import { toMoney } from '@/v2/core/debts-core';
import { toVnWall } from '@/v2/core/base-core/helpers/vn-time.util';
import { GARAGE_DEBT_BASELINE_DATE } from '../../cashflow-garage/helpers/garage-debt-sql.helper';
import {
  buildCustomerLedgerQuery,
  buildSupplierLedgerQuery,
} from '../../cashflow-garage/helpers/ledger-read.helper';
import { toCustomerDebtRow } from '../../cashflow-garage/helpers/customer-debt-row.mapper';
import { toSupplierDebtRow } from '../../cashflow-garage/helpers/supplier-debt-row.mapper';
import type {
  PeriodDebtData,
  PeriodDebtGroupSection,
  PeriodDebtPlateRow,
  PeriodDebtScope,
} from '../dto/period-report.types';
import {
  buildPeriodDebtGroups,
  type PeriodReceivableLedgerRow,
} from '../helpers/period-debt-groups.helper';
import { loadLegacyCaseInvoiceInfo } from '../legacy-source/legacy-case-invoice-info.reader';

type Raw = Record<string, unknown>;

/** Ngày theo giờ VN (YYYY-MM-DD). */
export const vnToday = (now = new Date()): string =>
  toVnWall(now).toISOString().slice(0, 10);

/** Kẹp ngày đầu kỳ theo mốc theo dõi công nợ, như danh sách công nợ V2. */
const clampFrom = (from?: string) =>
  from && from > GARAGE_DEBT_BASELINE_DATE ? from : GARAGE_DEBT_BASELINE_DATE;

const pad = (n: number) => String(n).padStart(2, '0');

/** Cột `date` của Postgres: driver trả Date lúc 0 giờ theo giờ máy chủ, nên đọc theo giờ máy chủ. */
const dateText = (v: unknown): string | null => {
  if (v instanceof Date) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  return typeof v === 'string' && v ? v.slice(0, 10) : null;
};

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Điều kiện chung của khoản nợ còn hiệu lực trong sổ nợ (bí danh `d`). */
function activeLedger(
  qb: SelectQueryBuilder<ObjectLiteral>,
  direction: 'RECEIVABLE' | 'PAYABLE',
): SelectQueryBuilder<ObjectLiteral> {
  return qb
    .where('d.is_deleted = false')
    .andWhere("d.status <> 'VOID'")
    .andWhere('d.excluded = false')
    .andWhere('d.direction = :dir', { dir: direction });
}

/**
 * Công nợ cho báo cáo kỳ V2, đọc từ sổ nợ `debts_garage` (cùng nguồn danh sách công nợ V2).
 * Nhóm Doanh nghiệp, Cá nhân, Bảo hiểm theo luật V1; hóa đơn và VAT tách lấy qua cổng V1.
 */
@Injectable()
export class PeriodDebtQueryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Phải thu, phải trả theo biển số và phải thu theo nhóm, trong kỳ. */
  async loadPeriod(
    scope: PeriodDebtScope,
    asOfDate = vnToday(),
  ): Promise<PeriodDebtData> {
    const [customerRows, supplierRows, customerSections] = await Promise.all([
      this.customerRows(scope),
      this.supplierRows(scope),
      this.customerGroups(scope, asOfDate),
    ]);
    return { customerRows, supplierRows, customerSections };
  }

  /** Nợ còn mở từ mốc theo dõi tới nay (sheet Nợ quá hạn), không giới hạn theo kỳ. */
  async loadOpen(
    branchId?: string,
  ): Promise<Pick<PeriodDebtData, 'customerRows' | 'supplierRows'>> {
    const scope = { branchId, from: GARAGE_DEBT_BASELINE_DATE };
    const [customerRows, supplierRows] = await Promise.all([
      this.customerRows(scope, true),
      this.supplierRows(scope, true),
    ]);
    return { customerRows, supplierRows };
  }

  async customerRows(
    scope: PeriodDebtScope,
    outstandingOnly = false,
  ): Promise<PeriodDebtPlateRow[]> {
    const qb = buildCustomerLedgerQuery(this.dataSource, {
      ...scope,
      from: clampFrom(scope.from),
    });
    if (outstandingOnly) qb.where('g.con_phai_thu > 0');
    const raw = await qb
      .select('g.*')
      .orderBy('g.con_phai_thu', 'DESC')
      .addOrderBy('g.bien_so_xe', 'ASC')
      .getRawMany<Raw>();
    return raw.map((r) => {
      const row = toCustomerDebtRow(r);
      return {
        licensePlate: row.licensePlate,
        partnerCode: row.customerCode,
        partnerName: row.customerName,
        caseCount: row.caseCount,
        totalAmount: row.totalAmount,
        paidAmount: row.paidAmount,
        balanceAmount: row.balanceAmount,
        aging0_30: row.aging0_30,
        aging31_60: row.aging31_60,
        aging61_90: row.aging61_90,
        agingOver90: row.agingOver90,
        maxAgingDays: row.maxAgingDays,
        latestDate: dateText(row.latestDate),
        oldestDate: dateText(row.oldestDate),
      };
    });
  }

  async supplierRows(
    scope: PeriodDebtScope,
    outstandingOnly = false,
  ): Promise<PeriodDebtPlateRow[]> {
    const qb = buildSupplierLedgerQuery(this.dataSource, {
      ...scope,
      from: clampFrom(scope.from),
    });
    if (outstandingOnly) qb.where('g.balance_amount > 0');
    const raw = await qb
      .select('g.*')
      .orderBy('g.balance_amount', 'DESC')
      .addOrderBy('g.license_plate', 'ASC')
      .getRawMany<Raw>();
    return raw.map((r) => {
      const row = toSupplierDebtRow(r);
      return {
        licensePlate: row.licensePlate,
        partnerCode: row.customerCode,
        partnerName: row.customerName,
        caseCount: row.caseCount,
        totalAmount: row.costAmount,
        paidAmount: row.paidAmount,
        balanceAmount: row.balanceAmount,
        aging0_30: row.aging0_30,
        aging31_60: row.aging31_60,
        aging61_90: row.aging61_90,
        agingOver90: row.agingOver90,
        maxAgingDays: row.maxAgingDays,
        latestDate: dateText(row.latestDate),
        oldestDate: dateText(row.oldestDate),
      };
    });
  }

  /** Phải thu trong kỳ theo nhóm đối tượng (luật V1), kèm chi phí phải trả của phiếu. */
  async customerGroups(
    scope: PeriodDebtScope,
    asOfDate = vnToday(),
  ): Promise<PeriodDebtGroupSection[]> {
    const rows = await this.receivableRows(scope);
    const caseIds = [...new Set(rows.map((r) => r.caseId))];
    const [invoiceInfo, payableCost] = await Promise.all([
      loadLegacyCaseInvoiceInfo(this.dataSource.manager, caseIds),
      this.payableCost(caseIds),
    ]);
    return buildPeriodDebtGroups({ rows, invoiceInfo, payableCost, asOfDate });
  }

  /** Dòng phải thu của khách và bảo hiểm, từng phiếu, `due_base_date` trong kỳ. */
  private async receivableRows(
    scope: PeriodDebtScope,
  ): Promise<PeriodReceivableLedgerRow[]> {
    const qb = activeLedger(
      this.dataSource.createQueryBuilder().from('debts_garage', 'd'),
      'RECEIVABLE',
    )
      .andWhere("d.party_type IN ('CUSTOMER', 'INSURER')")
      .andWhere('d.case_id IS NOT NULL')
      .andWhere('d.due_base_date >= :from', { from: clampFrom(scope.from) })
      .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id');
    if (scope.to) {
      qb.andWhere('d.due_base_date <= :to', { to: scope.to.slice(0, 10) });
    }
    applyBranchScope(qb, 'd', scope.branchId, 'periodBranch');
    const raw = await qb
      .select('d.case_id::text', 'case_id')
      .addSelect('d.party_type', 'party_type')
      .addSelect(`COALESCE(TRIM(d.license_plate), '')`, 'license_plate')
      .addSelect(`COALESCE(cg.case_code, '')`, 'case_code')
      .addSelect(`COALESCE(cg.customer_code, '')`, 'customer_code')
      .addSelect(
        `COALESCE(cg.customer_name, d.party_name, '')`,
        'customer_name',
      )
      .addSelect('d.original_amount', 'original_amount')
      .addSelect('d.settled_amount', 'settled_amount')
      .addSelect('d.balance_amount', 'balance_amount')
      .addSelect(`to_char(d.due_base_date, 'YYYY-MM-DD')`, 'due_date')
      .orderBy('d.due_base_date', 'ASC')
      .addOrderBy('cg.case_code', 'ASC')
      .addOrderBy('d.party_type', 'ASC')
      .getRawMany<Raw>();
    return raw.map((r) => ({
      caseId: String(r.case_id),
      partyType: r.party_type === 'INSURER' ? 'INSURER' : 'CUSTOMER',
      licensePlate: text(r.license_plate),
      caseCode: text(r.case_code),
      customerCode: text(r.customer_code),
      customerName: text(r.customer_name),
      originalAmount: toMoney(r.original_amount as string | null),
      settledAmount: toMoney(r.settled_amount as string | null),
      balanceAmount: toMoney(r.balance_amount as string | null),
      dueDate: dateText(r.due_date),
    }));
  }

  /** Chi phí phải trả của mỗi phiếu: tổng dòng PAYABLE còn hiệu lực của sổ nợ. */
  private async payableCost(caseIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (caseIds.length === 0) return out;
    const raw = await activeLedger(
      this.dataSource.createQueryBuilder().from('debts_garage', 'd'),
      'PAYABLE',
    )
      .andWhere('d.case_id IN (:...caseIds)', { caseIds })
      .select('d.case_id::text', 'case_id')
      .addSelect('COALESCE(SUM(d.original_amount), 0)', 'cost')
      .groupBy('d.case_id')
      .getRawMany<Raw>();
    for (const r of raw) {
      out.set(String(r.case_id), toMoney(r.cost as string | null));
    }
    return out;
  }
}
