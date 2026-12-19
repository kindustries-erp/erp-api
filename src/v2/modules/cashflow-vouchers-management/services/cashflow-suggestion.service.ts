import { Injectable } from '@nestjs/common';

import {
  suggestAccounting,
  type SuggestedAccounting,
} from '@/v2/core/data/chart-of-accounts';
import { PostingSuggestionBookService } from '@/v2/modules/posting-rules-finance/services/posting-suggestion-book.service';
import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import { CashflowMasterLookupService } from './cashflow-master-lookup.service';

/**
 * Tài khoản gợi ý theo phân loại dòng tiền (`CLASSIFICATION:PURPOSE`), tính lúc đọc cho cả trang.
 * Không ghi DB, không sinh bút toán, không cấn trừ.
 */
@Injectable()
export class CashflowSuggestionService {
  constructor(
    private readonly books: PostingSuggestionBookService,
    private readonly masters: CashflowMasterLookupService,
  ) {}

  async attach<T extends CashflowManagementRow>(
    rows: T[],
  ): Promise<(T & { suggestedAccounting: SuggestedAccounting | null })[]> {
    if (!rows.length) return [];
    const money = await this.moneyAccounts(rows);
    const book = await this.books.load('CASHFLOW', [...money.values()]);
    return rows.map((row) => ({
      ...row,
      suggestedAccounting: suggestAccounting(book, {
        direction: row.creditAmount > 0 ? 'IN' : 'OUT',
        code:
          row.cashflowClassification && row.cashflowPurpose
            ? `${row.cashflowClassification}:${row.cashflowPurpose}`
            : null,
        // Cùng cách chọn quy tắc với flow hạch toán: không khớp mã thì dùng `*`
        useDefault: true,
        moneyAccountId: money.get(row.bankAccountId ?? row.cashBookId ?? ''),
      }),
    }));
  }

  private moneyAccounts(
    rows: CashflowManagementRow[],
  ): Promise<Map<string, string>> {
    return this.masters.accountingAccountsOf([
      ...new Set(
        rows
          .map((row) => row.bankAccountId ?? row.cashBookId)
          .filter((id): id is string => !!id),
      ),
    ]);
  }
}
