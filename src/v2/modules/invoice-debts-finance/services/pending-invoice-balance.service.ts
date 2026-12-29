import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import type {
  PendingInvoiceBalanceDto,
  PendingInvoiceBalanceListDto,
  QueryPendingInvoiceBalancesDto,
} from '../dto/pending-invoice-balance.dto';
import {
  PENDING_INVOICE_PAGE_SQL,
  PENDING_INVOICE_TOTALS_SQL,
} from '../helpers/pending-invoice-balances.sql';

type Row = Record<string, string | number | null>;

const text = (value: string | number | null): string | null =>
  value == null ? null : String(value);

const toItem = (row: Row): PendingInvoiceBalanceDto => ({
  id: String(row.id),
  partnerId: text(row.partner_id),
  taxCode: text(row.tax_code),
  partnerName: text(row.partner_name),
  branchId: text(row.branch_id),
  branchCode: text(row.branch_code),
  branchName: text(row.branch_name),
  balance: Number(row.balance),
  pendingBalance: Number(row.pending_balance),
  firstEntryDate: text(row.first_entry_date),
  lastEntryDate: text(row.last_entry_date),
});

/** Số dư chờ hóa đơn trên TK treo (335 bên mua, 3387 bên bán) theo đối tượng và chi nhánh. Chỉ đọc. */
@Injectable()
export class PendingInvoiceBalanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rules: PostingRuleReaderService,
  ) {}

  async list(
    query: QueryPendingInvoiceBalancesDto,
    scopeBranchId?: string,
  ): Promise<PendingInvoiceBalanceListDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const defaults = await this.rules.defaults(this.dataSource.manager);
    const accountId =
      (query.partner_type === 'CUSTOMER'
        ? defaults.saleAccrualId
        : defaults.purchaseAccrualId) ?? null;
    if (!accountId) {
      return {
        ...toPaginatedResult([], page, pageSize, 0),
        extraData: { accountId, totalBalance: 0, totalPendingBalance: 0 },
      };
    }
    const keyword = query.search?.trim();
    const filters = [
      accountId,
      scopeBranchId ?? null,
      keyword ? `%${keyword.replace(/[\\%_]/g, '\\$&')}%` : null,
    ];
    const [totals, rows] = await Promise.all([
      this.dataSource.query<Row[]>(PENDING_INVOICE_TOTALS_SQL, filters),
      this.dataSource.query<Row[]>(PENDING_INVOICE_PAGE_SQL, [
        ...filters,
        pageSize,
        (page - 1) * pageSize,
      ]),
    ]);
    return {
      ...toPaginatedResult(
        rows.map(toItem),
        page,
        pageSize,
        Number(totals[0]?.total ?? 0),
      ),
      extraData: {
        accountId,
        totalBalance: Number(totals[0]?.balance ?? 0),
        totalPendingBalance: Number(totals[0]?.pending_balance ?? 0),
      },
    };
  }
}
