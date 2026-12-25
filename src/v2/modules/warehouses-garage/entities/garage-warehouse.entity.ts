import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Mục đích của kho, quyết định kho nào được lấy hàng cho phiếu dịch vụ:
 * `WORKSHOP` lấy trước, `MAIN` lấy sau, `DEFECT` không cấp, `TRANSIT` do hệ thống quản khi chuyển chi nhánh.
 */
export const GARAGE_WAREHOUSE_PURPOSES = [
  'MAIN',
  'WORKSHOP',
  'DEFECT',
  'TRANSIT',
] as const;
export type GarageWarehousePurpose = (typeof GARAGE_WAREHOUSE_PURPOSES)[number];

/** Kho trong một chi nhánh garage. Mã kho duy nhất trong chi nhánh; mỗi chi nhánh một kho chính mặc định. */
@Entity('garage_warehouses')
export class GarageWarehouse {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'jsonb', name: 'extra_data', default: {} })
  extraData: Record<string, unknown>;

  @Column({ type: 'uuid', name: 'branch_id' })
  branchId: string;

  @Column({ type: 'varchar', length: 32 })
  code: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 16 })
  purpose: GarageWarehousePurpose;

  @Column({ type: 'boolean', name: 'is_default', default: false })
  isDefault: boolean;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
