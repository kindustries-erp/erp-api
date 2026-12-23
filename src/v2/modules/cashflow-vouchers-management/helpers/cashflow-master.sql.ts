import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';

/** Bảng danh mục theo nguồn dòng tiền. */
export const MASTER_TABLES: Record<
  CashflowManagementSourceType,
  { table: string; balanceTable: string; fk: string; columns: string }
> = {
  BANK: {
    table: 'finance_bank_accounts',
    balanceTable: 'finance_bank_account_balances',
    fk: 'bank_account_id',
    columns: `a.bank_code AS "bankCode", a.bank_name AS "bankName",
              a.account_number AS "accountNumber", a.account_name AS "accountName"`,
  },
  CASH: {
    table: 'finance_cash_books',
    balanceTable: 'finance_cash_book_balances',
    fk: 'cash_book_id',
    columns: `a.name AS "name"`,
  },
};

/**
 * Danh mục kèm số dư theo kỳ, tính từ `cashflow_vouchers_management` theo ngày giao dịch VN.
 * `$1` chi nhánh, `$2` từ ngày, `$3` đến ngày (date, có thể null).
 * Mốc số dư: có `$2` thì lấy kỳ gần nhất <= `$2`, không có thì kỳ sớm nhất (như V1).
 * Lần import gần nhất lấy từ lô chưa hoàn tác; `lastStatementDate` không tính dòng nhập tay.
 * Đầu kỳ = số dư mốc + phát sinh từ ngày mốc tới trước `$2`; trong kỳ = từ `$2` (hoặc ngày mốc) tới `$3`.
 */
export function masterBalancesSql(kind: CashflowManagementSourceType): string {
  const { table, balanceTable, fk, columns } = MASTER_TABLES[kind];
  return `
  WITH acc AS (
    SELECT a.* FROM ${table} a
     WHERE a.is_deleted = false AND ($1::uuid IS NULL OR a.branch_id = $1::uuid)
  ), base AS (
    SELECT DISTINCT ON (b.${fk}) b.${fk} AS id, b.opening_balance AS amount, b.period_date
      FROM ${balanceTable} b JOIN acc ON acc.id = b.${fk}
     WHERE b.is_deleted = false AND ($2::date IS NULL OR b.period_date <= $2::date)
     ORDER BY b.${fk},
              CASE WHEN $2::date IS NULL THEN b.period_date END ASC,
              b.period_date DESC
  ), flow AS (
    SELECT acc.id,
      COALESCE(SUM(m.credit_amount - m.debit_amount) FILTER (
        WHERE $2::date IS NOT NULL AND m.trans_date < $2::date
          AND (base.period_date IS NULL OR m.trans_date >= base.period_date)), 0) AS before,
      COALESCE(SUM(m.credit_amount) FILTER (WHERE during), 0) AS credit,
      COALESCE(SUM(m.debit_amount) FILTER (WHERE during), 0) AS debit,
      MAX(m.transacted_at) FILTER (WHERE m.source <> 'MANUAL') AS "lastStatementDate"
    FROM acc
    LEFT JOIN base ON base.id = acc.id
    LEFT JOIN LATERAL (
      SELECT v.*, (v.trans_date >= COALESCE($2::date, base.period_date, '-infinity'::date)
                   AND ($3::date IS NULL OR v.trans_date <= $3::date)) AS during
        FROM cashflow_vouchers_management v
       WHERE v.${fk} = acc.id AND v.is_deleted = false
    ) m ON true
    GROUP BY acc.id
  )
  SELECT a.id, a.branch_id AS "branchId", br.name AS "branchName",
         a.accounting_account_id AS "accountingAccountId", a.book_type AS "bookType", ${columns},
         a.currency, a.is_active AS "isActive", a.created_at AS "createdAt",
         to_char(base.period_date, 'YYYY-MM-DD') AS "periodDate",
         (COALESCE(base.amount, 0) + f.before)::float8 AS "openingBalance",
         f.credit::float8 AS "totalCredit",
         f.debit::float8 AS "totalDebit",
         (SELECT MAX(i.created_at) FROM finance_import_batches i
           WHERE i.${fk} = a.id AND i.rolled_back_at IS NULL) AS "lastUploadDate",
         f."lastStatementDate"
    FROM acc a
    JOIN flow f ON f.id = a.id
    LEFT JOIN base ON base.id = a.id
    LEFT JOIN branches_management br ON br.id = a.branch_id
   ORDER BY a.created_at DESC
  `;
}
