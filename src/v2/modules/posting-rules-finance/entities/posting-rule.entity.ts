import { Column, Entity, Index, OneToMany } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import type {
  PostingDirection,
  PostingScope,
} from '@/v2/core/flows/posting/contracts/posting-flow-core.contract';
import { PostingRuleLineEntity } from './posting-rule-line.entity';

/** Quy tắc hạch toán theo (phạm vi, chiều, mã phân loại). */
@Entity('posting_rules_finance')
@Index(
  'UQ_posting_rules_finance_key',
  ['scope', 'direction', 'classificationCode'],
  {
    unique: true,
    where: '"is_deleted" = false',
  },
)
export class PostingRuleEntity extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 40, name: 'scope' })
  scope: PostingScope;

  @Column({ type: 'varchar', length: 10, name: 'direction' })
  direction: PostingDirection;

  @Column({ type: 'varchar', length: 100, name: 'classification_code' })
  classificationCode: string;

  @Column({ type: 'text', name: 'note', nullable: true })
  note: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @OneToMany(() => PostingRuleLineEntity, (line) => line.rule, {
    cascade: true,
  })
  lines: PostingRuleLineEntity[];
}
