import { Column, Entity, Index, OneToMany, type Relation } from 'typeorm';
import { BaseStockVoucherEntity } from '@/v2/core/flows/inventory-movements';
import type { InventoryMovementsGarageTransferLine } from './inventory-movements-garage-transfer-line.entity';

/**
 * Phiếu điều chuyển kho Garage. Cùng chi nhánh: nháp → ghi sổ. Khác chi nhánh: nháp → đã gửi (`SENT`, hàng nằm
 * ở kho Hàng đang chuyển của bên gửi) → ghi sổ khi bên nhận xác nhận.
 */
@Entity('garage_stock_transfers')
export class InventoryMovementsGarageTransfer extends BaseStockVoucherEntity {
  @Index('ux_garage_stock_transfers_voucher_no', { unique: true })
  @Column({ type: 'varchar', length: 64, name: 'voucher_no' })
  voucherNo: string;

  @Column({ type: 'timestamptz', name: 'voucher_date' })
  voucherDate: Date;

  /** Chi nhánh gửi. */
  @Column({ type: 'uuid', name: 'branch_id' })
  branchId: string;

  @Column({ type: 'uuid', name: 'to_branch_id' })
  toBranchId: string;

  @Column({ type: 'uuid', name: 'from_warehouse_id' })
  fromWarehouseId: string;

  @Column({ type: 'uuid', name: 'to_warehouse_id' })
  toWarehouseId: string;

  /** Tuyến chuyển để hiển thị và tìm kiếm, ví dụ `Phú Quốc · Kho chính → Đào Trí · Kho xưởng`. */
  @Column({ type: 'varchar', length: 600, name: 'route_label', nullable: true })
  routeLabel: string | null;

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

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'uuid', name: 'sent_by', nullable: true })
  sentBy: string | null;

  @Column({ type: 'timestamptz', name: 'received_at', nullable: true })
  receivedAt: Date | null;

  @Column({ type: 'uuid', name: 'received_by', nullable: true })
  receivedBy: string | null;

  @OneToMany(
    'InventoryMovementsGarageTransferLine',
    (line: any) => line.voucher,
    { cascade: true },
  )
  lines?: Relation<InventoryMovementsGarageTransferLine[]>;
}
