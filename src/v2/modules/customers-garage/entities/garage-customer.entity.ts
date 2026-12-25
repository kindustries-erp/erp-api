import { Column, Entity, Index } from 'typeorm';

import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';

import { GarageCustomerType } from '../enums/garage-customer-type.enum';

/**
 * Khách garage (bảng `garage_customers`). Mỗi khách nối về danh mục đối tác gốc qua `businessPartnerId`.
 * `phone` dạng Zalo OA (`84` + 9 số), duy nhất trong các khách chưa xóa; `null` khi chưa có SĐT
 * (khách nhập từ file đối tác thiếu SĐT, bổ sung sau trên màn hình quản lý hoặc khi lập phiếu).
 * `nameSearch` là tên bỏ dấu, chữ thường (service tự tính khi ghi).
 * CCCD (`identityNumber`) và MST (`taxCode`) duy nhất trong các khách chưa xóa.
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
@Index('UQ_garage_customers_tax_code', ['taxCode'], {
  unique: true,
  where: '"is_deleted" = false AND "tax_code" IS NOT NULL',
})
@Index('UQ_garage_customers_identity_number', ['identityNumber'], {
  unique: true,
  where: '"is_deleted" = false AND "identity_number" IS NOT NULL',
})
export class GarageCustomer extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 30, name: 'code' })
  code: string;

  @Column({ type: 'varchar', length: 255, name: 'name' })
  name: string;

  @Column({ type: 'varchar', length: 255, name: 'name_search', default: '' })
  nameSearch: string;

  @Column({ type: 'varchar', length: 20, name: 'phone', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 255, name: 'email', nullable: true })
  email: string | null;

  @Column({ type: 'text', name: 'address', nullable: true })
  address: string | null;

  /** Ngày sinh `YYYY-MM-DD` (cột `date`, không múi giờ). */
  @Column({ type: 'date', name: 'birth_date', nullable: true })
  birthDate: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'customer_type',
    default: GarageCustomerType.INDIVIDUAL,
  })
  customerType: GarageCustomerType;

  /** CCCD (12 số), chỉ dùng cho khách cá nhân. */
  @Column({
    type: 'varchar',
    length: 20,
    name: 'identity_number',
    nullable: true,
  })
  identityNumber: string | null;

  /** Mã số thuế, chỉ dùng cho khách công ty. */
  @Column({ type: 'varchar', length: 50, name: 'tax_code', nullable: true })
  taxCode: string | null;

  @Column({ type: 'text', name: 'notes', nullable: true })
  notes: string | null;

  /** Đối tác tương ứng ở danh mục gốc `business_partners_management` (khách tạo trong Garage cũng hiện ở hệ thống tổng). */
  @Column({ type: 'uuid', nullable: true, name: 'business_partner_id' })
  businessPartnerId: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'created_by' })
  createdBy: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'updated_by' })
  updatedBy: string | null;
}
