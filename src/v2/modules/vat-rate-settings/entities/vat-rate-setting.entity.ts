import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Một mức thuế suất VAT mặc định, áp dụng từ `effectiveFrom` tới khi có mức sau. */
@Entity({ name: 'vat_rate_settings' })
export class VatRateSetting {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Phần trăm, ví dụ `8.00`. */
  @Column({ type: 'numeric', precision: 5, scale: 2 })
  rate: string;

  /** `YYYY-MM-DD` theo ngày Việt Nam. */
  @Column({ type: 'date', name: 'effective_from' })
  effectiveFrom: string;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
