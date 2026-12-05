import { GarageCustomer } from '../entities/garage-customer.entity';

export interface GarageCustomerResponse {
  id: string;
  code: string;
  name: string;
  /** Dạng `84` + 9 số. */
  phone: string;
  email: string | null;
  address: string | null;
  /** `YYYY-MM-DD`. */
  birthDate: string | null;
  taxCode: string | null;
  notes: string | null;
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
    phone: row.phone,
    email: row.email ?? null,
    address: row.address ?? null,
    birthDate: row.birthDate ?? null,
    taxCode: row.taxCode ?? null,
    notes: row.notes ?? null,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}
