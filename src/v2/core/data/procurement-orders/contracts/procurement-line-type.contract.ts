/**
 * Loại dòng của đề nghị mua và đơn mua.
 * - GOODS: hàng nhập kho, nhận bằng phiếu nhập kho.
 * - SERVICE: dịch vụ, nhận bằng nghiệm thu trên đơn mua.
 * - EXPENSE: hàng mua về dùng ngay (vật tư, công cụ dụng cụ, văn phòng phẩm), không qua kho,
 *   nhận bằng xác nhận trên đơn mua (cùng đường với nghiệm thu) và ghi thẳng chi phí.
 */
export const PROCUREMENT_LINE_TYPES = ['GOODS', 'SERVICE', 'EXPENSE'] as const;
export type ProcurementLineType = (typeof PROCUREMENT_LINE_TYPES)[number];

export const isProcurementLineType = (
  value: unknown,
): value is ProcurementLineType =>
  PROCUREMENT_LINE_TYPES.includes(value as ProcurementLineType);

/**
 * Loại dòng của đơn mua: thêm hai loại tài sản, chỉ đơn mua chung dùng (họ khác chặn ở DTO và CHECK).
 * - ASSET: tài sản cố định hoặc công cụ dụng cụ, xác nhận đã nhận thì sinh thẻ tài sản.
 * - ASSET_COST: vận chuyển, lắp đặt, chạy thử; cộng vào giá gốc của các dòng ASSET cùng đơn.
 */
export const PROCUREMENT_ORDER_LINE_TYPES = [
  ...PROCUREMENT_LINE_TYPES,
  'ASSET',
  'ASSET_COST',
] as const;
export type ProcurementOrderLineType =
  (typeof PROCUREMENT_ORDER_LINE_TYPES)[number];

export const isProcurementOrderLineType = (
  value: unknown,
): value is ProcurementOrderLineType =>
  PROCUREMENT_ORDER_LINE_TYPES.includes(value as ProcurementOrderLineType);

/** Dòng đi qua kho: chỉ loại này mới nhận bằng phiếu nhập kho. */
export const isStockLineType = (value: unknown): boolean => value === 'GOODS';
