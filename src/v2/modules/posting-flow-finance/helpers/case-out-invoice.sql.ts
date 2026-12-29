import { NETOFF_BLOCKED_TAX_STATUSES } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

/** Phiếu dịch vụ (`c`) có hóa đơn bán hiệu lực (`inv`, liên kết `k`) thỏa điều kiện thêm. */
export const activeInvoiceSql = (extra = ''): string => `EXISTS (
    SELECT 1 FROM case_invoice_links_garage k
      JOIN finance_invoices inv ON inv.id = k.invoice_id
     WHERE k.case_id = c.id AND k.link_type = 'OUT' AND inv.is_deleted = false
       AND coalesce(inv.tax_invoice_status, 0) <> ALL(ARRAY[${NETOFF_BLOCKED_TAX_STATUSES.join(', ')}]::int[])${extra ? ` ${extra}` : ''})`;

/**
 * Phiếu dịch vụ (`c`) còn hóa đơn bán ra hiệu lực hay không. Hóa đơn đã xóa, bị hủy hoặc bị thay thế
 * không tính, cùng quy tắc với nguồn hạch toán hóa đơn.
 */
export const ACTIVE_CASE_INVOICE_SQL = activeInvoiceSql();
