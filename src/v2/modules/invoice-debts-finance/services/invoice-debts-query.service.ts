import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import {
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseListFilterPayload,
  parseOptionsFilterPayload,
  parseSummaryKeys,
  resolveTableColumn,
  type TableOptionsPage,
} from '@/common/utils/table-query';

import type {
  InvoiceDebtListResponseDto,
  InvoiceDebtRowDto,
  LedgerDebtLineDto,
  LedgerDebtLinesResponseDto,
} from '../dto/invoice-debts-response.dto';
import type {
  InvoiceDebtColumnOptionsDto,
  InvoiceDebtFlag,
  InvoiceDebtPartnerType,
  QueryInvoiceDebtsDto,
  QueryLedgerDebtLinesDto,
} from '../dto/query-invoice-debts.dto';
import {
  PARTNER_DEBT_COLUMNS,
  PARTNER_DEBT_SUMMARY_COLUMNS,
  PARTNER_DEBTS_SQL,
  PAYMENT_STATUS_SQL,
} from '../helpers/invoice-debts.sql';
import {
  LEDGER_LINES_COUNT,
  LEDGER_LINES_SELECT,
  ledgerPartnerCondition,
} from '../helpers/ledger-debts.sql';
import {
  ledgerGroupCondition,
  PARTNER_GROUP_DEBTS_SQL,
} from '../helpers/partner-group-debts.sql';

const OPTIONS_PAGE_SIZE = 20;
const TIE_BREAKER = 'p.id';

type Cell = string | number | Date | null;
type MemberRaw = {
  id: string;
  taxCode: string | null;
  partnerName: string | null;
  ledgerBalance: string | number;
  balanceAmount: string | number;
};
type Row = Record<string, Cell> & { members?: MemberRaw[] | null };

const toDay = (value: Cell): string | null => {
  if (value == null) return null;
  if (value instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
};

const toRow = (row: Row): InvoiceDebtRowDto => ({
  id: String(row.id),
  taxCode: row.tax_code == null ? null : String(row.tax_code),
  partnerName: row.partner_name == null ? null : String(row.partner_name),
  invoiceCount: Number(row.invoice_count),
  totalAmount: Number(row.total_amount),
  paidAmount: Number(row.paid_amount),
  balanceAmount: Number(row.balance_amount),
  maxAgingDays: row.max_aging_days == null ? null : Number(row.max_aging_days),
  lastInvoiceDate: toDay(row.last_invoice_date),
  partnerId: row.partner_id == null ? null : String(row.partner_id),
  ledgerDebit: Number(row.ledger_debit),
  ledgerCredit: Number(row.ledger_credit),
  ledgerBalance: Number(row.ledger_balance),
  ledgerBalanceY1: Number(row.ledger_balance_y1),
  ledgerBalanceY0: Number(row.ledger_balance_y0),
  pendingBalance: Number(row.pending_balance),
  differenceAmount: Number(row.difference_amount),
  memberCount: Number(row.member_count ?? 1),
  members:
    row.members?.map((member) => ({
      id: member.id,
      taxCode: member.taxCode,
      partnerName: member.partnerName,
      ledgerBalance: Number(member.ledgerBalance),
      balanceAmount: Number(member.balanceAmount),
    })) ?? null,
});

const text = (value: Cell): string | null =>
  value == null ? null : String(value);

const toLine = (row: Row): LedgerDebtLineDto => ({
  id: String(row.id),
  entryId: String(row.entry_id),
  entryNo: text(row.entry_no),
  entryDate: toDay(row.entry_date),
  status: String(row.status),
  sourceType: text(row.source_type),
  sourceId: text(row.source_id),
  description: text(row.description),
  accountCode: String(row.account_code),
  invoiceFlag: Number(row.invoice_flag),
  debit: Number(row.debit),
  credit: Number(row.credit),
  branchId: text(row.branch_id),
});

/** Tham số chung của hai lớp: chiều hóa đơn, tài khoản và dấu của số dư, chi nhánh, lọc Y. */
const scopeParams = (
  partnerType: InvoiceDebtPartnerType | undefined,
  scopeBranchId: string | undefined,
  invoiceFlag: InvoiceDebtFlag | undefined,
) => {
  const payable = partnerType === 'SUPPLIER';
  return {
    direction: payable ? 'IN' : 'OUT',
    acct: payable ? '331%' : '131%',
    sign: payable ? -1 : 1,
    branchId: scopeBranchId ?? null,
    y: invoiceFlag == null ? null : Number(invoiceFlag),
  };
};

/** Công nợ theo đối tác: số chính từ sổ cái 131/331, đối chiếu với hóa đơn V2. Chỉ đọc. */
@Injectable()
export class InvoiceDebtsQueryService {
  constructor(private readonly dataSource: DataSource) {}

  /** Bảng nguồn `p`: mỗi đối tác một dòng, đã khóa chiều hóa đơn và chi nhánh. */
  private baseQuery(
    partnerType: InvoiceDebtPartnerType | undefined,
    scopeBranchId: string | undefined,
    invoiceFlag?: InvoiceDebtFlag,
    grouped = false,
  ): SelectQueryBuilder<Row> {
    return this.dataSource
      .createQueryBuilder()
      .from<Row>(grouped ? PARTNER_GROUP_DEBTS_SQL : PARTNER_DEBTS_SQL, 'p')
      .setParameters(scopeParams(partnerType, scopeBranchId, invoiceFlag));
  }

  /** Sổ chi tiết 131/331 của một đối tác, mới nhất trước. */
  async ledgerLines(
    query: QueryLedgerDebtLinesDto,
    scopeBranchId?: string,
  ): Promise<LedgerDebtLinesResponseDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const partner =
      ledgerGroupCondition(query.partner_key) ??
      ledgerPartnerCondition(query.partner_key);
    const { direction: _direction, ...scope } = scopeParams(
      query.partner_type,
      scopeBranchId,
      query.invoice_flag,
    );
    const params = { ...scope, ...partner.params };
    const run = (sql: string, extra: Record<string, unknown> = {}) => {
      const [text, values] = this.dataSource.driver.escapeQueryWithParameters(
        sql,
        { ...params, ...extra },
        {},
      );
      return this.dataSource.query<Row[]>(text, values);
    };
    const [count, rows] = await Promise.all([
      run(`${LEDGER_LINES_COUNT} AND ${partner.sql}`),
      run(
        `${LEDGER_LINES_SELECT} AND ${partner.sql}
          ORDER BY e.entry_date DESC, e.entry_no DESC, l.sort, l.id
          LIMIT :limit OFFSET :offset`,
        { limit: pageSize, offset: (page - 1) * pageSize },
      ),
    ]);
    return toPaginatedResult(
      rows.map(toLine),
      page,
      pageSize,
      Number(count[0]?.total ?? 0),
    );
  }

  async list(
    query: QueryInvoiceDebtsDto,
    scopeBranchId?: string,
  ): Promise<InvoiceDebtListResponseDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const qb = this.baseQuery(
      query.partner_type,
      scopeBranchId,
      query.invoice_flag,
      query.group_links === '1',
    ).select('p.*');

    const keyword = query.search?.trim();
    if (keyword)
      qb.andWhere('(p.partner_name ILIKE :kw OR p.tax_code ILIKE :kw)', {
        kw: `%${keyword.replace(/[\\%_]/g, '\\$&')}%`,
      });
    if (query.payment_status)
      qb.andWhere(PAYMENT_STATUS_SQL[query.payment_status]);
    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      PARTNER_DEBT_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      query.sort,
      PARTNER_DEBT_COLUMNS,
      { sql: 'p.ledger_balance', direction: 'DESC' },
      TIE_BREAKER,
      { nullsLast: true },
    );

    // Tổng tính trên toàn bộ dòng khớp bộ lọc nên phải gọi trước khi phân trang.
    const summaries = await applyListSummaries(qb, {
      columns: PARTNER_DEBT_SUMMARY_COLUMNS,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: TIE_BREAKER,
    });
    // Bảng nguồn là truy vấn con nên không dùng được `getCount()` (cần metadata entity).
    const [count, rows] = await Promise.all([
      qb
        .clone()
        .select('COUNT(*)', 'total')
        .orderBy()
        .getRawOne<{ total: string }>(),
      qb
        .clone()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany<Row>(),
    ]);
    return toPaginatedResult(
      rows.map(toRow),
      page,
      pageSize,
      Number(count?.total ?? 0),
      summaries,
    );
  }

  /** Gợi ý giá trị một cột, trong đúng chiều hóa đơn và chi nhánh của danh sách. */
  async columnOptions(
    query: InvoiceDebtColumnOptionsDto,
    scopeBranchId?: string,
  ): Promise<TableOptionsPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? OPTIONS_PAGE_SIZE;
    const column = query.column ?? '';
    const def = resolveTableColumn(PARTNER_DEBT_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery(
      query.partner_type,
      scopeBranchId,
      query.invoice_flag,
      query.group_links === '1',
    );
    applyTableFilters(
      qb,
      parseOptionsFilterPayload(query.filters),
      PARTNER_DEBT_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, query.search, page, pageSize);
  }
}
