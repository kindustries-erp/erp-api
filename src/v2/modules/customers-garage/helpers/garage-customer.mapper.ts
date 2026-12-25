import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';

export interface GarageCustomerResponse {
  id: string;
  code: string;
  name: string;
  /** Dạng `84` + 9 số; `null` khi khách chưa có SĐT. */
  phone: string | null;
  email: string | null;
  address: string | null;
  /** `YYYY-MM-DD`. */
  birthDate: string | null;
  customerType: GarageCustomerType;
  /** CCCD, chỉ khách cá nhân. */
  identityNumber: string | null;
  /** MST, chỉ khách công ty. */
  taxCode: string | null;
  notes: string | null;
  /** Đối tác tương ứng ở danh mục gốc; `null` với khách cũ chưa nối. */
  businessPartnerId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Entity → response: bỏ field nội bộ (`nameSearch`, `isDeleted`, người tạo/sửa). */
export function toGarageCustomerResponse(
  row: GarageCustomer,
): GarageCustomerResponse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    address: row.address ?? null,
    birthDate: row.birthDate ?? null,
    customerType: row.customerType ?? GarageCustomerType.INDIVIDUAL,
    identityNumber: row.identityNumber ?? null,
    taxCode: row.taxCode ?? null,
    notes: row.notes ?? null,
    businessPartnerId: row.businessPartnerId ?? null,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}
