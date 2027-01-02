import { Injectable } from '@nestjs/common';

import { ruleKey } from '@/v2/core/data/chart-of-accounts';
import { PostingSuggestionBookService } from '@/v2/modules/posting-rules-finance/services/posting-suggestion-book.service';

import {
  CASHFLOW_PURPOSES,
  type CashflowPurpose,
  classificationOf,
  isPurposeAllowedForDirection,
} from '../constants/cashflow-attributes.constants';

export interface CashflowPurposeAccount {
  purpose: CashflowPurpose;
  /** IN là thu, OUT là chi. */
  direction: 'IN' | 'OUT';
  accountCode: string;
  accountName: string;
}

/** Tài khoản đối ứng của từng mục đích theo quy tắc hạch toán dòng tiền. Mục đích chưa khai quy tắc thì không trả. */
@Injectable()
export class CashflowPurposeAccountService {
  constructor(private readonly books: PostingSuggestionBookService) {}

  async list(): Promise<CashflowPurposeAccount[]> {
    const book = await this.books.load('CASHFLOW');
    return CASHFLOW_PURPOSES.flatMap((purpose) =>
      (['IN', 'OUT'] as const)
        .filter((direction) => isPurposeAllowedForDirection(purpose, direction))
        .flatMap((direction) => {
          const rule = book.rules.get(
            ruleKey(direction, `${classificationOf(purpose)}:${purpose}`),
          );
          const id =
            direction === 'IN' ? rule?.creditAccountId : rule?.debitAccountId;
          const account = id ? book.accounts.get(id) : undefined;
          return account
            ? [
                {
                  purpose,
                  direction,
                  accountCode: account.code,
                  accountName: account.name,
                },
              ]
            : [];
        }),
    );
  }
}
