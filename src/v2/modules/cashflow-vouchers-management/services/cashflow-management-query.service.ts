import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import {
  AbstractCashflowVoucherQueryService,
  applyVoucherBranchScope,
  type CashflowVoucherListQuery,
  type CashflowVoucherListResult,
} from '@/v2/core/data/cashflow-vouchers';
import { toMoney } from '@/v2/core/flows/debts';
import type {
  CashflowManagementRow,
  CashflowRowInvoice,
} from '../dto/cashflow-management-response.dto';
import {
  CashflowVoucherManagement,
  type CashflowManagementSourceType,
} from '../entities/cashflow-voucher-management.entity';
import {
  CASHFLOW_MANAGEMENT_COLUMNS,
  CASHFLOW_MANAGEMENT_SEARCH,
  CASHFLOW_MANAGEMENT_SUMMARIES,
} from '../helpers/cashflow-management-columns';
import {
  PAGE_INVOICES_SQL,
  PAGE_NETTED_SQL,
} from '../helpers/cashflow-management-links.sql';
import { cashflowNumberCondition } from '../helpers/cashflow-number-search.sql';
import { toCashflowManagementRow } from '../helpers/cashflow-management.mapper';
import { PARTNER_FLOW_LIST_SQL } from '../helpers/cashflow-partner-flow.sql';

export interface CashflowManagementListQuery extends CashflowVoucherListQuery {
  /** Chi nhánh từ header `x-erp-branch-id`. */
  branchId?: string;
  branchIds?: string[];
  sourceType?: string;
  transactionType?: string;
  bankAccountId?: string;
  cashBookId?: string;
  partnerId?: string;
  /** Khóa đối tượng của tab Theo đối tượng: khớp đúng số liệu tab đó (bỏ chuyển nội bộ). */
  partnerKey?: string;
  categoryId?: string;
  importBatchId?: string;
  date_from?: string;
  date_to?: string;
}

const PARTNER_NAMES_SQL = `
  SELECT id, name FROM business_partners_management WHERE id = ANY($1::uuid[])
`;

const ACCOUNT_NAMES_SQL = `
  SELECT id,
         trim(concat_ws(' ', bank_name, account_number)) AS name,
         bank_code AS "bankCode",
         account_number AS "accountNumber"
    FROM finance_bank_accounts WHERE id = ANY($1::uuid[])
  UNION ALL
  SELECT id, name, NULL::text AS "bankCode", NULL::text AS "accountNumber"
    FROM finance_cash_books WHERE id = ANY($1::uuid[])
`;

/** Đọc dòng tiền v2 (sao kê NH + sổ quỹ): list, column-options, summaries; lọc đa chi nhánh qua lõi. */
@Injectable()
export class CashflowManagementQueryService extends AbstractCashflowVoucherQueryService<
  CashflowManagementRow,
  CashflowVoucherManagement
> {
  protected readonly columns = CASHFLOW_MANAGEMENT_COLUMNS;
  protected readonly summaryColumns = CASHFLOW_MANAGEMENT_SUMMARIES;
  protected readonly searchColumns = CASHFLOW_MANAGEMENT_SEARCH;
  protected readonly searchCondition = cashflowNumberCondition;
  protected readonly defaultSort = {
    sql: 'v.transacted_at',
    direction: 'DESC' as const,
  };
  protected readonly tieBreaker = 'v.id';

  constructor(
    @InjectRepository(CashflowVoucherManagement)
    private readonly vouchers: Repository<CashflowVoucherManagement>,
  ) {
    super();
  }

  protected createBaseQuery(
    query: CashflowVoucherListQuery,
  ): SelectQueryBuilder<CashflowVoucherManagement> {
    const q = query as CashflowManagementListQuery;
    const qb = this.vouchers
      .createQueryBuilder('v')
      .where('v.is_deleted = false');
    applyVoucherBranchScope(
      qb,
      'v',
      { branchId: q.branchId, branchIds: q.branchIds },
      'cfmBranch',
    );
    if (q.sourceType === 'BANK' || q.sourceType === 'CASH') {
      qb.andWhere('v.source_type = :cfmSource', { cfmSource: q.sourceType });
    }
    if (q.transactionType === 'IN') qb.andWhere('v.credit_amount > 0');
    if (q.transactionType === 'OUT') qb.andWhere('v.debit_amount > 0');
    const eq: Array<[keyof CashflowManagementListQuery, string]> = [
      ['bankAccountId', 'v.bank_account_id'],
      ['cashBookId', 'v.cash_book_id'],
      ['partnerId', 'v.partner_id'],
      ['categoryId', 'v.category_id'],
      ['importBatchId', 'v.import_batch_id'],
    ];
    for (const [key, column] of eq) {
      const value = q[key];
      if (typeof value === 'string' && value) {
        qb.andWhere(`${column} = :cfm_${key}`, { [`cfm_${key}`]: value });
      }
    }
    if (q.partnerKey) {
      qb.andWhere(PARTNER_FLOW_LIST_SQL, { cfmPartnerKey: q.partnerKey });
    }
    if (q.date_from) {
      qb.andWhere('v.trans_date >= :cfmFrom', { cfmFrom: q.date_from });
    }
    if (q.date_to) qb.andWhere('v.trans_date <= :cfmTo', { cfmTo: q.date_to });
    return qb;
  }

  /** Cùng phạm vi lọc với list (chi nhánh, tham số rời, tìm kiếm, lọc cột), bỏ sắp xếp; dùng cho thống kê. */
  createScopedQuery(
    query: CashflowManagementListQuery,
  ): SelectQueryBuilder<CashflowVoucherManagement> {
    return this.createListQuery(query).orderBy();
  }

  protected toRow(entity: CashflowVoucherManagement): CashflowManagementRow {
    return toCashflowManagementRow(entity);
  }

  async findPage(
    query: CashflowVoucherListQuery,
  ): Promise<CashflowVoucherListResult<CashflowManagementRow>> {
    const page = await super.findPage(query);
    const named = await this.withAccountNames(page.items);
    const partnered = await this.withPartnerNames(named);
    const linked = await this.withInvoices(partnered);
    return { ...page, items: await this.withNetoff(linked) };
  }

  /** Gắn hóa đơn đã link (link v2 và cấn trừ V1) cho cả trang bằng một truy vấn. */
  async withInvoices(
    rows: CashflowManagementRow[],
  ): Promise<CashflowManagementRow[]> {
    if (!rows.length) return rows;
    const found: (CashflowRowInvoice & { voucherId: string })[] =
      await this.vouchers.manager.query(PAGE_INVOICES_SQL, [
        rows.map((r) => r.id),
      ]);
    const byRow = new Map<string, CashflowRowInvoice[]>();
    for (const { voucherId, ...invoice } of found) {
      byRow.set(voucherId, [...(byRow.get(voucherId) ?? []), invoice]);
    }
    return rows.map((r) => ({ ...r, invoices: byRow.get(r.id) ?? [] }));
  }

  /** Gắn số chưa cấn và trạng thái cấn trừ cho cả trang bằng một truy vấn. */
  async withNetoff(
    rows: CashflowManagementRow[],
  ): Promise<CashflowManagementRow[]> {
    if (!rows.length) return rows;
    const found: { voucherId: string; netted: number }[] =
      await this.vouchers.manager.query(PAGE_NETTED_SQL, [
        rows.map((r) => r.id),
      ]);
    const netted = new Map(found.map((f) => [f.voucherId, Number(f.netted)]));
    return rows.map((r) => {
      const used = netted.get(r.id) ?? 0;
      return {
        ...r,
        unnettedAmount: Math.max(toMoney(r.amount - used), 0),
        netoffStatus:
          used <= 0 ? 'NONE' : used >= r.amount ? 'FULL' : 'PARTIAL',
      };
    });
  }

  /** Tra thông tin tài khoản NH / sổ quỹ theo danh sách `id`. */
  async resolveAccountInfo(ids: string[]): Promise<
    Map<
      string,
      {
        name: string | null;
        bankCode: string | null;
        accountNumber: string | null;
      }
    >
  > {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (!unique.length) return new Map();
    const found: {
      id: string;
      name: string | null;
      bankCode: string | null;
      accountNumber: string | null;
    }[] = await this.vouchers.manager.query(ACCOUNT_NAMES_SQL, [unique]);
    return new Map(
      found.map((f) => [
        f.id,
        {
          name: f.name || null,
          bankCode: f.bankCode || null,
          accountNumber: f.accountNumber || null,
        },
      ]),
    );
  }

  /** Tra tên tài khoản NH / sổ quỹ theo danh sách `id`. */
  async resolveAccountNames(ids: string[]): Promise<Map<string, string>> {
    const info = await this.resolveAccountInfo(ids);
    return new Map(
      Array.from(info.entries()).flatMap(([id, v]) =>
        v.name ? [[id, v.name] as const] : [],
      ),
    );
  }

  /** Gắn tên tài khoản NH, mã NH, số TK / sổ quỹ cho cả trang bằng một truy vấn. */
  async withAccountNames(
    rows: CashflowManagementRow[],
  ): Promise<CashflowManagementRow[]> {
    const info = await this.resolveAccountInfo(
      rows
        .map((r) => r.bankAccountId ?? r.cashBookId)
        .filter((id): id is string => !!id),
    );
    if (!info.size) return rows;
    return rows.map((r) => {
      const matched = info.get(r.bankAccountId ?? r.cashBookId ?? '');
      return {
        ...r,
        accountName: matched?.name ?? null,
        bankCode: matched?.bankCode ?? null,
        accountNumber: matched?.accountNumber ?? null,
      };
    });
  }

  /**
   * Gắn tên đối tác trong danh mục theo `partnerId`. `partnerName` của dòng là tên đối ứng chép từ sao kê,
   * không đổi khi sửa đối tác, nên màn hình cần tên này để hiện đúng đối tác đã chọn.
   */
  async withPartnerNames<T extends CashflowManagementRow>(
    rows: T[],
  ): Promise<T[]> {
    const ids = [
      ...new Set(
        rows.map((r) => r.partnerId).filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return rows;
    const found: { id: string; name: string | null }[] =
      await this.vouchers.manager.query(PARTNER_NAMES_SQL, [ids]);
    const names = new Map(found.map((f) => [f.id, f.name || null]));
    return rows.map((r) => ({
      ...r,
      partnerMasterName: names.get(r.partnerId ?? '') ?? null,
    }));
  }

  /** Nguồn (BANK/CASH) của một dòng trong phạm vi chi nhánh; không có thì 404. Dùng để kiểm quyền trước lệnh ghi. */
  async sourceTypeOf(
    id: string,
    branchId?: string,
  ): Promise<CashflowManagementSourceType> {
    const qb = this.vouchers
      .createQueryBuilder('v')
      .select(['v.id', 'v.sourceType'])
      .where('v.id = :id AND v.isDeleted = false', { id });
    applyVoucherBranchScope(qb, 'v', { branchId }, 'branchId');
    const row = await qb.getOne();
    if (!row) throw new NotFoundException('Không có dòng tiền');
    return row.sourceType;
  }
}
