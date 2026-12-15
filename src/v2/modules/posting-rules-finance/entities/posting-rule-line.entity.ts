import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { CoreBaseEntity } from '@/v2/core/base-core';
import type {
  AccountSource,
  AmountBase,
  RuleSide,
} from '@/v2/core/posting-flow-core/contracts/posting-flow-core.contract';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { PostingRuleEntity } from './posting-rule.entity';

/** Một vế của quy tắc hạch toán. */
@Entity('posting_rule_lines_finance')
export class PostingRuleLineEntity extends CoreBaseEntity {
  @Index('IDX_posting_rule_lines_finance_rule')
  @Column({ type: 'uuid', name: 'rule_id' })
  ruleId: string;

  @ManyToOne(() => PostingRuleEntity, (rule) => rule.lines, {
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  @JoinColumn({
    name: 'rule_id',
    foreignKeyConstraintName: 'FK_posting_rule_lines_finance_rule',
  })
  rule: Relation<PostingRuleEntity>;

  @Column({ type: 'varchar', length: 10, name: 'side' })
  side: RuleSide;

  @Column({ type: 'varchar', length: 10, name: 'account_source' })
  accountSource: AccountSource;

  @Column({ type: 'uuid', name: 'account_id', nullable: true })
  accountId: string | null;

  @ManyToOne(() => ChartOfAccount, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'account_id',
    foreignKeyConstraintName: 'FK_posting_rule_lines_finance_account',
  })
  account?: ChartOfAccount | null;

  @Column({ type: 'varchar', length: 10, name: 'amount_base' })
  amountBase: AmountBase;

  @Column({ type: 'int', name: 'sort', default: 0 })
  sort: number;
}
