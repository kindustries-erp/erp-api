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

  /** Công tắc tách: tài khoản lá bên dưới được sinh tài khoản con `<gốc><XX><Y>`. */
  @Column({ type: 'boolean', name: 'is_split', default: false })
  isSplit: boolean;

  /** `false` khi tài khoản đã có tài khoản con theo chi nhánh và hóa đơn: không hạch toán thẳng. */
  @Column({ type: 'boolean', name: 'is_postable', default: true })
  isPostable: boolean;

  /** Tài khoản gốc của một tài khoản con. Null với tài khoản thường. */
  @Column({ type: 'uuid', name: 'base_account_id', nullable: true })
  baseAccountId: string | null;

  /** Chi nhánh của tài khoản con (phần `XX`). */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  /** Cờ hóa đơn của tài khoản con (phần `Y`): 1 có hóa đơn, 0 không hóa đơn. */
  @Column({ type: 'smallint', name: 'invoice_flag', nullable: true })
  invoiceFlag: number | null;
}
