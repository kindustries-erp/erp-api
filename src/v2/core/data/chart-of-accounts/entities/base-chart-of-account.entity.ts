import { Column } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';

/**
 * Entity nền tài khoản kế toán: các cột mọi hệ tài khoản đều cần.
 * Module con thêm `@Entity(...)` và quan hệ cây.
 */
export abstract class BaseChartOfAccountEntity extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 50, name: 'account_code' })
  accountCode: string;

  @Column({ type: 'varchar', length: 255, name: 'account_name' })
  accountName: string;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'account_type',
    default: 'ASSET',
  })
  accountType: string;

  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

  @Column({ type: 'text', name: 'description', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
