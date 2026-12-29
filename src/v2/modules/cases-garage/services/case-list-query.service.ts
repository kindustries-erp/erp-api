import { Injectable } from '@nestjs/common';
import { vnDayBound } from '@/v2/core/platform/base/helpers/vn-time.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository, SelectQueryBuilder } from 'typeorm';
import { applyBranchScope } from '@/v2/core/platform/branches';
import { buildPagination } from '@/common/utils/paginated-result';
import {
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  parseFilterRecord,
  parseListFilterPayload,
  parseSummaryKeys,
} from '@/common/utils/table-query';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import type { CaseListItem, CaseListResponse } from '../dto/case-list.types';
import type { CaseServiceResponse } from '../dto/case-response.types';
import { CaseGarage } from '../entities/case-garage.entity';
import type { CaseOrigin, CaseSource } from '../entities/case-garage.enums';
import {
  CASE_COLUMNS,
  CASE_SUMMARY_KEYS,
  CASE_SUMMARY_KEYS_LIMIT,
} from '../helpers/case-query.columns';
import {
  applyInvoiceNumberFilter,
  INVOICE_NUMBER_EXISTS_SQL,
  INVOICE_NUMBER_SORT_DEF,
} from '../helpers/case-invoice-filter.helper';
import {
  CASE_DEFAULT_SORT,
  CASE_ORDER_COLUMNS,
  countedAmountSql,
} from '../helpers/case-list-order';
import { EINVOICE_SORT_DEF } from '../helpers/case-einvoice-filter.helper';
import { applyCaseSpecialFilters } from '../helpers/case-query.special';
import { applyCaseSource } from '../helpers/case-source.filter';
import { toCaseListItem } from '../helpers/case-list-item.mapper';
import { toCaseResponse } from '../helpers/case-response.mapper';
import { CaseListEnrichmentService } from './case-list-enrichment.service';

/** Khách = (tài khoản KGara, mã khách). Phiếu không có mã khách thì phạm vi chỉ là chính nó. */
export type CaseCustomerScope =
  | { accountKey: string; customerCode: string }
  | { caseId: string }
  /** Khách garage (`garage_customers`): mọi phiếu đã gắn `customer_id`. */
  | { garageCustomerId: string };

export interface CaseListFilter {
  /** Chi nhánh ERP (không bắt buộc); không có thì mọi chi nhánh. */
  branchId?: string;
  page?: number;
  pageSize?: number;
  search?: string;
  from?: string;
  to?: string;
  origin?: CaseOrigin;
  /** Nhóm phiếu theo tab (TK2 KGara hay phiếu thường); bỏ trống là mọi phiếu. */
  caseSource?: CaseSource;
  column_filters?: string;
  column_search?: string;
  column_operators?: string;
  date_ranges?: string;
  /** `a,-b`: dấu `-` là giảm dần. */
  sort?: string;
  includeDeleted?: boolean;
  summaryKeys?: string;
  /** Giới hạn theo khách hàng; chỉ server đặt, không nhận từ client. */
  customerScope?: CaseCustomerScope;
}

export interface CaseListAll {
  items: CaseListItem[];
  /** Dòng hạng mục còn hiệu lực theo id vụ việc. */
  lines: Map<string, CaseServiceResponse[]>;
}

const LOAD_CHUNK = 1000;

const SEARCH_COLUMNS = [
  'case_code',
  'license_plate',
  'chassis_number',
  'customer_name',
  'voucher_customer_name',
  'customer_code',
  'payer_code',
  'payer_name',
  'customer_phone',
  'vehicle_brand_name',
  'vehicle_model_name',
];

const MONEY_SEARCH_COLUMNS = [
  'total_amount_with_tax',
  'outstanding_amount',
  'customer_receivable_amount',
  'insurer_receivable_amount',
  'cost',
];

/**
 * Danh sách vụ việc v2 từ `cases_garage` (cả xe NATIVE và KGARA_SYNC, lọc được theo `origin`).
 * Cách ly chi nhánh KGara ở mọi truy vấn. Bộ lọc/sắp xếp/tổng dùng util bảng chuẩn với whitelist cột EN.
 * Trang lấy bằng hai bước (id có sắp xếp, rồi entity) để sắp theo biểu thức SQL tùy ý vẫn đúng.
 */
@Injectable()
export class CaseListQueryService {
  constructor(
    @InjectRepository(CaseGarage)
    private readonly cases: Repository<CaseGarage>,
    private readonly enrichment: CaseListEnrichmentService,
  ) {}

  async findPage(f: CaseListFilter): Promise<CaseListResponse> {
    const page = Math.max(1, Math.floor(f.page ?? 1) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, Math.floor(f.pageSize ?? 20) || 20),
    );
    const qb = this.filteredQuery(f);

    const summaries = await applyListSummaries(qb, {
      columns: CASE_SUMMARY_KEYS.map((key) => ({
        key,
        // Bảng phiếu của một khách giữ cách cộng cũ; danh sách chính không cộng phiếu hủy.
        sql: f.customerScope
          ? `COALESCE(${CASE_COLUMNS[key].sql}, 0)`
          : countedAmountSql(CASE_COLUMNS[key].sql),
      })),
      keys: parseSummaryKeys(f.summaryKeys, CASE_SUMMARY_KEYS_LIMIT),
      page,
      pageSize,
      tieBreaker: '"c"."id"',
    });
    const count = await qb
      .clone()
      .orderBy()
      .select('COUNT("c"."id")', 'total')
      .getRawOne<{ total: string }>();
    const idRows = await qb
      .select('"c"."id"', 'id')
      .offset((page - 1) * pageSize)
      .limit(pageSize)
      .getRawMany<{ id: string }>();
    const { items } = await this.loadItems(idRows.map((r) => r.id));
    return {
      items,
      pagination: buildPagination(page, pageSize, Number(count?.total) || 0),
      summaries,
    };
  }

  /**
   * Mọi vụ việc khớp bộ lọc, cùng lọc, sắp xếp và cách tính với `findPage` (không phân trang).
   * Dùng cho xuất file: số trong file bằng số trên bảng. Kèm các dòng hạng mục còn hiệu lực.
   */
  async findAll(
    f: Omit<CaseListFilter, 'page' | 'pageSize' | 'summaryKeys'>,
  ): Promise<CaseListAll> {
    const idRows = await this.filteredQuery(f)
      .select('"c"."id"', 'id')
      .getRawMany<{ id: string }>();
    const ids = idRows.map((r) => r.id);
    const all: CaseListAll = { items: [], lines: new Map() };
    for (let i = 0; i < ids.length; i += LOAD_CHUNK) {
      const part = await this.loadItems(ids.slice(i, i + LOAD_CHUNK), true);
      all.items.push(...part.items);
      for (const [id, lines] of part.lines) all.lines.set(id, lines);
    }
    return all;
  }

  private filteredQuery(f: CaseListFilter): SelectQueryBuilder<CaseGarage> {
    const qb = this.baseQuery(f);
    const payload = parseListFilterPayload(f);
    applyTableFilters(qb, payload, CASE_COLUMNS, 'cf');
    applyInvoiceNumberFilter(qb, payload);
    applyCaseSpecialFilters(
      qb,
      parseFilterRecord<Record<string, string[]>>(f.column_filters),
    );
    applyTableSort(
      qb,
      f.sort?.trim() || (f.customerScope ? undefined : CASE_DEFAULT_SORT),
      {
        ...CASE_COLUMNS,
        ...CASE_ORDER_COLUMNS,
        invoiceNumbers: INVOICE_NUMBER_SORT_DEF,
        einvoices: EINVOICE_SORT_DEF,
      },
      { sql: '"c"."issued_at"', direction: 'DESC' },
      '"c"."id"',
      { nullsLast: true },
    );
    return qb;
  }

  /** Entity và số liệu phụ của các id, giữ đúng thứ tự id. */
  private async loadItems(
    ids: string[],
    withLines = false,
  ): Promise<CaseListAll> {
    const rows = ids.length
      ? await this.cases.find({
          where: { id: In(ids) },
          ...(withLines ? { relations: ['services'] } : {}),
        })
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ordered = ids
      .map((id) => byId.get(id))
      .filter((r): r is CaseGarage => !!r);

    const [
      sums,
      links,
      cats,
      ojInvoicedIds,
      branches,
      vouchers,
      splits,
      payables,
      einvoices,
    ] = await Promise.all([
      this.enrichment.settlementSums(ids),
      this.enrichment.linkCounts(ids),
      this.enrichment.categoryRefs(ordered.map((r) => r.categoryId)),
      this.enrichment.ojInvoicedCaseIds(ordered),
      this.enrichment.branchNames(ordered.map((r) => r.branchId)),
      this.enrichment.voucherRows(ids),
      this.enrichment.lineAmountSplit(ids),
      this.enrichment.payableSplit(ids),
      this.enrichment.exportedEinvoices(ids),
    ]);
    const lines = new Map<string, CaseServiceResponse[]>();
    if (withLines) {
      for (const r of ordered) {
        lines.set(r.id, toCaseResponse(r).services ?? []);
      }
    }
    return {
      items: ordered.map((r) => ({
        ...toCaseListItem(r, {
          settlement: sums.get(r.id),
          links: links.get(r.id),
          category: r.categoryId ? (cats.get(r.categoryId) ?? null) : null,
          ojInvoicedIds,
          branchName: r.branchId ? branches.get(r.branchId) : null,
          vouchers: vouchers.get(r.id),
          lineSplit: splits.get(r.id) ?? null,
          payableSplit: payables.get(r.id) ?? null,
        }),
        einvoices: einvoices.get(r.id) ?? [],
      })),
      lines,
    };
  }

  /** Truy vấn nền dùng chung với `column-options`. Có chọn chi nhánh ERP thì lọc theo `branch_id`. */
  baseQuery(
    f: Pick<
      CaseListFilter,
      | 'branchId'
      | 'from'
      | 'to'
      | 'origin'
      | 'caseSource'
      | 'search'
      | 'includeDeleted'
      | 'customerScope'
    >,
  ): SelectQueryBuilder<CaseGarage> {
    const qb = this.cases
      .createQueryBuilder('c')
      .leftJoin(ErpModuleCategory, 'cat', '"cat"."id" = "c"."category_id"')
      .where('"c"."is_deleted" = false');
    applyBranchScope(qb, 'c', f.branchId);
    if (!f.includeDeleted) qb.andWhere('"c"."external_deleted_at" IS NULL');
    if (f.origin) qb.andWhere('"c"."origin" = :origin', { origin: f.origin });
    applyCaseSource(qb, 'c', f.caseSource);
    if (f.customerScope) applyCustomerScope(qb, f.customerScope);
    if (f.from) {
      const v = vnDayBound(f.from, 'start');
      qb.andWhere('"c"."issued_at" >= :fromDate', { fromDate: v });
    }
    if (f.to) {
      const v = vnDayBound(f.to, 'end');
      qb.andWhere('"c"."issued_at" <= :toDate', { toDate: v });
    }
    const q = f.search?.trim();
    if (q) {
      const digits = q.replace(/[.,\s]/g, '');
      const numericSearch = /^\d{3,}$/.test(digits) ? `%${digits}%` : null;
      qb.andWhere(
        new Brackets((b) => {
          SEARCH_COLUMNS.forEach((c, i) =>
            b[i === 0 ? 'where' : 'orWhere'](`"c"."${c}" ILIKE :q`, {
              q: `%${q}%`,
            }),
          );
          b.orWhere(INVOICE_NUMBER_EXISTS_SQL('q'), { q: `%${q}%` });
          if (numericSearch) {
            MONEY_SEARCH_COLUMNS.forEach((c) =>
              b.orWhere(`CAST("c"."${c}" AS TEXT) ILIKE :numQ`, {
                numQ: numericSearch,
              }),
            );
          }
        }),
      );
    }
    return qb;
  }
}

function applyCustomerScope(
  qb: SelectQueryBuilder<CaseGarage>,
  scope: CaseCustomerScope,
): void {
  if ('caseId' in scope) {
    qb.andWhere('"c"."id" = :scopeCaseId', { scopeCaseId: scope.caseId });
    return;
  }
  if ('garageCustomerId' in scope) {
    qb.andWhere('"c"."customer_id" = :scopeGarageCustomerId', {
      scopeGarageCustomerId: scope.garageCustomerId,
    });
    return;
  }
  qb.andWhere('"c"."account_key" = :scopeAccountKey', {
    scopeAccountKey: scope.accountKey,
  }).andWhere('"c"."customer_code" = :scopeCustomerCode', {
    scopeCustomerCode: scope.customerCode,
  });
}
