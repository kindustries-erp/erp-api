import { Column, Entity, Index } from 'typeorm';

import { CoreSoftDeletableEntity } from '@/v2/core/base-core';

/**
 * Khách garage (bảng `garage_customers`), tách khỏi `erp_business_partners`.
 * `phone` dạng Zalo OA (`84` + 9 số), duy nhất trong các khách chưa xóa.
 * `nameSearch` là tên bỏ dấu, chữ thường (service tự tính khi ghi).
 */
@Entity('garage_customers')
@Index('UQ_garage_customers_code', ['code'], {
  unique: true,
  where: '"is_deleted" = false',
})
@Index('UQ_garage_customers_phone', ['phone'], {
  unique: true,
  where: '"is_deleted" = false',
})
export class GarageCustomer extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 30, name: 'code' })
  code: string;

  @Column({ type: 'varchar', length: 255, name: 'name' })
  name: string;

  @Column({ type: 'varchar', length: 255, name: 'name_search', default: '' })
  nameSearch: string;

  @Column({ type: 'varchar', length: 20, name: 'phone' })
  phone: string;

  @Column({ type: 'varchar', length: 255, name: 'email', nullable: true })
  email: string | null;

  @Column({ type: 'text', name: 'address', nullable: true })
  address: string | null;

  /** Ngày sinh `YYYY-MM-DD` (cột `date`, không múi giờ). */
  @Column({ type: 'date', name: 'birth_date', nullable: true })
  birthDate: string | null;

  @Column({ type: 'varchar', length: 50, name: 'tax_code', nullable: true })
  taxCode: string | null;

  @Column({ type: 'text', name: 'notes', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'created_by' })
  createdBy: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'updated_by' })
  updatedBy: string | null;
}
