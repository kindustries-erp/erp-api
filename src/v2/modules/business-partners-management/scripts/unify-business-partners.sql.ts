import {
  GARAGE_CUSTOMER_KEYS_SQL,
  LINK_GARAGE_CUSTOMER_STEPS,
  MAIN_ACCOUNT_KEY,
  type PartnerLinkStep,
} from '../../customers-garage/helpers/garage-customer-link.sql';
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

export type UnifyStep = PartnerLinkStep;

/**
 * Khách trên phiếu dịch vụ (tài khoản KGara + mã): mỗi khóa chưa có ở phân hệ Garage thành một đối tác.
 * Cùng mã ở hai tài khoản là hai khách, khi đó mã đối tác có tiền tố tài khoản.
 * Khóa của khách Garage đã nối danh mục thì không tạo thêm đối tác.
 * Khóa `MAIN` trùng mã một khách Garage mà khác tên thì bỏ qua, chờ người xem (danh sách xem tay của script).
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
       AND NOT EXISTS (SELECT 1 FROM ${GARAGE_CUSTOMER_KEYS_SQL} o
                        WHERE o.business_partner_id IS NOT NULL AND o.local_code = k.code
                          AND coalesce(o.account_key, '') = coalesce(k.account_key, ''))
       AND NOT (k.account_key = '${MAIN_ACCOUNT_KEY}'
                AND EXISTS (SELECT 1 FROM garage_customers g
                             WHERE g.is_deleted = false AND g.code = k.code))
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
       AND NOT EXISTS (SELECT 1 FROM garage_customers g
                        WHERE g.is_deleted = false AND g.code = k.code)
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

/** Bước 1: dựng danh mục. Nối khách Garage trước, rồi mới tới khách trên phiếu. */
export const PARTNER_STEPS: UnifyStep[] = [
  ...LINK_GARAGE_CUSTOMER_STEPS,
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
];

/** Bước 2: điền đối tượng cho bút toán, chạy sau khi danh mục đã đủ (kể cả đối tác tạo từ hóa đơn). */
export const JOURNAL_STEPS: UnifyStep[] = [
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

/** Toàn bộ câu lệnh theo thứ tự chạy. Đối tác từ hóa đơn được tạo giữa hai nhóm. */
export const UNIFY_STEPS: UnifyStep[] = [...PARTNER_STEPS, ...JOURNAL_STEPS];
