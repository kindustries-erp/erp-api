import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'sinvoice_configs' })
export class SinvoiceConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'varchar',
    length: 32,
    name: 'supplier_tax_code',
    nullable: true,
  })
  supplierTaxCode: string | null;

  @Column({ type: 'varchar', length: 255, name: 'username', nullable: true })
  username: string | null;

  @Column({ type: 'varchar', length: 255, name: 'password', nullable: true })
  password: string | null;

  /** `X-API-KEY` khi xác thực bằng API key. */
  @Column({ type: 'varchar', length: 255, name: 'app_key', nullable: true })
  appKey: string | null;

  /** `APP-KID` khi xác thực bằng API key; `X-KID` là `username`. */
  @Column({ type: 'varchar', length: 100, name: 'app_kid', nullable: true })
  appKid: string | null;

  @Column({
    type: 'varchar',
    length: 500,
    name: 'api_url',
    nullable: true,
    default:
      'https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/',
  })
  apiUrl: string | null;

  @Column({
    type: 'varchar',
    length: 32,
    name: 'environment',
    nullable: true,
    default: 'production',
  })
  environment: string | null;

  /** Ký hiệu mẫu hóa đơn, ví dụ `1/001` (TT78). */
  @Column({
    type: 'varchar',
    length: 20,
    name: 'template_code',
    nullable: true,
  })
  templateCode: string | null;

  /** Ký hiệu hóa đơn, ví dụ `C26TBV`. */
  @Column({
    type: 'varchar',
    length: 25,
    name: 'invoice_series',
    nullable: true,
  })
  invoiceSeries: string | null;

  /** Loại hóa đơn TT78: `1` = GTGT. */
  @Column({
    type: 'varchar',
    length: 10,
    name: 'invoice_type',
    nullable: true,
    default: '1',
  })
  invoiceType: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: false })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
