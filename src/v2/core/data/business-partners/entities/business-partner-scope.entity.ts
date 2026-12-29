import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  UpdateDateColumn,
} from 'typeorm';
import { CoreBaseEntity } from '../../../platform/base/entities/core-base.entity';
import type {
  PartnerScopeGroup,
  PartnerScopeRole,
} from '../contracts/business-partner.contract';

/**
 * Một đối tác thuộc một phân hệ. Một đối tác có nhiều dòng khi dùng cho nhiều phân hệ; mỗi dòng giữ vai trò
 * và mã riêng trong phân hệ đó. `accountKey` + `localCode` là khóa khách trên phiếu Garage (tài khoản KGara + mã).
 */
@Entity({ name: 'business_partner_scopes_management' })
@Index(
  'UQ_business_partner_scopes_management_partner_group',
  ['partnerId', 'groupKey'],
  {
    unique: true,
    where: '"is_deleted" = false',
  },
)
export class BusinessPartnerScope extends CoreBaseEntity {
  @Column({ type: 'uuid', name: 'partner_id' })
  partnerId: string;

  @Column({ type: 'varchar', length: 30, name: 'group_key' })
  groupKey: PartnerScopeGroup;

  @Column({ type: 'varchar', length: 20, name: 'role', default: 'CUSTOMER' })
  role: PartnerScopeRole;

  @Column({ type: 'varchar', length: 50, name: 'account_key', nullable: true })
  accountKey: string | null;

  @Column({ type: 'varchar', length: 255, name: 'local_code', nullable: true })
  localCode: string | null;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
