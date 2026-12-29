import {
  GarageCustomerType,
  ORGANIZATION_CUSTOMER_TYPES,
  TAX_CODE_PATTERN,
} from '../enums/garage-customer-type.enum';
import {
  normalizeVnPhone,
  toNameSearch,
} from '../helpers/garage-customer-phone';

/** Một dòng file đối tác KGara (`Khach hang - NCC`), đã đọc theo tên cột. */
export interface KgaraPartnerRow {
  code: string;
  name: string;
  phone: string;
  address: string;
  group: string;
  email: string;
  identityNumber: string;
  taxCode: string;
}

/** Tên cột trong file → field. */
export const KGARA_PARTNER_COLUMNS: Record<string, keyof KgaraPartnerRow> = {
  'Mã KH': 'code',
  'Tên khách hàng': 'name',
  'Điện thoại': 'phone',
  'Địa chỉ': 'address',
  'Tên nhóm': 'group',
  Email: 'email',
  CMND: 'identityNumber',
  MST: 'taxCode',
};

export interface GarageCustomerInsert {
  code: string;
  name: string;
  nameSearch: string;
  /** `null` khi file trống SĐT hoặc SĐT sai định dạng (giá trị gốc ở `extraData.rawPhone`). */
  phone: string | null;
  email: string | null;
  address: string | null;
  customerType: GarageCustomerType;
  identityNumber: string | null;
  taxCode: string | null;
  extraData: {
    importSource: string;
    kgaraGroup: string | null;
    /** SĐT gốc trong file khi không chuẩn hóa được (để tra và sửa sau). */
    rawPhone?: string;
  };
}

export type SkipReason =
  | 'THIẾU_MÃ'
  | 'THIẾU_TÊN'
  | 'TRÙNG_MÃ_TRONG_FILE'
  | 'TRÙNG_SĐT_TRONG_FILE'
  | 'TRÙNG_MÃ_DB'
  | 'TRÙNG_SĐT_DB'
  | 'TRÙNG_MST_DB'
  | 'TRÙNG_MST_TRONG_FILE';

export interface SkippedRow {
  code: string;
  name: string;
  phone: string;
  reason: SkipReason;
}

/** Khóa đã có trong `garage_customers` (khách chưa xóa). */
export interface ExistingCustomerKeys {
  codes: Set<string>;
  phones: Set<string>;
  taxCodes: Set<string>;
}

export interface ImportPlan {
  inserts: GarageCustomerInsert[];
  skipped: SkippedRow[];
  /** Ghi chú không chặn: MST/email sai định dạng bị bỏ trống. */
  warnings: string[];
  /** Số khách được thêm nhưng không có SĐT hợp lệ (trống hoặc sai định dạng). */
  withoutPhone: number;
}

export const IMPORT_SOURCE = 'kgara-partners-file';

const GROUP_TYPES: Record<string, GarageCustomerType> = {
  'khách lẻ': GarageCustomerType.INDIVIDUAL,
  'khách công ty': GarageCustomerType.COMPANY,
  'bảo hiểm': GarageCustomerType.INSURER,
  ncc: GarageCustomerType.SUPPLIER,
  'nội bộ': GarageCustomerType.INTERNAL,
  'gia công ngoài': GarageCustomerType.OUTSOURCE,
};

/** MST chỉ giữ số và `-` (file KGara có ký tự định hướng ẩn U+202D/U+202C); không còn số nào thì null. */
const taxCodeOf = (raw: string) => {
  const digits = (raw ?? '').replace(/[^\d-]/g, '');
  return /\d/.test(digits) ? digits : null;
};
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v: string | null | undefined) =>
  (v ?? '').replace(/\s+/g, ' ').trim();

/**
 * Loại khách theo "Tên nhóm"; không ghi nhóm thì đoán theo tiền tố mã (`BH-` bảo hiểm, `NCC` nhà cung cấp),
 * còn lại có MST là công ty, không có là khách lẻ.
 */
export function customerTypeOf(
  row: Pick<KgaraPartnerRow, 'group' | 'code' | 'taxCode'>,
): GarageCustomerType {
  const byGroup = GROUP_TYPES[clean(row.group).toLowerCase()];
  if (byGroup) return byGroup;
  const code = clean(row.code).toUpperCase();
  if (code.startsWith('BH-')) return GarageCustomerType.INSURER;
  if (code.startsWith('NCC')) return GarageCustomerType.SUPPLIER;
  return clean(row.taxCode)
    ? GarageCustomerType.COMPANY
    : GarageCustomerType.INDIVIDUAL;
}

/**
 * Lập kế hoạch import: bỏ dòng thiếu mã/tên và dòng trùng mã/SĐT/MST (trong file hoặc với khách đã có).
 * SĐT trống hoặc sai định dạng vẫn thêm khách với `phone = null`, giữ SĐT gốc trong `extraData.rawPhone`.
 * Cá nhân bỏ MST (riêng import; màn hình quản lý vẫn cho cá nhân có MST), loại tổ chức bỏ CCCD.
 */
export function planGarageCustomerImport(
  rows: KgaraPartnerRow[],
  existing: ExistingCustomerKeys,
): ImportPlan {
  const inserts: GarageCustomerInsert[] = [];
  const skipped: SkippedRow[] = [];
  const warnings: string[] = [];
  const codes = new Set<string>();
  const phones = new Set<string>();
  const taxCodes = new Set<string>();
  let withoutPhone = 0;

  for (const raw of rows) {
    const code = clean(raw.code);
    const name = clean(raw.name);
    const skip = (reason: SkipReason) =>
      skipped.push({ code, name, phone: clean(raw.phone), reason });

    if (!code) {
      skip('THIẾU_MÃ');
      continue;
    }
    if (!name) {
      skip('THIẾU_TÊN');
      continue;
    }
    const rawPhone = clean(raw.phone);
    const phone = normalizeVnPhone(rawPhone);
    if (codes.has(code)) {
      skip('TRÙNG_MÃ_TRONG_FILE');
      continue;
    }
    if (existing.codes.has(code)) {
      skip('TRÙNG_MÃ_DB');
      continue;
    }
    if (phone && phones.has(phone)) {
      skip('TRÙNG_SĐT_TRONG_FILE');
      continue;
    }
    if (phone && existing.phones.has(phone)) {
      skip('TRÙNG_SĐT_DB');
      continue;
    }

    const customerType = customerTypeOf(raw);
    const isOrg = ORGANIZATION_CUSTOMER_TYPES.has(customerType);

    let taxCode: string | null = taxCodeOf(raw.taxCode);
    if (taxCode && !isOrg) taxCode = null;
    if (taxCode && !TAX_CODE_PATTERN.test(taxCode)) {
      warnings.push(`${code}: MST "${taxCode}" sai định dạng, để trống`);
      taxCode = null;
    }
    if (taxCode && taxCodes.has(taxCode)) {
      skip('TRÙNG_MST_TRONG_FILE');
      continue;
    }
    if (taxCode && existing.taxCodes.has(taxCode)) {
      skip('TRÙNG_MST_DB');
      continue;
    }

    let email: string | null = clean(raw.email) || null;
    if (email && !EMAIL_PATTERN.test(email)) {
      warnings.push(`${code}: email "${email}" sai định dạng, để trống`);
      email = null;
    }
    const identity = clean(raw.identityNumber).replace(/\s/g, '');

    codes.add(code);
    if (phone) phones.add(phone);
    else withoutPhone++;
    if (taxCode) taxCodes.add(taxCode);
    inserts.push({
      code,
      name,
      nameSearch: toNameSearch(name),
      phone,
      email,
      address: clean(raw.address) || null,
      customerType,
      identityNumber: !isOrg && /^\d{12}$/.test(identity) ? identity : null,
      taxCode,
      extraData: {
        importSource: IMPORT_SOURCE,
        kgaraGroup: clean(raw.group) || null,
        ...(!phone && rawPhone ? { rawPhone } : {}),
      },
    });
  }
  return { inserts, skipped, warnings, withoutPhone };
}
