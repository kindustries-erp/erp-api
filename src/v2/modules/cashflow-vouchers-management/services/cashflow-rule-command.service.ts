import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { AbstractClassificationRuleCommandService } from '@/v2/core/chart-of-accounts-core';
import {
  AccountClassificationRule,
  ChartOfAccount,
} from '@/v2/modules/chart-of-accounts-management';
import { CashflowRuleQueryService } from './cashflow-rule-query.service';

/** Ghi quy tắc ánh xạ tài khoản của phạm vi `CASHFLOW`; không ghi bút toán. */
@Injectable()
export class CashflowRuleCommandService extends AbstractClassificationRuleCommandService<
  AccountClassificationRule,
  ChartOfAccount
> {
  protected readonly scope = 'CASHFLOW' as const;

  constructor(
    @InjectRepository(AccountClassificationRule)
    rules: Repository<AccountClassificationRule>,
    @InjectRepository(ChartOfAccount)
    accounts: Repository<ChartOfAccount>,
    query: CashflowRuleQueryService,
  ) {
    super(rules, accounts, query);
  }
}
