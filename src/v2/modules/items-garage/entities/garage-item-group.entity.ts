import { Column, Entity, Index } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';

/**
 * Nhóm hàng của garage và ba tài khoản kế toán mặc định của nhóm.
 * `groupCode` khớp `items_garage.item_group`. Tài khoản lưu ở đây là tài khoản gốc;
 * tài khoản con theo chi nhánh và hóa đơn do luồng hạch toán chọn.
 */
@Entity('item_groups_garage')
@Index('UQ_item_groups_garage_group_code', ['groupCode'], {
  unique: true,
  where: '"is_deleted" = false',
})
export class GarageItemGroup extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 32, name: 'group_code' })
  groupCode: string;

  @Column({ type: 'varchar', length: 255, name: 'group_name' })
  groupName: string;

  /** Tài khoản hàng tồn kho (vd 1561). */
  @Column({ type: 'uuid', name: 'inventory_account_id', nullable: true })
  inventoryAccountId: string | null;

  /** Tài khoản doanh thu (vd 5111). */
  @Column({ type: 'uuid', name: 'revenue_account_id', nullable: true })
  revenueAccountId: string | null;

  /** Tài khoản giá vốn (vd 632). */
  @Column({ type: 'uuid', name: 'cogs_account_id', nullable: true })
  cogsAccountId: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
