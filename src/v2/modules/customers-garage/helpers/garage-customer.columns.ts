import { TableColumnMap } from '@/common/utils/table-query';

/** Cột được phép lọc và sắp xếp (whitelist), nhận cả camelCase lẫn snake_case. */
export const GARAGE_CUSTOMER_TABLE_COLUMNS: TableColumnMap = {
  code: { sql: 'c.code', type: 'text' },
  name: { sql: 'c.name', type: 'text' },
  phone: { sql: 'c.phone', type: 'text' },
  email: { sql: 'c.email', type: 'text' },
  address: { sql: 'c.address', type: 'text' },
  birthDate: { sql: 'c.birthDate', type: 'date' },
  birth_date: { sql: 'c.birthDate', type: 'date' },
  customerType: { sql: 'c.customerType', type: 'text' },
  customer_type: { sql: 'c.customerType', type: 'text' },
  identityNumber: { sql: 'c.identityNumber', type: 'text' },
  identity_number: { sql: 'c.identityNumber', type: 'text' },
  taxCode: { sql: 'c.taxCode', type: 'text' },
  tax_code: { sql: 'c.taxCode', type: 'text' },
  createdAt: { sql: 'c.createdAt', type: 'date' },
  created_at: { sql: 'c.createdAt', type: 'date' },
  updatedAt: { sql: 'c.updatedAt', type: 'date' },
  updated_at: { sql: 'c.updatedAt', type: 'date' },
};

/** Ô tìm kiếm chung (ILIKE, nhiều từ khóa cách nhau bằng `;`). */
export const GARAGE_CUSTOMER_SEARCH_COLUMNS = [
  'c.code',
  'c.name',
  'c.nameSearch',
  'c.phone',
  'c.email',
  'c.taxCode',
  'c.identityNumber',
];
