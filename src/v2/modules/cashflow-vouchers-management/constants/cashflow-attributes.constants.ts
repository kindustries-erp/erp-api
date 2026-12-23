export const CASHFLOW_CLASSIFICATIONS = [
  'OPERATING',
  'INVESTING',
  'FINANCING',
  'OTHER',
] as const;

export type CashflowClassification = (typeof CASHFLOW_CLASSIFICATIONS)[number];

export type CashflowDirection = 'IN' | 'OUT';

/** Mã chỉ tiêu B03-DN (phương pháp trực tiếp) của dòng thu / chi. */
export type B03Code =
  | '01'
  | '02'
  | '03'
  | '04'
  | '05'
  | '06'
  | '07'
  | '21'
  | '22'
  | '23'
  | '24'
  | '25'
  | '26'
  | '27'
  | '31'
  | '32'
  | '33'
  | '34'
  | '35'
  | '36';

interface PurposeDefinition {
  classification: CashflowClassification;
  /** Chỉ tiêu B03 theo chiều; thiếu chiều nào là mục đích không dùng cho chiều đó. */
  b03: Partial<Record<CashflowDirection, B03Code | null>>;
}

/**
 * Danh mục Mục đích dòng tiền V2 theo B03-DN. Người dùng chỉ chọn mục đích; nhóm (hoạt động KD /
 * đầu tư / tài chính) và chỉ tiêu B03 suy ra theo chiều thu chi. `null`: hợp lệ nhưng không lên B03.
 */
export const CASHFLOW_PURPOSE_CATALOG = {
  CUSTOMER_PAYMENT: { classification: 'OPERATING', b03: { IN: '01' } },
  INSURANCE_CLAIM: { classification: 'OPERATING', b03: { IN: '01' } },
  SUPPLIER_PAYMENT: { classification: 'OPERATING', b03: { OUT: '02' } },
  OPEX: { classification: 'OPERATING', b03: { OUT: '02' } },
  RENT: { classification: 'OPERATING', b03: { OUT: '02' } },
  SALARY: { classification: 'OPERATING', b03: { OUT: '03' } },
  SOCIAL_INSURANCE: { classification: 'OPERATING', b03: { OUT: '03' } },
  INTEREST_EXPENSE: { classification: 'OPERATING', b03: { OUT: '04' } },
  TAX_CIT: { classification: 'OPERATING', b03: { OUT: '05' } },
  TAX_VAT: { classification: 'OPERATING', b03: { OUT: '07' } },
  TAX_OTHER: { classification: 'OPERATING', b03: { OUT: '07' } },
  ADVANCE: { classification: 'OPERATING', b03: { IN: '06', OUT: '07' } },
  REFUND: { classification: 'OPERATING', b03: { IN: '06', OUT: '07' } },
  BANK_FEE: { classification: 'OPERATING', b03: { IN: '06', OUT: '07' } },
  OTHER: { classification: 'OPERATING', b03: { IN: '06', OUT: '07' } },
  ASSET_PURCHASE: { classification: 'INVESTING', b03: { OUT: '21' } },
  ASSET_DISPOSAL: { classification: 'INVESTING', b03: { IN: '22' } },
  LENDING: { classification: 'INVESTING', b03: { IN: '24', OUT: '23' } },
  INVESTMENT: { classification: 'INVESTING', b03: { IN: '26', OUT: '25' } },
  INTEREST_INCOME: { classification: 'INVESTING', b03: { IN: '27' } },
  CAPITAL: { classification: 'FINANCING', b03: { IN: '31', OUT: '32' } },
  LOAN: { classification: 'FINANCING', b03: { IN: '33', OUT: '34' } },
  DIVIDEND_PAID: { classification: 'FINANCING', b03: { OUT: '36' } },
  INTERNAL_TRANSFER: {
    classification: 'OTHER',
    b03: { IN: null, OUT: null },
  },
} as const satisfies Record<string, PurposeDefinition>;

export type CashflowPurpose = keyof typeof CASHFLOW_PURPOSE_CATALOG;

export const CASHFLOW_PURPOSES = Object.keys(
  CASHFLOW_PURPOSE_CATALOG,
) as CashflowPurpose[];

const definitionOf = (
  purpose: string | null | undefined,
): PurposeDefinition | undefined =>
  purpose
    ? (CASHFLOW_PURPOSE_CATALOG as Record<string, PurposeDefinition>)[purpose]
    : undefined;

/** Nhóm của mỗi mục đích (sinh từ catalog, giữ cho code cũ). */
export const CASHFLOW_PURPOSES_BY_CLASSIFICATION: Record<
  CashflowClassification,
  readonly CashflowPurpose[]
> = Object.fromEntries(
  CASHFLOW_CLASSIFICATIONS.map((c) => [
    c,
    CASHFLOW_PURPOSES.filter(
      (p) => CASHFLOW_PURPOSE_CATALOG[p].classification === c,
    ),
  ]),
) as unknown as Record<CashflowClassification, readonly CashflowPurpose[]>;

/** Nhóm suy ra từ mục đích; mục đích lạ hoặc trống thì null. */
export const classificationOf = (
  purpose: string | null | undefined,
): CashflowClassification | null =>
  definitionOf(purpose)?.classification ?? null;

/** Chỉ tiêu B03 của mục đích theo chiều; null khi không lên B03 hoặc sai chiều. */
export const b03CodeOf = (
  purpose: string | null | undefined,
  direction: CashflowDirection,
): B03Code | null => definitionOf(purpose)?.b03[direction] ?? null;

/** Mục đích dùng được cho chiều thu / chi. Trống luôn hợp lệ. */
export const isPurposeAllowedForDirection = (
  purpose: string | null | undefined,
  direction: CashflowDirection,
): boolean => {
  if (!purpose) return true;
  const def = definitionOf(purpose);
  return !!def && direction in def.b03;
};

export const isPurposeAllowed = (
  classification: CashflowClassification | null | undefined,
  purpose: CashflowPurpose | null | undefined,
): boolean => {
  if (!purpose) return true;
  if (!classification) return false;
  return CASHFLOW_PURPOSES_BY_CLASSIFICATION[classification].includes(purpose);
};
