import { Column } from 'typeorm';
import { CoreSoftDeletableEntity } from '../../../platform/base/entities/core-soft-deletable.entity';

/**
 * Lõi base cho hồ sơ tổ chức / doanh nghiệp (base-only, không gắn `@Entity`).
 * Kế thừa `CoreSoftDeletableEntity`: `id`, `extra_data`, `created_at`/`updated_at` (timestamptz), `is_deleted`.
 */
export abstract class BaseCompanyProfileEntity extends CoreSoftDeletableEntity {
  @Column({ name: 'company_name', type: 'varchar', length: 255 })
  companyName: string;

  @Column({ name: 'short_name', type: 'varchar', length: 100, nullable: true })
  shortName: string | null;

  @Column({ name: 'tax_code', type: 'varchar', length: 50, nullable: true })
  taxCode: string | null;

  @Column({ name: 'address', type: 'text', nullable: true })
  address: string | null;

  @Column({ name: 'mobi_phone', type: 'varchar', length: 50, nullable: true })
  mobiPhone: string | null;

  @Column({ name: 'email', type: 'varchar', length: 255, nullable: true })
  email: string | null;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'logo', type: 'text', nullable: true })
  logo: string | null;

  /** Logo cho bản in, PDF, Excel; trống thì dùng `logo`. */
  @Column({ name: 'document_logo', type: 'text', nullable: true })
  documentLogo: string | null;
}
