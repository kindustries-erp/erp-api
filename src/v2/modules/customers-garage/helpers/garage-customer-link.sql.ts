/**
 * SQL nối khách Garage về danh mục đối tác gốc theo lô, dùng cho script (nhập file, chuyển dữ liệu cũ).
 * Luồng từng khách khi lưu trên màn hình: `ensurePartnerForGarageCustomer`. Hai bên phải cùng quy tắc.
 */
const PARTNERS = 'business_partners_management';
const SCOPES = 'business_partner_scopes_management';

/** Tài khoản KGara chính; khách nhập từ file đối tác lấy mã của tài khoản này. */
export const MAIN_ACCOUNT_KEY = 'MAIN';

export interface PartnerLinkStep {
  key: string;
  label: string;
  sql: string;
}

/** Tên để so khớp: bỏ khoảng trắng thừa, không phân biệt hoa thường. */
export const normalizedNameSql = (sql: string): string =>
  `lower(regexp_replace(trim(coalesce(${sql}, '')), '\\s+', ' ', 'g'))`;

/** Tài khoản KGara gốc lưu trên khách, `NULL` khi khách không có. */
const STORED_ACCOUNT = `NULLIF(TRIM(g.extra_data->>'kgaraAccountKey'), '')`;
const STORED_CODE = `NULLIF(TRIM(g.extra_data->>'kgaraCode'), '')`;

/** Phiếu `MAIN` dùng đúng mã của khách. */
const MAIN_CASE_OF_CUSTOMER = `SELECT 1 FROM cases_garage c
  WHERE c.is_deleted = false AND c.customer_id IS NULL
    AND c.account_key = '${MAIN_ACCOUNT_KEY}' AND TRIM(c.customer_code) = g.code`;

/**
 * Khóa của khách trong phân hệ Garage (`account_key`, `local_code`), cũng là khóa khách trên phiếu:
 * 1. có lưu tài khoản và mã KGara gốc thì dùng đúng cặp đó;
 * 2. không lưu mà trùng cả mã và tên với khách trên phiếu `MAIN` thì là khách đó;
 * 3. còn lại không có tài khoản, mã là mã khách.
 */
export const GARAGE_CUSTOMER_KEYS_SQL = `(
  SELECT g.id AS customer_id, g.business_partner_id, g.customer_type, g.created_at,
         CASE WHEN ${STORED_ACCOUNT} IS NOT NULL AND ${STORED_CODE} IS NOT NULL THEN ${STORED_ACCOUNT}
              WHEN EXISTS (${MAIN_CASE_OF_CUSTOMER}
                AND ${normalizedNameSql('c.customer_name')} = ${normalizedNameSql('g.name')})
              THEN '${MAIN_ACCOUNT_KEY}' END AS account_key,
         CASE WHEN ${STORED_ACCOUNT} IS NOT NULL AND ${STORED_CODE} IS NOT NULL THEN ${STORED_CODE}
              ELSE g.code END AS local_code
    FROM garage_customers g
   WHERE g.is_deleted = false)`;

/** Khách không lưu tài khoản gốc, trùng mã `MAIN` nhưng không phiếu nào trùng tên: phải xem tay. */
export const GARAGE_CUSTOMERS_TO_REVIEW_SQL = `
  SELECT g.id AS customer_id, g.code, g.name AS customer_name,
         (SELECT string_agg(DISTINCT TRIM(c.customer_name), ' | ') FROM cases_garage c
           WHERE c.is_deleted = false AND c.customer_id IS NULL
             AND c.account_key = '${MAIN_ACCOUNT_KEY}' AND TRIM(c.customer_code) = g.code) AS case_names
    FROM garage_customers g
   WHERE g.is_deleted = false AND ${STORED_ACCOUNT} IS NULL
     AND EXISTS (${MAIN_CASE_OF_CUSTOMER})
     AND NOT EXISTS (${MAIN_CASE_OF_CUSTOMER}
       AND ${normalizedNameSql('c.customer_name')} = ${normalizedNameSql('g.name')})`;

/** Khóa đã có đối tác giữ (đối tác tạo từ phiếu trước đó): nối khách vào chính đối tác đó. */
const LINK_BY_KEY = `
  UPDATE garage_customers g
     SET business_partner_id = s.partner_id
    FROM ${GARAGE_CUSTOMER_KEYS_SQL} k
    JOIN ${SCOPES} s ON s.is_deleted = false AND s.group_key = 'GARAGE'
     AND coalesce(s.account_key, '') = coalesce(k.account_key, '') AND s.local_code = k.local_code
    JOIN ${PARTNERS} b ON b.id = s.partner_id AND b.is_deleted = false
   WHERE g.id = k.customer_id AND g.business_partner_id IS NULL`;

/** Khách trùng MST với đối tác sẵn có: nối vào đối tác đó, không tạo bản trùng. */
const LINK_BY_TAX = `
  UPDATE garage_customers g
     SET business_partner_id = b.id
    FROM ${PARTNERS} b
   WHERE g.is_deleted = false AND g.business_partner_id IS NULL
     AND NULLIF(TRIM(g.tax_code), '') IS NOT NULL
     AND b.is_deleted = false AND b.tax_code = TRIM(g.tax_code)`;

/** Khách còn lại: tạo đối tác giữ mã khách (mã đã có ở danh mục gốc thì thêm hậu tố `-G`). */
const CREATE_PARTNERS = `
  WITH todo AS (
    SELECT g.id AS customer_id, gen_random_uuid() AS partner_id, g.code, g.name, g.customer_type,
           NULLIF(TRIM(g.tax_code), '') AS tax_code, g.phone, g.email, g.address
      FROM garage_customers g
     WHERE g.is_deleted = false AND g.business_partner_id IS NULL
  ), created AS (
    INSERT INTO ${PARTNERS} (id, code, name, partner_type, tax_code, phone, email, address, extra_data)
    SELECT t.partner_id,
           CASE WHEN EXISTS (SELECT 1 FROM ${PARTNERS} b WHERE b.is_deleted = false AND lower(b.code) = lower(t.code))
                THEN t.code || '-G' ELSE t.code END,
           t.name,
           CASE WHEN t.customer_type IN ('SUPPLIER', 'OUTSOURCE') THEN 'VENDOR' ELSE 'CUSTOMER' END,
           t.tax_code, t.phone, t.email, t.address,
           jsonb_build_object('createdFrom', 'GARAGE', 'importSource', 'garage-customers')
      FROM todo t
    RETURNING id
  )
  UPDATE garage_customers g
     SET business_partner_id = t.partner_id
    FROM todo t
   WHERE g.id = t.customer_id AND (SELECT count(*) FROM created) >= 0`;

/** Dòng phân hệ ghi thiếu tài khoản trước đây: điền lại đúng khóa của khách. */
const FIX_SCOPE_KEYS = `
  UPDATE ${SCOPES} s
     SET account_key = k.account_key, local_code = k.local_code
    FROM ${GARAGE_CUSTOMER_KEYS_SQL} k
   WHERE s.is_deleted = false AND s.group_key = 'GARAGE' AND s.partner_id = k.business_partner_id
     AND s.account_key IS NULL AND k.account_key IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM ${SCOPES} o
                      WHERE o.is_deleted = false AND o.group_key = 'GARAGE'
                        AND o.account_key = k.account_key AND o.local_code = k.local_code)`;

/** Đối tác đã nối khách Garage phải có dòng phân hệ Garage mang khóa của khách. */
const CREATE_SCOPES = `
  INSERT INTO ${SCOPES} (partner_id, group_key, role, account_key, local_code)
  SELECT DISTINCT ON (k.business_partner_id) k.business_partner_id, 'GARAGE',
         CASE WHEN k.customer_type IN ('SUPPLIER', 'OUTSOURCE') THEN 'VENDOR' ELSE 'CUSTOMER' END,
         k.account_key, k.local_code
    FROM ${GARAGE_CUSTOMER_KEYS_SQL} k
   WHERE k.business_partner_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM ${SCOPES} s
                      WHERE s.is_deleted = false AND s.group_key = 'GARAGE'
                        AND (s.partner_id = k.business_partner_id
                             OR (coalesce(s.account_key, '') = coalesce(k.account_key, '')
                                 AND s.local_code = k.local_code)))
   ORDER BY k.business_partner_id, k.created_at`;

/** Thứ tự bắt buộc. Chạy lại an toàn: bước nào cũng bỏ qua dòng đã xử lý. */
export const LINK_GARAGE_CUSTOMER_STEPS: PartnerLinkStep[] = [
  {
    key: 'garageCustomersByKey',
    label: 'Khách Garage nối vào đối tác đang giữ khóa tài khoản + mã',
    sql: LINK_BY_KEY,
  },
  {
    key: 'garageCustomersByTax',
    label: 'Khách Garage nối vào đối tác sẵn có theo MST',
    sql: LINK_BY_TAX,
  },
  {
    key: 'garageCustomersCreated',
    label: 'Khách Garage tạo đối tác mới',
    sql: CREATE_PARTNERS,
  },
  {
    key: 'garageScopeKeysFixed',
    label: 'Dòng phân hệ Garage điền lại tài khoản gốc',
    sql: FIX_SCOPE_KEYS,
  },
  {
    key: 'garageCustomerScopes',
    label: 'Dòng phân hệ Garage cho khách Garage',
    sql: CREATE_SCOPES,
  },
];
