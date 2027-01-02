import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** Chi nhánh của một nhóm đơn vị trên menu. Danh sách nhóm khai ở `BRANCH_UNIT_KEYS`. */
@Entity({ name: 'branch_units_management' })
export class BranchUnit {
  @PrimaryColumn({ name: 'unit_key', type: 'varchar', length: 32 })
  unitKey: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
