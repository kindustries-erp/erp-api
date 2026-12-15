/**
 * Mảnh SQL dùng chung để đọc số cấn trừ dòng tiền ↔ hóa đơn từ sổ V2 `finance_netoff_allocations`.
 * Phân bổ còn hiệu lực = chưa bị đảo và không phải dòng đảo. Mọi nơi cần "đã cấn" dùng các hàm này,
 * không tự viết lại điều kiện.
 */

const ACTIVE = `a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
      AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL`;

/** Tổng đã cấn của một hóa đơn (biểu thức số). `invoiceRef` là cột/tham số id hóa đơn, vd. `i.id`. */
export const invoiceNettedSql = (invoiceRef: string): string =>
  `coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a
              WHERE ${ACTIVE} AND a.target_id = ${invoiceRef}), 0)`;

/** Tổng đã cấn của một dòng tiền (biểu thức số). `sourceRef` vd. `v.id`. */
export const sourceNettedSql = (sourceRef: string): string =>
  `coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a
              WHERE ${ACTIVE} AND a.source_id = ${sourceRef}), 0)`;

/** Điều kiện boolean: dòng tiền và hóa đơn đang có phân bổ còn hiệu lực với nhau. */
export const pairNettedSql = (sourceRef: string, invoiceRef: string): string =>
  `EXISTS (SELECT 1 FROM finance_netoff_allocations a
            WHERE ${ACTIVE} AND a.source_id = ${sourceRef} AND a.target_id = ${invoiceRef})`;

/** Điều kiện boolean: hóa đơn đã có bất kỳ phân bổ còn hiệu lực nào. */
export const invoiceHasNetoffSql = (invoiceRef: string): string =>
  `EXISTS (SELECT 1 FROM finance_netoff_allocations a
            WHERE ${ACTIVE} AND a.target_id = ${invoiceRef})`;
