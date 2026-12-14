import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import {
  suggestAccounting,
  type SuggestedAccounting,
} from '@/v2/core/chart-of-accounts-core';
import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import { CashflowRuleQueryService } from './cashflow-rule-query.service';

/** Tài khoản kế toán gắn trên tài khoản NH hoặc sổ quỹ (vế tiền). */
const MONEY_ACCOUNTS_SQL = `
  SELECT id, accounting_account_id AS "accountId" FROM erp_bank_accounts WHERE id = ANY($1::uuid[])
  UNION ALL
  SELECT id, accounting_account_id AS "accountId" FROM erp_cash_books WHERE id = ANY($1::uuid[])
`;

/**
 * Tài khoản gợi ý theo phân loại dòng tiền (`CLASSIFICATION:PURPOSE`), tính lúc đọc cho cả trang.
 * Không ghi DB, không sinh bút toán, không cấn trừ.
 */
@Injectable()
export class CashflowSuggestionService {
  constructor(
    private readonly rules: CashflowRuleQueryService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async attach<T extends CashflowManagementRow>(
    rows: T[],
  ): Promise<(T & { suggestedAccounting: SuggestedAccounting | null })[]> {
    if (!rows.length) return [];
    const money = await this.moneyAccounts(rows);
    const book = await this.rules.loadSuggestionBook([...money.values()]);
    return rows.map((row) => ({
      ...row,
      suggestedAccounting: suggestAccounting(book, {
        direction: row.creditAmount > 0 ? 'IN' : 'OUT',
        code:
          row.cashflowClassification && row.cashflowPurpose
            ? `${row.cashflowClassification}:${row.cashflowPurpose}`
            : null,
        moneyAccountId: money.get(row.bankAccountId ?? row.cashBookId ?? ''),
      }),
    }));
  }

  private async moneyAccounts(
    rows: CashflowManagementRow[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        rows
          .map((row) => row.bankAccountId ?? row.cashBookId)
          .filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return new Map();
    const found: { id: string; accountId: string | null }[] =
      await this.dataSource.query(MONEY_ACCOUNTS_SQL, [ids]);
    return new Map(
      found.flatMap((f) => (f.accountId ? [[f.id, f.accountId]] : [])),
    );
  }
}
