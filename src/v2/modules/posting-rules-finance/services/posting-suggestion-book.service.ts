import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import {
  ruleKey,
  type RuleAccounts,
  type SuggestionBook,
} from '@/v2/core/chart-of-accounts-core';
import type {
  PostingRule,
  PostingScope,
  RuleSide,
} from '@/v2/core/posting-flow-core';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { PostingRuleReaderService } from './posting-rule-reader.service';

/** Rút quy tắc nhiều dòng về bộ ba Nợ, Có, thuế để hiển thị gợi ý; vế tiền để trống. */
export function toRuleAccounts(rule: PostingRule): RuleAccounts {
  const main = (side: RuleSide): string | null =>
    rule.lines.find((l) => l.side === side && l.amountBase !== 'VAT')
      ?.accountId ?? null;
  return {
    direction: rule.direction,
    classificationCode: rule.classificationCode,
    debitAccountId: main('DEBIT'),
    creditAccountId: main('CREDIT'),
    vatAccountId:
      rule.lines.find((l) => l.amountBase === 'VAT')?.accountId ?? null,
  };
}

/** Nạp quy tắc và tài khoản một lần cho cả trang chứng từ. Gợi ý chỉ để hiển thị. */
@Injectable()
export class PostingSuggestionBookService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly reader: PostingRuleReaderService,
  ) {}

  async load(
    scope: PostingScope,
    extraAccountIds: (string | null | undefined)[] = [],
  ): Promise<SuggestionBook> {
    const { manager } = this.dataSource;
    const rules = (await this.reader.rules(manager, scope)).map(toRuleAccounts);
    const ids = [
      ...new Set(
        [
          ...rules.flatMap((r) => [
            r.debitAccountId,
            r.creditAccountId,
            r.vatAccountId,
          ]),
          ...extraAccountIds,
        ].filter((id): id is string => !!id),
      ),
    ];
    const accounts = ids.length
      ? await manager
          .getRepository(ChartOfAccount)
          .find({ where: { id: In(ids), isDeleted: false } })
      : [];
    return {
      rules: new Map(
        rules.map((r) => [ruleKey(r.direction, r.classificationCode), r]),
      ),
      accounts: new Map(
        accounts.map((a) => [
          a.id,
          { id: a.id, code: a.accountCode, name: a.accountName },
        ]),
      ),
    };
  }
}
