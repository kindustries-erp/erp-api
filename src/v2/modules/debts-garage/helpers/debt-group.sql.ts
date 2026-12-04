import { BadRequestException } from '@nestjs/common';

/**
 * Cách gộp công nợ garage V2 (phải thu và phải trả dùng chung). Bí danh: `d` = `debts_garage`,
 * `cg` = `cases_garage` (LEFT JOIN theo `d.case_id`). Mọi SQL ở đây cố định, không lấy từ input.
 */
export const DEBT_GROUP_BY = ['vehicle', 'customer', 'party'] as const;
export type DebtGroupBy = (typeof DEBT_GROUP_BY)[number];
export type DebtDirection = 'RECEIVABLE' | 'PAYABLE';

/** Khoản không gắn được nhóm thì đứng riêng theo phiếu (hoặc theo dòng nợ nếu không có phiếu). */
const CASE_FALLBACK = `'case:' || COALESCE(d.case_id::text, d.id::text)`;

/** Biển số đã chuẩn hóa (bỏ khoảng trắng đầu cuối, viết hoa). */
export const PLATE_SQL = `NULLIF(UPPER(TRIM(d.license_plate)), '')`;

const GROUP_KEY_SQL: Record<DebtGroupBy, string> = {
  vehicle: `COALESCE(${PLATE_SQL}, ${CASE_FALLBACK})`,
  // Cùng mã khách ở tài khoản KGara khác là khách khác.
  customer: `COALESCE(cg.account_key, '') || '|' || COALESCE(NULLIF(TRIM(cg.customer_code), ''), ${CASE_FALLBACK})`,
  party: `d.party_type || '|' || COALESCE(NULLIF(TRIM(d.party_code), ''), d.partner_id::text, ${CASE_FALLBACK})`,
};

const GROUP_LABEL_SQL: Record<DebtGroupBy, string> = {
  vehicle: `COALESCE(MAX(${PLATE_SQL}), '')`,
  customer: `COALESCE(MAX(NULLIF(TRIM(cg.customer_name), '')), MAX(CASE WHEN d.party_type = 'CUSTOMER' THEN d.party_name END), '')`,
  party: `COALESCE(MAX(NULLIF(TRIM(d.party_name), '')), MAX(d.party_code), '')`,
};

/** Kiểm cách gộp trước khi ghép SQL; giá trị lạ thì lỗi (không bao giờ ghép chuỗi từ input). */
export function assertGroupBy(by: unknown): DebtGroupBy {
  if (!(DEBT_GROUP_BY as readonly unknown[]).includes(by)) {
    throw new BadRequestException('Cách gộp công nợ không hợp lệ.');
  }
  return by as DebtGroupBy;
}

export const groupKeySql = (by: DebtGroupBy) =>
  GROUP_KEY_SQL[assertGroupBy(by)];
export const groupLabelSql = (by: DebtGroupBy) => GROUP_LABEL_SQL[by];

/** Còn nợ theo loại đối tượng của dòng sổ nợ. */
const partyBalance = (cond: string) =>
  `COALESCE(SUM(CASE WHEN ${cond} THEN d.balance_amount ELSE 0 END), 0)::numeric`;

export const PARTY_BALANCE_COLUMNS: ReadonlyArray<[string, string]> = [
  [partyBalance(`d.party_type = 'CUSTOMER'`), 'customer_balance'],
  [partyBalance(`d.party_type = 'INSURER'`), 'insurer_balance'],
  [partyBalance(`d.party_type = 'SUPPLIER'`), 'supplier_balance'],
  [partyBalance(`d.party_type LIKE 'COMMISSION%'`), 'commission_balance'],
];

/** Tuổi nợ lớn nhất của khoản còn nợ. */
export const MAX_AGING_SQL =
  'COALESCE(MAX(CASE WHEN d.balance_amount > 0 THEN CURRENT_DATE - d.due_base_date ELSE 0 END), 0)::int';

/** Danh sách không trùng, bỏ rỗng, nối bằng dấu phẩy (để tìm kiếm, lọc cột). */
export const distinctText = (sql: string) =>
  `COALESCE(STRING_AGG(DISTINCT NULLIF(TRIM(${sql}), ''), ', '), '')`;
