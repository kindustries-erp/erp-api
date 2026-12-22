import { Column, Entity, Index } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base/entities/core-soft-deletable.entity';

/**
 * Danh bạ đối tượng thu chi garage (dùng chung mọi chi nhánh). Tự ghi khi lưu phiếu; một đối tượng
 * theo `(name_key, account_number)`, `account_number` rỗng khi chỉ có tên. Dùng để gợi ý và tự điền.
 */
@Entity('cashflow_partners_garage')
@Index('UQ_cashflow_partners_garage_key', ['nameKey', 'accountNumber'], {
  unique: true,
  where: '"is_deleted" = false',
})
export class CashflowPartnerGarage extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 255 })
  name: string;

  /** Tên bỏ dấu, chữ thường, gộp khoảng trắng (`partnerNameKey`). */
  @Column({ type: 'varchar', length: 255, name: 'name_key' })
  nameKey: string;

  @Column({ type: 'varchar', length: 10, name: 'payer_type', nullable: true })
  payerType: string | null;

  @Column({ type: 'varchar', length: 10, name: 'bank_bin', nullable: true })
  bankBin: string | null;

  @Column({ type: 'varchar', length: 50, name: 'bank_code', nullable: true })
  bankCode: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'account_number',
    default: '',
  })
  accountNumber: string;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'account_name',
    nullable: true,
  })
  accountName: string | null;

  @Column({ type: 'integer', name: 'use_count', default: 0 })
  useCount: number;

  @Column({ type: 'timestamptz', name: 'last_used_at', nullable: true })
  lastUsedAt: Date | null;
}
