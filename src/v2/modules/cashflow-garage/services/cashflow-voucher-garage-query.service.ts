import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import { applyBranchScope, branchWhere } from '@/v2/core/platform/branches';
import { applyGarageOverdueFilter } from '../rules/cashflow-overdue.filter';
import {
  parseListFilterPayload,
  type TableColumnMap,
} from '@/common/utils/table-query';
import {
  AbstractCashflowVoucherQueryService,
  type CashflowVoucherListQuery,
  type CashflowVoucherListResult,
} from '@/v2/core/data/cashflow-vouchers';
import { CASE_VOUCHER_ROWS_SQL } from '@/v2/modules/cases-garage/helpers/case-voucher-warning.sql';
import type {
  CaseVoucherCase,
  CaseVoucherRow,
} from '@/v2/modules/cases-garage/rules/case-voucher-warning.rules';
import type {
  CashflowVoucherCaseShareRow,
  CashflowVoucherGarageRow,
} from '../dto/cashflow-voucher-garage.types';
import { GARAGE_VOUCHER_STATUSES } from '../dto/create-cashflow-voucher-garage.dto';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { toCashflowVoucherRow } from '../helpers/cashflow-voucher-garage.mapper';
import {
  toCaseSplitRow,
  VOUCHER_CASE_SHARES_SQL,
  VOUCHER_CASE_SPLITS_SQL,
  type VoucherCaseSplitSqlRow,
} from '../helpers/voucher-case-splits.sql';
import {
  attachVoucherWarnings,
  VOUCHER_WARNING_CASES_SQL,
} from '../helpers/cashflow-voucher-garage.warnings';

export interface CashflowVoucherGarageListQuery extends CashflowVoucherListQuery {
  /** Chi nhánh ERP (không bắt buộc); không có thì mọi chi nhánh. */
  branchId?: string;
  voucherType?: string;
  status?: string;
  caseId?: string;
  overdueBucket?: string;
  date_from?: string;
  date_to?: string;
}

const col = (sql: string, type: 'text' | 'number' | 'date') => ({ sql, type });

/** Cột lọc/sắp xếp (bí danh `v`). SQL cố định, không lấy từ input. */
const COLUMNS: TableColumnMap = {
  voucherCode: col('v.voucher_code', 'text'),
  voucherType: col('v.voucher_type', 'text'),
  status: col('v.status', 'text'),
  transDate: col('v.trans_date', 'date'),
  amount: col('v.amount', 'number'),
  /** Loại hiển thị 4 giá trị: RECEIPT, PAYMENT, EXPECTED_RECEIPT, EXPECTED_PAYMENT. */
  cashflowKind: col(
    "(CASE WHEN v.status = 'EXPECTED' THEN 'EXPECTED_' || v.voucher_type ELSE v.voucher_type END)",
    'text',
  ),
  /** Số tiền có dấu: thu dương, chi âm. */
  signedAmount: col(
    "(CASE WHEN v.voucher_type = 'PAYMENT' THEN 0 - v.amount ELSE v.amount END)",
    'number',
  ),
  caseCode: col(
    '(SELECT cg.case_code FROM cases_garage cg WHERE cg.id = v.case_id)',
    'text',
  ),
  licensePlate: col('v.license_plate', 'text'),
  paymentMethod: col('v.payment_method', 'text'),
  partnerName: col('v.partner_name', 'text'),
  payerType: col('v.payer_type', 'text'),
  source: col('v.source', 'text'),
  createdBy: col('v.created_by', 'text'),
  /** Khóa sắp xếp của thứ tự mặc định, không phải cột của bảng: phiếu đã hủy đứng sau. */
  statusOrder: col(
    "(CASE WHEN v.status = 'CANCELLED' THEN 1 ELSE 0 END)",
    'number',
  ),
};

/** Phiếu đã hủy xuống cuối; trong từng nhóm phiếu mới đứng trước. */
const DEFAULT_SORT = 'statusOrder,-transDate';

/** Đọc phiếu thu chi garage v2. Mọi truy vấn cách ly theo chi nhánh; phiếu khác chi nhánh coi như không tồn tại. */
@Injectable()
export class CashflowVoucherGarageQueryService extends AbstractCashflowVoucherQueryService<
  CashflowVoucherGarageRow,
  CashflowVoucherGarage
> {
  protected readonly columns = COLUMNS;
  /** `receiptAmount` / `paymentAmount`: tổng Thu và Chi tách riêng; `signedAmount`: thu − chi. Đều không tính phiếu đã hủy. */
  protected readonly summaryColumns = [
    { key: 'amount', sql: 'v.amount' },
    {
      key: 'receiptAmount',
      sql: "CASE WHEN v.voucher_type = 'RECEIPT' AND v.status <> 'CANCELLED' THEN v.amount ELSE 0 END",
    },
    {
      key: 'paymentAmount',
      sql: "CASE WHEN v.voucher_type = 'PAYMENT' AND v.status <> 'CANCELLED' THEN v.amount ELSE 0 END",
    },
    {
      key: 'signedAmount',
      sql: "CASE WHEN v.status = 'CANCELLED' THEN 0 WHEN v.voucher_type = 'PAYMENT' THEN 0 - v.amount ELSE v.amount END",
    },
  ];
  protected readonly searchColumns = [
    'v.voucher_code',
    '(SELECT cg.case_code FROM cases_garage cg WHERE cg.id = v.case_id)',
    'v.license_plate',
    'v.partner_name',
    'v.payment_content',
  ];
  protected readonly defaultSort = {
    sql: 'v.trans_date',
    direction: 'DESC' as const,
  };
  protected readonly tieBreaker = 'v.id';

  constructor(
    @InjectRepository(CashflowVoucherGarage)
    private readonly vouchers: Repository<CashflowVoucherGarage>,
  ) {
    super();
  }

  /** Người dùng chưa chọn sắp xếp thì dùng thứ tự mặc định; đã chọn thì theo đúng cột đó. */
  protected createListQuery(
    query: CashflowVoucherListQuery,
  ): SelectQueryBuilder<CashflowVoucherGarage> {
    return super.createListQuery({
      ...query,
      sort: query.sort?.trim() || DEFAULT_SORT,
    });
  }

  protected createBaseQuery(
    query: CashflowVoucherListQuery,
  ): SelectQueryBuilder<CashflowVoucherGarage> {
    const q = query as CashflowVoucherGarageListQuery;
    const qb = this.vouchers
      .createQueryBuilder('v')
      .where('v.is_deleted = false');
    applyBranchScope(qb, 'v', q.branchId, 'cfBranch');
    if (q.voucherType)
      qb.andWhere('v.voucher_type = :cfType', { cfType: q.voucherType });
    if (
      q.status &&
      (GARAGE_VOUCHER_STATUSES as readonly string[]).includes(q.status)
    ) {
      qb.andWhere('v.status = :cfStatus', { cfStatus: q.status });
    }
    // Phiếu trả cho nhiều phiếu dịch vụ hiện ở mọi phiếu liên quan, không chỉ phiếu đầu tiên.
    if (q.caseId)
      qb.andWhere(
        `(v.case_id = :cfCase OR EXISTS (SELECT 1 FROM cashflow_voucher_case_splits_garage cfs
          WHERE cfs.voucher_id = v.id AND cfs.case_id = :cfCase AND cfs.is_deleted = false))`,
        { cfCase: q.caseId },
      );
    if (q.date_from)
      qb.andWhere('v.trans_date >= :cfFrom', { cfFrom: q.date_from });
    if (q.date_to) qb.andWhere('v.trans_date <= :cfTo', { cfTo: q.date_to });
    // Nhóm quá hạn từ tham số rời hoặc từ lọc cột `overdueBucket` (cột tính, không có trong COLUMNS).
    const overdueBuckets = [
      ...(q.overdueBucket ? [q.overdueBucket] : []),
      ...(parseListFilterPayload(q).columnFilters?.overdueBucket ?? []),
    ];
    if (overdueBuckets.length) {
      applyGarageOverdueFilter(qb, overdueBuckets, {
        alias: 'v',
        statusColumn: 'status',
      });
    }
    return qb;
  }

  protected toRow(entity: CashflowVoucherGarage): CashflowVoucherGarageRow {
    return toCashflowVoucherRow(entity);
  }

  async findPage(
    query: CashflowVoucherListQuery,
  ): Promise<CashflowVoucherListResult<CashflowVoucherGarageRow>> {
    const page = await super.findPage(query);
    const items = await this.withWarnings(page.items);
    const { caseId } = query as CashflowVoucherGarageListQuery;
    return {
      ...page,
      items: caseId ? await this.withCaseShare(items, caseId) : items,
    };
  }

  /** Phần tiền của riêng phiếu dịch vụ đang lọc; phiếu không chia thì cả phiếu thuộc phiếu dịch vụ đó. */
  private async withCaseShare(
    rows: CashflowVoucherGarageRow[],
    caseId: string,
  ): Promise<CashflowVoucherGarageRow[]> {
    if (!rows.length) return rows;
    const shares = (await this.vouchers.manager.query(VOUCHER_CASE_SHARES_SQL, [
      rows.map((r) => r.id),
      caseId,
    ])) as Array<CashflowVoucherCaseShareRow & { voucherId: string }>;
    const byVoucher = new Map(
      shares.map(({ voucherId, ...share }) => [voucherId, share]),
    );
    return rows.map((row) => ({
      ...row,
      caseShare: byVoucher.get(row.id) ?? {
        amount: row.amount,
        otherAmount: 0,
        otherNote: null,
      },
    }));
  }

  /** Cảnh báo nghi nhập sai theo mọi phiếu (chưa xóa mềm) của các phiếu DV trong trang: hai truy vấn gộp. */
  private async withWarnings(
    rows: CashflowVoucherGarageRow[],
  ): Promise<CashflowVoucherGarageRow[]> {
    const caseIds = [
      ...new Set(rows.map((r) => r.caseId).filter((id): id is string => !!id)),
    ];
    if (!caseIds.length) return rows;
    const db = this.vouchers.manager;
    const [cases, vouchers]: [
      (CaseVoucherCase & { id: string })[],
      (CaseVoucherRow & { caseId: string })[],
    ] = await Promise.all([
      db.query(VOUCHER_WARNING_CASES_SQL, [caseIds]),
      db.query(CASE_VOUCHER_ROWS_SQL, [caseIds]),
    ]);
    const byCase = new Map<string, CaseVoucherRow[]>();
    for (const { caseId, ...v } of vouchers) {
      byCase.set(caseId, [...(byCase.get(caseId) ?? []), v]);
    }
    return attachVoucherWarnings(
      rows,
      new Map(cases.map(({ id, ...c }) => [id, c])),
      byCase,
    );
  }

  /** Chi tiết theo số phiếu (unique toàn bảng), cùng phạm vi chi nhánh với `findOne`. */
  async findByCode(
    branchId: string | undefined,
    voucherCode: string,
  ): Promise<CashflowVoucherGarageRow> {
    const row = await this.vouchers.findOne({
      select: { id: true },
      where: { voucherCode, ...branchWhere(branchId), isDeleted: false },
    });
    if (!row) throw new NotFoundException('Không có phiếu thu chi');
    return this.findOne(branchId, row.id);
  }

  async findOne(
    branchId: string | undefined,
    id: string,
  ): Promise<CashflowVoucherGarageRow> {
    const row = await this.vouchers.findOne({
      where: { id, ...branchWhere(branchId), isDeleted: false },
    });
    if (!row) throw new NotFoundException('Không có phiếu thu chi');
    const [item] = await this.withWarnings([toCashflowVoucherRow(row)]);
    const splits = (await this.vouchers.manager.query(VOUCHER_CASE_SPLITS_SQL, [
      id,
    ])) as VoucherCaseSplitSqlRow[];
    return { ...item, caseSplits: splits.map(toCaseSplitRow) };
  }
}
