import { Column, Entity, Index } from 'typeorm';
import { BaseUserEntity } from '@/v2/core/platform/users';
import {
  LINK_OVERRIDES_COLUMN,
  LINK_SNAPSHOT_COLUMN,
  type LinkOverrideColumns,
  type OverrideMap,
} from '@/v2/core/engines/link-override';

/**
 * Tài khoản người dùng ERP (v2). Bảng tách khỏi `core_users` (v1).
 * Đồng bộ sang `core_users` ở command service (cùng transaction) để auth, RBAC
 * và các FK cũ vẫn hoạt động cho tới khi cutover.
 */
@Entity({ name: 'users_management' })
@Index('UQ_users_management_email', ['email'], { unique: true })
@Index('UQ_users_management_employee_id', ['employeeId'], {
  unique: true,
  where: '"employee_id" IS NOT NULL',
})
export class UsersManagement
  extends BaseUserEntity
  implements LinkOverrideColumns
{
  @Column({ type: 'varchar', length: 100, name: 'full_name', nullable: true })
  fullName: string | null;

  @Column({ type: 'varchar', length: 20, name: 'phone', nullable: true })
  phone: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'department',
    nullable: true,
  })
  department: string | null;

  @Column({ type: 'text', name: 'notes', nullable: true })
  notes: string | null;

  @Column(LINK_SNAPSHOT_COLUMN)
  sourceSnapshot: Record<string, unknown>;

  @Column(LINK_OVERRIDES_COLUMN)
  overrides: OverrideMap;
}
