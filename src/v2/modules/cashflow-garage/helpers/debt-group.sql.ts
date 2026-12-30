import { BadRequestException } from '@nestjs/common';

/**
 * Cách gộp công nợ garage V2 (phải thu và phải trả dùng chung). Bí danh: `d` = `debts_garage`,
 * `cg` = `cases_garage` (LEFT JOIN theo `d.case_id`). Mọi SQL ở đây cố định, không lấy từ input.
 */
export const DEBT_GROUP_BY = ['vehicle', 'customer', 'party', 'month'] as const;
export type DebtGroupBy = (typeof DEBT_GROUP_BY)[number];
export type DebtDirection = 'RECEIVABLE' | 'PAYABLE';

/** Cách gộp dùng được cho cả hai chiều và Tổng quan; `month` chỉ có ở phải thu. */
export const DEBT_SHARED_GROUP_BY = ['vehicle', 'customer', 'party'] as const;

/** Tháng của ngày tính nợ, dạng `YYYY-MM` (sắp theo chữ là đúng thứ tự thời gian). */
const MONTH_SQL = `TO_CHAR(d.due_base_date, 'YYYY-MM')`;

/** Khoản không gắn được nhóm thì đứng riêng theo phiếu (hoặc theo dòng nợ nếu không có phiếu). */
const CASE_FALLBACK = `'case:' || COALESCE(d.case_id::text, d.id::text)`;

/** Biển số đã chuẩn hóa (bỏ khoảng trắng đầu cuối, viết hoa). */
export const PLATE_SQL = `NULLIF(UPPER(TRIM(d.license_plate)), '')`;

const GROUP_KEY_SQL: Record<DebtGroupBy, string> = {
  vehicle: `COALESCE(${PLATE_SQL}, ${CASE_FALLBACK})`,
  // Cùng mã khách ở tài khoản KGara khác là khách khác.
  customer: `COALESCE(cg.account_key, '') || '|' || COALESCE(NULLIF(TRIM(cg.customer_code), ''), ${CASE_FALLBACK})`,
  // NCC gia công chỉ có tên (party_key `name:<tên>`) cùng mã chưa xác định: tách theo party_key.
  party: `d.party_type || '|' || COALESCE(NULLIF(TRIM(d.party_code), ''), d.partner_id::text, ${CASE_FALLBACK}) || CASE WHEN d.party_key LIKE 'name:%' THEN '|' || d.party_key ELSE '' END`,
  month: MONTH_SQL,
};

/** Mã giữ chỗ của dòng nợ chưa gán đối tác (hoặc phần vật tư kho) và tên đọc được. */
export const PLACEHOLDER_PARTY_NAMES: Readonly<Record<string, string>> = {
  VAT_TU_KHO: 'Vật tư kho',
  NCC_CHUA_XAC_DINH: 'NCC chưa xác định',
  MG_CHUA_XAC_DINH: 'Môi giới chưa xác định',
  GDV_CHUA_XAC_DINH: 'Giám định viên chưa xác định',
  BH_CHUA_XAC_DINH: 'Bảo hiểm chưa xác định',
};

/** Tên đối tác của dòng nợ; thiếu tên mà là mã giữ chỗ thì dùng tên đọc được. Hằng cố định, không lấy từ input. */
export const PARTY_DISPLAY_SQL = `COALESCE(NULLIF(TRIM(d.party_name), ''), CASE d.party_code ${Object.entries(
  PLACEHOLDER_PARTY_NAMES,
)
  .map(([code, name]) => `WHEN '${code}' THEN '${name}'`)
  .join(' ')} END)`;

const GROUP_LABEL_SQL: Record<DebtGroupBy, string> = {
  vehicle: `COALESCE(MAX(${PLATE_SQL}), '')`,
  customer: `COALESCE(MAX(NULLIF(TRIM(cg.customer_name), '')), MAX(CASE WHEN d.party_type = 'CUSTOMER' THEN d.party_name END), '')`,
  party: `COALESCE(MAX(${PARTY_DISPLAY_SQL}), MAX(d.party_code), '')`,
  month: `MAX(${MONTH_SQL})`,
};

/** Kiểm cách gộp trước khi ghép SQL; giá trị lạ thì lỗi (không bao giờ ghép chuỗi từ input). */
export function assertGroupBy(
  by: unknown,
  allowed: readonly DebtGroupBy[] = DEBT_GROUP_BY,
): DebtGroupBy {
  if (!(allowed as readonly unknown[]).includes(by)) {
    throw new BadRequestException('Cách gộp công nợ không hợp lệ.');
  }
  return by as DebtGroupBy;
}

/** Cách gộp hợp lệ của một chiều: gộp theo tháng chỉ có ở phải thu. */
export const assertDirectionGroupBy = (
  direction: DebtDirection,
  by: unknown,
): DebtGroupBy =>
  assertGroupBy(
    by,
    direction === 'RECEIVABLE' ? DEBT_GROUP_BY : DEBT_SHARED_GROUP_BY,
  );

export const groupKeySql = (by: DebtGroupBy) =>
  GROUP_KEY_SQL[assertGroupBy(by)];
export const groupLabelSql = (by: DebtGroupBy) => GROUP_LABEL_SQL[by];

/** Bên của khoản nợ: khách, bảo hiểm (phải thu); NCC, hoa hồng (phải trả). Hằng cố định. */
export const DEBT_PARTIES = [
  'customer',
  'insurer',
  'supplier',
  'commission',
] as const;
export type DebtParty = (typeof DEBT_PARTIES)[number];

const PARTY_COND: Record<DebtParty, string> = {
  customer: `d.party_type = 'CUSTOMER'`,
  insurer: `d.party_type = 'INSURER'`,
  supplier: `d.party_type = 'SUPPLIER'`,
  commission: `d.party_type LIKE 'COMMISSION%'`,
};

/** Bên hợp lệ theo chiều công nợ. */
export const PARTIES_BY_DIRECTION: Record<DebtDirection, readonly DebtParty[]> =
  {
    RECEIVABLE: ['customer', 'insurer'],
    PAYABLE: ['supplier', 'commission'],
  };

/** Kiểm bên theo chiều trước khi ghép SQL; giá trị lạ thì lỗi. */
export function assertParty(
  direction: DebtDirection,
  party: unknown,
): DebtParty {
  if (
    !(PARTIES_BY_DIRECTION[direction] as readonly unknown[]).includes(party)
  ) {
    throw new BadRequestException('Bên công nợ không hợp lệ.');
  }
  return party as DebtParty;
}

export const partyCondSql = (p: DebtParty) => PARTY_COND[p];

/** Tổng của một biểu thức theo bên của dòng sổ nợ. */
export const partySum = (cond: string, expr: string) =>
  `COALESCE(SUM(CASE WHEN ${cond} THEN ${expr} ELSE 0 END), 0)::numeric`;

/**
 * Cột theo bên: tổng phát sinh (`<bên>_total`), đã thu/đã trả (`<bên>_paid`), còn nợ (`<bên>_balance`).
 * `paidExpr` là số đã thu/trả được tính của một dòng (`LEDGER_COUNTED_PAID_SQL`).
 */
export function partyAmountColumns(
  paidExpr: string,
): ReadonlyArray<[string, string]> {
  return DEBT_PARTIES.flatMap(
    (p): Array<[string, string]> => [
      [partySum(PARTY_COND[p], 'd.original_amount'), `${p}_total`],
      [partySum(PARTY_COND[p], paidExpr), `${p}_paid`],
      [partySum(PARTY_COND[p], 'd.balance_amount'), `${p}_balance`],
    ],
  );
}

/** Tuổi nợ lớn nhất của khoản còn nợ. */
export const MAX_AGING_SQL =
  'COALESCE(MAX(CASE WHEN d.balance_amount > 0 THEN CURRENT_DATE - d.due_base_date ELSE 0 END), 0)::int';

/** Danh sách không trùng, bỏ rỗng, nối bằng dấu phẩy (để tìm kiếm, lọc cột). */
export const distinctText = (sql: string) =>
  `COALESCE(STRING_AGG(DISTINCT NULLIF(TRIM(${sql}), ''), ', '), '')`;

/** Tên kèm mã khách hàng trong ngoặc đơn (để filter cột Khách hàng). */
export const CUSTOMER_FILTER_SQL = `CASE WHEN NULLIF(TRIM(cg.customer_code), '') IS NOT NULL THEN TRIM(COALESCE(cg.customer_name, '')) || ' (' || TRIM(cg.customer_code) || ')' ELSE NULLIF(TRIM(cg.customer_name), '') END`;

/** Biển số kèm số khung trong ngoặc đơn (để filter cột Xe). */
export const VEHICLE_FILTER_SQL = `CASE WHEN NULLIF(TRIM(cg.chassis_number), '') IS NOT NULL THEN COALESCE(${PLATE_SQL}, '') || ' (' || TRIM(cg.chassis_number) || ')' ELSE ${PLATE_SQL} END`;

export const VEHICLE_BRAND_SQL = `COALESCE(NULLIF(TRIM(cg.vehicle_brand_name), ''), NULLIF(TRIM(cg.vehicle_brand_code), ''))`;
export const VEHICLE_MODEL_SQL = `COALESCE(NULLIF(TRIM(cg.vehicle_model_name), ''), NULLIF(TRIM(cg.vehicle_model_code), ''))`;

/** Hãng xe kèm dòng xe trong ngoặc đơn (để filter cột Hãng / Dòng xe). */
export const VEHICLE_INFO_FILTER_SQL = `CASE WHEN ${VEHICLE_MODEL_SQL} IS NOT NULL THEN COALESCE(${VEHICLE_BRAND_SQL}, '') || ' (' || ${VEHICLE_MODEL_SQL} || ')' ELSE ${VEHICLE_BRAND_SQL} END`;
