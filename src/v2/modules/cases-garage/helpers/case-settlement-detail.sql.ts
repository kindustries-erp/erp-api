import { NATIVE_SETTLEMENT_DETAIL_SQL } from './case-native-settlement.sql';
import { CASE_SETTLEMENT_LINES_SQL } from './case-voucher-lines.sql';

/** Một dòng cấn trừ kèm thông tin giao dịch ngân hàng hoặc sổ quỹ đã gắn. */
export interface CaseSettlementDetail {
  id: string;
  settlementType: 'RECEIPT' | 'PAYMENT';
  sourceChannel: string;
  paymentMethod: string;
  payerType: string;
  category: string | null;
  amount: number;
  /** `YYYY-MM-DD`. */
  transDate: string | null;
  partnerName: string | null;
  note: string | null;
  receiptNumber: string | null;
  bankTransactionId: string | null;
  cashflowVoucherId: string | null;
  referenceNumber: string | null;
  transactionSourceType: string | null;
  correspondentName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  cashBookName: string | null;
  createdAt: Date;
}

const SETTLEMENT_DETAIL_SQL = `
SELECT s.id, s.settlement_type AS "settlementType",
  CASE WHEN s.cashflow_management_id IS NULL THEN 'OFF_SYSTEM_MANUAL' ELSE 'ON_SYSTEM' END AS "sourceChannel",
  CASE WHEN s.payment_method IN ('Chuyển khoản', 'Chuyển khoản khác') THEN 'BANK_TRANSFER'
       WHEN s.payment_method IN ('Quẹt thẻ', 'Thẻ') THEN 'POS'
       WHEN COALESCE(s.payment_method, '') NOT IN ('', 'Tiền mặt') THEN 'OTHER'
       ELSE 'CASH' END AS "paymentMethod",
  s.payer_type AS "payerType", s.payment_content AS category, s.amount,
  s.trans_date::text AS "transDate", s.partner_name AS "partnerName", s.note,
  s.voucher_code AS "receiptNumber", s.cashflow_management_id AS "bankTransactionId",
  s.id AS "cashflowVoucherId", t.reference_number AS "referenceNumber",
  t.source_type AS "transactionSourceType", t.correspondent_name AS "correspondentName",
  b.bank_name AS "bankName", b.account_number AS "accountNumber", cb.name AS "cashBookName",
  s.created_at AS "createdAt"
FROM ${CASE_SETTLEMENT_LINES_SQL} s
JOIN cases_garage cg ON cg.id = s.case_id AND cg.origin <> 'NATIVE'
LEFT JOIN cashflow_vouchers_management t ON t.id = s.cashflow_management_id
LEFT JOIN finance_bank_accounts b ON b.id = t.bank_account_id
LEFT JOIN finance_cash_books cb ON cb.id = t.cash_book_id
WHERE s.case_id = $1
ORDER BY s.created_at DESC, s.id`;

interface SqlReader {
  query(sql: string, params: unknown[]): Promise<unknown>;
}

/**
 * Các khoản thu chi của một vụ việc, mới nhất trước: danh sách thu chi và sơ đồ chứng từ cùng đọc ở đây.
 * Phiếu KGara đọc phiếu thu chi V2; phiếu NATIVE chỉ có phân bổ trên sổ nợ V2.
 */
export async function readCaseSettlements(
  db: SqlReader,
  caseId: string,
): Promise<CaseSettlementDetail[]> {
  type Row = Omit<CaseSettlementDetail, 'amount'> & { amount: string };
  const [vouchers, native] = (await Promise.all([
    db.query(SETTLEMENT_DETAIL_SQL, [caseId]),
    db.query(NATIVE_SETTLEMENT_DETAIL_SQL, [caseId]),
  ])) as [Row[], Row[]];
  return [...vouchers, ...native].map((r) => ({
    ...r,
    amount: Number(r.amount) || 0,
  }));
}
