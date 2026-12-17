import { OpexCostGroup } from '../entities/operating-expense-garage.enums';

/**
 * Nhóm chi phí garage suy ra từ `categoryKey`. Viết lại theo V2 (không import V1), cùng bảng nhóm với
 * `kgara-api-core/helpers/garage-opex-query.builder.ts` để số liệu V1 và V2 khớp nhau.
 */
export const OPEX_CATEGORY_KEYS: readonly string[] = [
  'NHAN_SU',
  'THUE_MAT_BANG',
  'DIEN_NUOC',
  'BAO_TRI',
  'KHAU_HAO',
  'KHAC',
];

export const COGS_CATEGORY_KEYS: readonly string[] = [
  'HOA_HONG_TRUC_TIEP',
  'CHI_PHI_TRUC_TIEP_KHAC',
  'VAT_TU_TIEU_HAO',
  'CHI_NGOAI_PHIEU_DV',
];

export const COMMISSION_CATEGORY_KEYS: readonly string[] = [
  'HOA_HONG_SALE',
  'HOA_HONG_DV',
  'HOA_HONG_KHAC',
  'HHBH',
];

export const FINANCIAL_CATEGORY_KEYS: readonly string[] = [
  'LAI_VAY',
  'CHI_PHI_TAI_CHINH',
  'CHI_PHI_TAI_CHINH_KHAC',
  'PHI_TAI_CHINH',
];

/** Hoa hồng do hệ thống tự tính; người dùng không được tạo tay. */
export const AUTO_COMMISSION_CATEGORY_KEYS: readonly string[] = [
  'HOA_HONG_SALE',
  'HOA_HONG_DV',
];

export function isFinancialCategoryKey(categoryKey?: string | null): boolean {
  if (!categoryKey) return false;
  return (
    FINANCIAL_CATEGORY_KEYS.includes(categoryKey) ||
    categoryKey.includes('TAI_CHINH') ||
    categoryKey.includes('LAI_VAY')
  );
}

/**
 * Trả nhóm chi phí cho một `categoryKey`. Thứ tự ưu tiên: COGS, COMMISSION, tài chính (gồm khớp chuỗi con),
 * còn lại là OPEX (gồm các key OPEX chuẩn và key lạ).
 */
export function resolveCostGroup(categoryKey?: string | null): OpexCostGroup {
  const key = (categoryKey ?? '').trim();
  if (COGS_CATEGORY_KEYS.includes(key)) return OpexCostGroup.COGS;
  if (COMMISSION_CATEGORY_KEYS.includes(key)) return OpexCostGroup.COMMISSION;
  if (isFinancialCategoryKey(key)) return OpexCostGroup.FINANCIAL;
  return OpexCostGroup.OPEX;
}

/** Danh sách key thuộc một nhóm (dùng cho bộ lọc). FINANCIAL chỉ gồm key chuẩn; khớp chuỗi con xử lý ở query. */
export function categoryKeysOfGroup(group: OpexCostGroup): readonly string[] {
  switch (group) {
    case OpexCostGroup.COGS:
      return COGS_CATEGORY_KEYS;
    case OpexCostGroup.COMMISSION:
      return COMMISSION_CATEGORY_KEYS;
    case OpexCostGroup.FINANCIAL:
      return FINANCIAL_CATEGORY_KEYS;
    default:
      return OPEX_CATEGORY_KEYS;
  }
}
