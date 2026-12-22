import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Tên hàng trên hóa đơn đã học: người dùng ghép tay một dòng thì tên (đã chuẩn hóa) và đơn vị của dòng
 * được nhớ để các hóa đơn sau tự ghép. Unique theo (tên, đơn vị) do migration tạo bằng index biểu thức.
 */
@Entity('item_invoice_aliases_garage')
@Index('ix_item_invoice_aliases_garage_alias', ['aliasNormalized'])
export class ItemInvoiceAliasGarage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 128, name: 'item_code' })
  itemCode: string;

  @Column({ type: 'varchar', length: 500, name: 'alias_normalized' })
  aliasNormalized: string;

  @Column({ type: 'varchar', length: 50, name: 'unit', nullable: true })
  unit: string | null;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
