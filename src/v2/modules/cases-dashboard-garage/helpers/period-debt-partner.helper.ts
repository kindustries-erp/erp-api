/**
 * Nhận diện đối tác của phần phải thu, cùng luật với V1 (`GarageMonthlyReceivablesBreakdownService`)
 * để nhóm Doanh nghiệp, Cá nhân, Bảo hiểm trên báo cáo kỳ V2 khớp V1.
 */

const INSURER_HINTS = [
  'bảo hiểm',
  'bao hiem',
  'pvi',
  'bảo việt',
  'bao viet',
  'pti',
  'pjico',
  'bic',
  'mic',
  'vbi',
  'bsh',
  'liberty',
  'bảo long',
  'bao long',
  'aaa',
  'vietinbank',
];

const ENTERPRISE_HINTS = [
  'công ty',
  'cong ty',
  'cty',
  'cổ phần',
  'co phan',
  'cp',
  'tnhh',
  'doanh nghiệp',
  'doanh nghiep',
  'dntn',
  'chi nhánh',
  'chi nhanh',
  'hợp tác xã',
  'hop tac xa',
  'htx',
  'ban quản lý',
  'ban quan ly',
  'tập đoàn',
  'tap doan',
  'viện',
  'trung tâm',
];

/** Người mua trên hóa đơn là công ty bảo hiểm (theo tên). */
export function isInsuranceBuyer(name?: string | null): boolean {
  if (!name) return false;
  const lower = name.toLowerCase();
  return INSURER_HINTS.some((hint) => lower.includes(hint));
}

/** Khách là doanh nghiệp: mã số thuế từ 8 ký tự, hoặc tên người mua hay tên khách có dấu hiệu tổ chức. */
export function isEnterprisePartner(
  taxCode?: string | null,
  buyerName?: string | null,
  customerName?: string | null,
): boolean {
  if (taxCode && taxCode.trim().length >= 8) return true;
  const name = `${buyerName || ''} ${customerName || ''}`.toLowerCase();
  return ENTERPRISE_HINTS.some((hint) => name.includes(hint));
}
