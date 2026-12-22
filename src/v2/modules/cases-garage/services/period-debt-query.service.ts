import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { applyBranchScope } from '@/v2/core/platform/branches';
import { toMoney } from '@/v2/core/flows/debts';
import { GARAGE_DEBT_BASELINE_DATE } from '../../cashflow-garage/helpers/garage-debt-sql.helper';
import {
  buildCustomerLedgerQuery,
  buildSupplierLedgerQuery,
} from '../../cashflow-garage/helpers/ledger-read.helper';
import { toCustomerDebtRow } from '../../cashflow-garage/helpers/customer-debt-row.mapper';
import { toSupplierDebtRow } from '../../cashflow-garage/helpers/supplier-debt-row.mapper';
import {
  type PeriodDebtData,
  type PeriodDebtGroupSection,
  type PeriodDebtPlateRow,
  type PeriodDebtScope,
  type PeriodPayableCaseRow,
  type PeriodUnifiedDebtCaseRow,
} from '../dto/period-report.types';
import {
  buildPeriodDebtGroups,
  type PeriodReceivableLedgerRow,
} from '../helpers/period-debt-groups.helper';
import { loadLegacyCaseInvoiceInfo } from '../legacy-source/legacy-case-invoice-info.reader';
import {
  activeLedger,
  clampFrom,
  dateText,
  mergeUnifiedDebtCaseRows,
  text,
  vnToday,
} from './period-debt-query.helper';

export { mergeUnifiedDebtCaseRows, vnToday };

type Raw = Record<string, unknown>;

/**
 * Công nợ cho báo cáo kỳ V2, đọc từ sổ nợ `debts_garage` (cùng nguồn danh sách công nợ V2).
 * Nhóm Doanh nghiệp, Cá nhân, Bảo hiểm theo luật V1; hóa đơn và VAT tách lấy qua cổng V1.
 */
@Injectable()
export class PeriodDebtQueryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Phải thu, phải trả theo biển số, phải thu theo nhóm và phải trả theo phiếu trong kỳ (kèm nợ quá hạn >30 ngày còn mở). */
  async loadPeriod(
    scope: PeriodDebtScope,
    asOfDate = vnToday(),
  ): Promise<PeriodDebtData> {
    const [customerRows, supplierRows, customerSections, payableCaseRows] =
      await Promise.all([
        this.customerRows(scope),
        this.supplierRows(scope),
        this.customerGroups(scope, asOfDate),
        this.payableCaseRows(scope, asOfDate),
      ]);
    return {
      customerRows,
      supplierRows,
      customerSections,
      payableCaseRows,
      unifiedDebtRows: mergeUnifiedDebtCaseRows(
        customerSections,
        payableCaseRows,
      ),
    };
  }

  /** Công nợ lũy kế từ mốc theo dõi tới `asOfDate` cho sheet Công nợ lũy kế. */
  async loadCumulativeDebts(
    branchId: string | undefined,
    asOfDate = vnToday(),
  ): Promise<PeriodUnifiedDebtCaseRow[]> {
    const scope: PeriodDebtScope = {
      branchId,
      from: GARAGE_DEBT_BASELINE_DATE,
      to: asOfDate,
    };
    const [customerSections, payableCaseRows] = await Promise.all([
      this.customerGroups(scope, asOfDate),
      this.payableCaseRows(scope, asOfDate),
    ]);
    const merged = mergeUnifiedDebtCaseRows(customerSections, payableCaseRows);
    const caseIds = [
      ...new Set(
        merged.map((r) => r.caseId).filter((id): id is string => Boolean(id)),
      ),
    ];
    if (caseIds.length === 0) return merged;

    const vehicles = await this.dataSource
      .createQueryBuilder()
      .from('cases_garage', 'cg')
      .where('cg.id IN (:...caseIds)', { caseIds })
      .select('cg.id::text', 'id')
      .addSelect(`COALESCE(TRIM(cg.chassis_number), '')`, 'chassis_number')
      .addSelect(
        `COALESCE(TRIM(cg.vehicle_brand_name), '')`,
        'vehicle_brand_name',
      )
      .addSelect(
        `COALESCE(TRIM(cg.vehicle_model_name), '')`,
        'vehicle_model_name',
      )
      .getRawMany<Raw>();
    const vehicleByCaseId = new Map(
      vehicles.map((v) => [
        String(v.id),
        {
          chassisNumber: text(v.chassis_number),
          vehicleBrandName: text(v.vehicle_brand_name),
          vehicleModelName: text(v.vehicle_model_name),
        },
      ]),
    );
    return merged.map((row) => {
      const info = row.caseId ? vehicleByCaseId.get(row.caseId) : undefined;
      return info ? { ...row, ...info } : row;
    });
  }

  /** Công nợ & tuổi nợ theo danh sách `caseIds` (dùng để gắn vào sheet Chi tiết trong kỳ). */
  async loadCaseDebtsByCaseIds(
    caseIds: string[],
    asOfDate = vnToday(),
  ): Promise<Map<string, PeriodUnifiedDebtCaseRow>> {
    const out = new Map<string, PeriodUnifiedDebtCaseRow>();
    if (caseIds.length === 0) return out;

    const recRaw = await activeLedger(
      this.dataSource.createQueryBuilder().from('debts_garage', 'd'),
      'RECEIVABLE',
    )
      .andWhere("d.party_type IN ('CUSTOMER', 'INSURER')")
      .andWhere('d.case_id IN (:...caseIds)', { caseIds })
      .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id')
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
      .getRawMany<Raw>();

    const recRows: PeriodReceivableLedgerRow[] = recRaw.map((r) => ({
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

    const payRaw = await activeLedger(
      this.dataSource.createQueryBuilder().from('debts_garage', 'd'),
      'PAYABLE',
    )
      .andWhere("d.party_type = 'SUPPLIER'")
      .andWhere('d.case_id IN (:...caseIds)', { caseIds })
      .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id')
      .select('d.case_id::text', 'case_id')
      .addSelect(`COALESCE(TRIM(d.license_plate), '')`, 'license_plate')
      .addSelect(`COALESCE(cg.case_code, '')`, 'case_code')
      .addSelect(`COALESCE(d.party_name, '')`, 'supplier_name')
      .addSelect('SUM(d.original_amount)', 'total_amount')
      .addSelect('SUM(d.settled_amount)', 'paid_amount')
      .addSelect('SUM(d.balance_amount)', 'balance_amount')
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) <= 30 THEN d.balance_amount ELSE 0 END)`,
        'aging_0_30',
      )
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) BETWEEN 31 AND 60 THEN d.balance_amount ELSE 0 END)`,
        'aging_31_60',
      )
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) BETWEEN 61 AND 90 THEN d.balance_amount ELSE 0 END)`,
        'aging_61_90',
      )
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) > 90 THEN d.balance_amount ELSE 0 END)`,
        'aging_over_90',
      )
      .addSelect(
        `COALESCE(MAX(CASE WHEN d.balance_amount > 0 THEN GREATEST(0, (:asOf::date - d.due_base_date)) ELSE 0 END), 0)`,
        'max_aging_days',
      )
      .addSelect(`to_char(MIN(d.due_base_date), 'YYYY-MM-DD')`, 'due_date')
      .setParameter('asOf', asOfDate)
      .groupBy('d.case_id')
      .addGroupBy('cg.case_code')
      .addGroupBy('d.license_plate')
      .addGroupBy('d.party_name')
      .getRawMany<Raw>();

    const payRows: PeriodPayableCaseRow[] = payRaw.map((r) => ({
      caseId: text(r.case_id) || null,
      licensePlate: text(r.license_plate),
      caseCode: text(r.case_code),
      supplierCode: '',
      supplierName: text(r.supplier_name),
      totalAmount: toMoney(r.total_amount as string | null),
      paidAmount: toMoney(r.paid_amount as string | null),
      balanceAmount: toMoney(r.balance_amount as string | null),
      aging0_30: toMoney(r.aging_0_30 as string | null),
      aging31_60: toMoney(r.aging_31_60 as string | null),
      aging61_90: toMoney(r.aging_61_90 as string | null),
      agingOver90: toMoney(r.aging_over_90 as string | null),
      maxAgingDays: Number(r.max_aging_days) || 0,
      dueDate: dateText(r.due_date),
    }));

    const [invoiceInfo, payableCost] = await Promise.all([
      loadLegacyCaseInvoiceInfo(this.dataSource.manager, caseIds),
      this.payableCost(caseIds),
    ]);
    const customerSections = buildPeriodDebtGroups({
      rows: recRows,
      invoiceInfo,
      payableCost,
      asOfDate,
    });
    for (const row of mergeUnifiedDebtCaseRows(customerSections, payRows)) {
      if (row.caseId) out.set(row.caseId, row);
    }
    return out;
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

  /** Phải thu trong kỳ theo nhóm đối tượng (luật V1), kèm chi phí phải trả và nợ quá hạn >30 ngày còn mở. */
  async customerGroups(
    scope: PeriodDebtScope,
    asOfDate = vnToday(),
  ): Promise<PeriodDebtGroupSection[]> {
    const rows = await this.receivableRows(scope, asOfDate);
    const caseIds = [...new Set(rows.map((r) => r.caseId))];
    const [invoiceInfo, payableCost] = await Promise.all([
      loadLegacyCaseInvoiceInfo(this.dataSource.manager, caseIds),
      this.payableCost(caseIds),
    ]);
    return buildPeriodDebtGroups({ rows, invoiceInfo, payableCost, asOfDate });
  }

  /** Chi tiết phải trả theo từng xe & phiếu dịch vụ (trong kỳ hoặc nợ quá hạn >30 ngày còn mở). */
  async payableCaseRows(
    scope: PeriodDebtScope,
    asOfDate = vnToday(),
  ): Promise<PeriodPayableCaseRow[]> {
    const qb = activeLedger(
      this.dataSource.createQueryBuilder().from('debts_garage', 'd'),
      'PAYABLE',
    )
      .andWhere("d.party_type = 'SUPPLIER'")
      .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id');

    const periodCond = scope.to
      ? '(d.due_base_date >= :from AND d.due_base_date <= :to)'
      : 'd.due_base_date >= :from';
    qb.andWhere(
      `(${periodCond} OR (d.balance_amount > 0 AND d.due_base_date >= :baseline AND (:asOf::date - d.due_base_date) > 30))`,
      {
        from: clampFrom(scope.from),
        ...(scope.to ? { to: scope.to.slice(0, 10) } : {}),
        baseline: GARAGE_DEBT_BASELINE_DATE,
        asOf: asOfDate,
      },
    );
    applyBranchScope(qb, 'd', scope.branchId, 'payableBranch');

    const raw = await qb
      .select('d.case_id::text', 'case_id')
      .addSelect(`COALESCE(TRIM(d.license_plate), '')`, 'license_plate')
      .addSelect(`COALESCE(cg.case_code, '')`, 'case_code')
      .addSelect(`COALESCE(d.party_name, '')`, 'supplier_name')
      .addSelect('SUM(d.original_amount)', 'total_amount')
      .addSelect('SUM(d.settled_amount)', 'paid_amount')
      .addSelect('SUM(d.balance_amount)', 'balance_amount')
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) <= 30 THEN d.balance_amount ELSE 0 END)`,
        'aging_0_30',
      )
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) BETWEEN 31 AND 60 THEN d.balance_amount ELSE 0 END)`,
        'aging_31_60',
      )
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) BETWEEN 61 AND 90 THEN d.balance_amount ELSE 0 END)`,
        'aging_61_90',
      )
      .addSelect(
        `SUM(CASE WHEN d.balance_amount > 0 AND (:asOf::date - d.due_base_date) > 90 THEN d.balance_amount ELSE 0 END)`,
        'aging_over_90',
      )
      .addSelect(
        `COALESCE(MAX(CASE WHEN d.balance_amount > 0 THEN GREATEST(0, (:asOf::date - d.due_base_date)) ELSE 0 END), 0)`,
        'max_aging_days',
      )
      .addSelect(`to_char(MIN(d.due_base_date), 'YYYY-MM-DD')`, 'due_date')
      .groupBy('d.case_id')
      .addGroupBy('cg.case_code')
      .addGroupBy('d.license_plate')
      .addGroupBy('d.party_name')
      .orderBy('aging_over_90', 'DESC')
      .addOrderBy('aging_61_90', 'DESC')
      .addOrderBy('aging_31_60', 'DESC')
      .addOrderBy('balance_amount', 'DESC')
      .addOrderBy('license_plate', 'ASC')
      .getRawMany<Raw>();

    return raw.map((r) => ({
      caseId: text(r.case_id) || null,
      licensePlate: text(r.license_plate),
      caseCode: text(r.case_code),
      supplierCode: '',
      supplierName: text(r.supplier_name),
      totalAmount: toMoney(r.total_amount as string | null),
      paidAmount: toMoney(r.paid_amount as string | null),
      balanceAmount: toMoney(r.balance_amount as string | null),
      aging0_30: toMoney(r.aging_0_30 as string | null),
      aging31_60: toMoney(r.aging_31_60 as string | null),
      aging61_90: toMoney(r.aging_61_90 as string | null),
      agingOver90: toMoney(r.aging_over_90 as string | null),
      maxAgingDays: Number(r.max_aging_days) || 0,
      dueDate: dateText(r.due_date),
    }));
  }

  /** Dòng phải thu của khách và bảo hiểm, từng phiếu, trong kỳ hoặc quá hạn >30 ngày còn mở. */
  private async receivableRows(
    scope: PeriodDebtScope,
    asOfDate = vnToday(),
  ): Promise<PeriodReceivableLedgerRow[]> {
    const qb = activeLedger(
      this.dataSource.createQueryBuilder().from('debts_garage', 'd'),
      'RECEIVABLE',
    )
      .andWhere("d.party_type IN ('CUSTOMER', 'INSURER')")
      .andWhere('d.case_id IS NOT NULL')
      .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id');

    const periodCond = scope.to
      ? '(d.due_base_date >= :from AND d.due_base_date <= :to)'
      : 'd.due_base_date >= :from';
    qb.andWhere(
      `(${periodCond} OR (d.balance_amount > 0 AND d.due_base_date >= :baseline AND (:asOf::date - d.due_base_date) > 30))`,
      {
        from: clampFrom(scope.from),
        ...(scope.to ? { to: scope.to.slice(0, 10) } : {}),
        baseline: GARAGE_DEBT_BASELINE_DATE,
        asOf: asOfDate,
      },
    );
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
