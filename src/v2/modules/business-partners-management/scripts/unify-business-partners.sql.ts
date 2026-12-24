import {
  activePartnerSql,
  partnerByTaxCodeSql,
  partnerOfGarageCaseSql,
} from '../../posting-flow-finance/helpers/posting-partner.sql';
import {
  journalPartnerBackfillSql,
  STAMP_JOURNAL_PARTNER_LINES_SQL,
} from '../../journal-entries-finance/helpers/journal-partner-backfill.sql';

const PARTNERS = 'business_partners_management';
const SCOPES = 'business_partner_scopes_management';
const IMPORT_TAG = (source: string) =>
  `jsonb_build_object('createdFrom', 'GARAGE', 'importSource', '${source}')`;

export interface UnifyStep {
  key: string;
  label: string;
  sql: string;
}

/** Khách Garage (`garage_customers`) trùng MST với đối tác sẵn có: nối vào đối tác đó, không tạo bản trùng. */
const LINK_GARAGE_CUSTOMERS_BY_TAX = `
  UPDATE garage_customers g
     SET business_partner_id = b.id
    FROM ${PARTNERS} b
   WHERE g.is_deleted = false AND g.business_partner_id IS NULL
     AND NULLIF(TRIM(g.tax_code), '') IS NOT NULL
     AND b.is_deleted = false AND b.tax_code = TRIM(g.tax_code)`;

/** Khách Garage còn lại: tạo đối tác giữ mã khách (mã đã có ở danh mục gốc thì thêm hậu tố `-G`). */
const CREATE_PARTNERS_FOR_GARAGE_CUSTOMERS = `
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
           t.tax_code, t.phone, t.email, t.address, ${IMPORT_TAG('garage-customers')}
      FROM todo t
    RETURNING id
  )
  UPDATE garage_customers g
     SET business_partner_id = t.partner_id
    FROM todo t
   WHERE g.id = t.customer_id AND (SELECT count(*) FROM created) >= 0`;

/** Mọi đối tác đã nối khách Garage phải có dòng phân hệ Garage (mã phân hệ là mã khách). */
const SCOPES_FOR_GARAGE_CUSTOMERS = `
  INSERT INTO ${SCOPES} (partner_id, group_key, role, account_key, local_code)
  SELECT DISTINCT ON (g.business_partner_id) g.business_partner_id, 'GARAGE',
         CASE WHEN g.customer_type IN ('SUPPLIER', 'OUTSOURCE') THEN 'VENDOR' ELSE 'CUSTOMER' END,
         NULL, g.code
    FROM garage_customers g
   WHERE g.is_deleted = false AND g.business_partner_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM ${SCOPES} s
                      WHERE s.is_deleted = false AND s.group_key = 'GARAGE'
                        AND (s.partner_id = g.business_partner_id
                             OR (coalesce(s.account_key, '') = '' AND s.local_code = g.code)))
   ORDER BY g.business_partner_id, g.created_at`;

/**
 * Khách trên phiếu dịch vụ (tài khoản KGara + mã): mỗi khóa chưa có ở phân hệ Garage thành một đối tác.
 * Cùng mã ở hai tài khoản là hai khách, khi đó mã đối tác có tiền tố tài khoản.
 */
const PARTNERS_FOR_CASE_CUSTOMERS = `
  WITH keys AS (
    SELECT c.account_key, TRIM(c.customer_code) AS code,
           MAX(NULLIF(TRIM(c.customer_name), '')) AS name
      FROM cases_garage c
     WHERE c.is_deleted = false AND NULLIF(TRIM(c.customer_code), '') IS NOT NULL
       AND c.customer_id IS NULL
     GROUP BY 1, 2
  ), missing AS (
    SELECT k.*, gen_random_uuid() AS partner_id, count(*) OVER (PARTITION BY k.code) AS accounts
      FROM keys k
     WHERE NOT EXISTS (SELECT 1 FROM ${SCOPES} s
                        WHERE s.is_deleted = false AND s.group_key = 'GARAGE'
                          AND coalesce(s.account_key, '') = coalesce(k.account_key, '')
                          AND s.local_code = k.code)
  ), created AS (
    INSERT INTO ${PARTNERS} (id, code, name, partner_type, extra_data)
    SELECT m.partner_id,
           CASE WHEN m.accounts = 1
                 AND NOT EXISTS (SELECT 1 FROM ${PARTNERS} b WHERE b.is_deleted = false AND lower(b.code) = lower(m.code))
                THEN m.code ELSE coalesce(NULLIF(m.account_key, ''), 'GARAGE') || '-' || m.code END,
           coalesce(m.name, m.code), 'CUSTOMER', ${IMPORT_TAG('garage-cases')}
      FROM missing m
    RETURNING id
  )
  INSERT INTO ${SCOPES} (partner_id, group_key, role, account_key, local_code)
  SELECT m.partner_id, 'GARAGE', 'CUSTOMER', m.account_key, m.code
    FROM missing m
   WHERE (SELECT count(*) FROM created) >= 0`;

/** Nhà cung cấp có tên trong sổ công nợ Garage mà chưa có ở phân hệ Garage. */
const PARTNERS_FOR_DEBT_SUPPLIERS = `
  WITH keys AS (
    SELECT TRIM(d.party_code) AS code, MAX(TRIM(d.party_name)) AS name
      FROM debts_garage d
     WHERE d.is_deleted = false AND d.party_type = 'SUPPLIER' AND d.partner_id IS NULL
       AND NULLIF(TRIM(d.party_code), '') IS NOT NULL AND NULLIF(TRIM(d.party_name), '') IS NOT NULL
     GROUP BY 1
  ), missing AS (
    SELECT k.*, gen_random_uuid() AS partner_id
      FROM keys k
     WHERE NOT EXISTS (SELECT 1 FROM ${SCOPES} s
                        WHERE s.is_deleted = false AND s.group_key = 'GARAGE'
                          AND coalesce(s.account_key, '') = '' AND s.local_code = k.code)
  ), created AS (
    INSERT INTO ${PARTNERS} (id, code, name, partner_type, extra_data)
    SELECT m.partner_id,
           CASE WHEN EXISTS (SELECT 1 FROM ${PARTNERS} b WHERE b.is_deleted = false AND lower(b.code) = lower(m.code))
                THEN 'GARAGE-' || m.code ELSE m.code END,
           m.name, 'VENDOR', ${IMPORT_TAG('garage-debt-suppliers')}
      FROM missing m
    RETURNING id
  )
  INSERT INTO ${SCOPES} (partner_id, group_key, role, account_key, local_code)
  SELECT m.partner_id, 'GARAGE', 'VENDOR', NULL, m.code
    FROM missing m
   WHERE (SELECT count(*) FROM created) >= 0`;

/** Thứ tự bắt buộc: nối khách Garage trước, rồi khách trên phiếu, cuối cùng mới điền bút toán. */
export const UNIFY_STEPS: UnifyStep[] = [
  {
    key: 'garageCustomersByTax',
    label: 'Khách Garage nối vào đối tác sẵn có theo MST',
    sql: LINK_GARAGE_CUSTOMERS_BY_TAX,
  },
  {
    key: 'garageCustomersCreated',
    label: 'Khách Garage tạo đối tác mới',
    sql: CREATE_PARTNERS_FOR_GARAGE_CUSTOMERS,
  },
  {
    key: 'garageCustomerScopes',
    label: 'Dòng phân hệ Garage cho khách Garage',
    sql: SCOPES_FOR_GARAGE_CUSTOMERS,
  },
  {
    key: 'caseCustomers',
    label: 'Khách trên phiếu dịch vụ (tài khoản + mã) tạo đối tác',
    sql: PARTNERS_FOR_CASE_CUSTOMERS,
  },
  {
    key: 'debtSuppliers',
    label: 'Nhà cung cấp trong sổ công nợ Garage tạo đối tác',
    sql: PARTNERS_FOR_DEBT_SUPPLIERS,
  },
  {
    key: 'journalInvoice',
    label: 'Bút toán hóa đơn nhận đối tượng',
    sql: journalPartnerBackfillSql(
      ['INVOICE'],
      'finance_invoices i',
      partnerByTaxCodeSql(
        "CASE WHEN i.direction = 'IN' THEN i.seller_tax_code ELSE i.buyer_tax_code END",
      ),
    ),
  },
  {
    key: 'journalCashflow',
    label: 'Bút toán thu chi nhận đối tượng',
    sql: journalPartnerBackfillSql(
      ['BANK', 'CASH'],
      'cashflow_vouchers_management v',
      activePartnerSql('v.partner_id'),
    ),
  },
  {
    key: 'journalGoodsReceipt',
    label: 'Bút toán nhập kho nhận đối tượng',
    sql: journalPartnerBackfillSql(
      ['GOODS_RECEIPT'],
      'goods_receipts_garage v',
      activePartnerSql('v.supplier_id'),
    ),
  },
  {
    key: 'journalAcceptance',
    label: 'Bút toán nghiệm thu mua hàng nhận đối tượng',
    sql: journalPartnerBackfillSql(
      ['PURCHASE_ACCEPTANCE'],
      'proc_order_acceptances_garage a',
      activePartnerSql(
        '(SELECT o.supplier_id FROM proc_orders_garage o WHERE o.id = a.order_id)',
      ),
    ),
  },
  {
    key: 'journalGaragePayment',
    label: 'Bút toán chi theo đơn mua Garage nhận đối tượng',
    sql: journalPartnerBackfillSql(
      ['GARAGE_PAYMENT'],
      'cashflow_vouchers_garage v',
      activePartnerSql(
        'coalesce(v.partner_id, (SELECT o.supplier_id FROM proc_orders_garage o WHERE o.id = v.procurement_order_id))',
      ),
    ),
  },
  {
    key: 'journalServiceCase',
    label: 'Bút toán phiếu dịch vụ nhận đối tượng',
    sql: journalPartnerBackfillSql(
      ['SERVICE_CASE'],
      'cases_garage c',
      partnerOfGarageCaseSql('c'),
    ),
  },
  {
    key: 'journalLines',
    label: 'Dòng 131/331 ghi đối tượng của bút toán',
    sql: STAMP_JOURNAL_PARTNER_LINES_SQL,
  },
];
