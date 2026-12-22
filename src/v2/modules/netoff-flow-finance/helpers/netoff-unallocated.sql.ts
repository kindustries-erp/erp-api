import type { InvoicePartnerDirection } from '@/common/utils/invoice-partner-key.util';

import { sourceNettedSql } from './netoff-ledger.sql';

/**
 * Tiền sao kê đã gắn đối tượng nhưng chưa cấn trừ hóa đơn nào, cộng theo MST của đối tác.
 * Dòng thu (credit > 0) ứng với khách hàng (hóa đơn OUT), dòng chi (debit > 0) ứng với NCC (hóa đơn IN).
 * Mỗi dòng đóng góp phần còn lại: GREATEST(tiền, 0) − tổng đã cấn trong sổ V2, không âm.
 *
 * Kết quả: một dòng cho mỗi MST (cột tax_code, unallocated). Không có tham số người dùng trong SQL.
 */
export const buildUnallocatedByTaxSql = (
  direction: InvoicePartnerDirection,
): string => {
  const amountFilter =
    direction === 'OUT' ? 't.credit_amount > 0' : 't.debit_amount > 0';
  return `
    SELECT p.tax_code AS tax_code,
           SUM(GREATEST(0, GREATEST(t.credit_amount, t.debit_amount)
                           - ${sourceNettedSql('t.id')})) AS unallocated
    FROM cashflow_vouchers_management t
    JOIN business_partners_management p ON p.id = t.partner_id AND p.is_deleted = false
    WHERE t.is_deleted = false
      AND p.tax_code IS NOT NULL
      AND ${amountFilter}
    GROUP BY p.tax_code
  `;
};
