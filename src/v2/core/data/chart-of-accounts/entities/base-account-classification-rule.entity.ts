import { Column } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import type {
  ClassificationDirection,
  ClassificationScope,
} from '../contracts/chart-of-accounts-core.contract';

/** Entity nền quy tắc "phân loại → tài khoản". Module con thêm `@Entity(...)`. */
export abstract class BaseAccountClassificationRuleEntity extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 40, name: 'scope' })
  scope: ClassificationScope;

  @Column({ type: 'varchar', length: 10, name: 'direction' })
  direction: ClassificationDirection;

  @Column({ type: 'varchar', length: 100, name: 'classification_code' })
  classificationCode: string;

  @Column({ type: 'uuid', name: 'debit_account_id', nullable: true })
  debitAccountId: string | null;

  @Column({ type: 'uuid', name: 'credit_account_id', nullable: true })
  creditAccountId: string | null;

  @Column({ type: 'uuid', name: 'vat_account_id', nullable: true })
  vatAccountId: string | null;

  @Column({ type: 'text', name: 'note', nullable: true })
  note: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
