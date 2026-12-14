import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { AbstractClassificationRuleQueryService } from '@/v2/core/chart-of-accounts-core';
import {
  AccountClassificationRule,
  ChartOfAccount,
} from '@/v2/modules/chart-of-accounts-management';

/** Đọc quy tắc ánh xạ tài khoản của phạm vi `CASHFLOW`. */
@Injectable()
export class CashflowRuleQueryService extends AbstractClassificationRuleQueryService<
  AccountClassificationRule,
  ChartOfAccount
> {
  protected readonly scope = 'CASHFLOW' as const;

  constructor(
    @InjectRepository(AccountClassificationRule)
    rules: Repository<AccountClassificationRule>,
    @InjectRepository(ChartOfAccount)
    accounts: Repository<ChartOfAccount>,
  ) {
    super(rules, accounts);
  }
}
