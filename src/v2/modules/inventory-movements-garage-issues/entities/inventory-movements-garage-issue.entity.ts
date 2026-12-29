import { Column, Entity, Index, OneToMany, type Relation } from 'typeorm';
import { BaseStockVoucherEntity } from '@/v2/core/flows/inventory-movements';
import type { InventoryMovementsGarageIssueLine } from './inventory-movements-garage-issue-line.entity';

/** Phiếu xuất kho Garage. Số dư bị trừ khỏi sổ tồn GARAGE khi ghi sổ. */
@Entity('garage_stock_issues')
@Index('ux_garage_stock_issues_source', ['sourceType', 'sourceId'], {
  unique: true,
  where: `"is_deleted" = false AND "status" <> 'CANCELLED' AND "source_id" IS NOT NULL`,
})
export class InventoryMovementsGarageIssue extends BaseStockVoucherEntity {
  /** Loại chứng từ nguồn sinh ra phiếu (ví dụ `GARAGE_CASE`); null là phiếu tạo tay. */
  @Column({ type: 'varchar', length: 32, name: 'source_type', nullable: true })
  sourceType: string | null;

  /** Id chứng từ nguồn. Mỗi nguồn chỉ có một phiếu xuất còn hiệu lực. */
  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null;

  @Index('ux_garage_stock_issues_voucher_no', { unique: true })
  @Column({ type: 'varchar', length: 64, name: 'voucher_no' })
  voucherNo: string;

  @Column({ type: 'timestamptz', name: 'voucher_date' })
  voucherDate: Date;

  @Index()
  @Column({ type: 'uuid', nullable: true, name: 'branch_id' })
  branchId: string | null;

  /** Kho nhận hoặc lấy hàng của cả phiếu; null là kho mặc định theo loại phiếu. */
  @Column({ type: 'uuid', nullable: true, name: 'warehouse_id' })
  warehouseId: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'partner_name',
    nullable: true,
  })
  partnerName: string | null;

  @Column({ type: 'text', name: 'remarks', nullable: true })
  remarks: string | null;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'total_amount',
    default: 0,
  })
  totalAmount: string;

  @OneToMany('InventoryMovementsGarageIssueLine', (line: any) => line.voucher, {
    cascade: true,
  })
  lines?: Relation<InventoryMovementsGarageIssueLine[]>;
}
