/** Nhóm chi phí trên P&L garage, server suy ra từ `categoryKey` (xem `rules/cost-group.rules.ts`). */
export enum OpexCostGroup {
  OPEX = 'OPEX',
  COGS = 'COGS',
  COMMISSION = 'COMMISSION',
  FINANCIAL = 'FINANCIAL',
}

/**
 * Nguồn dòng opex. `KGARA_V1`: chiếu từ `kgara_operating_expenses` (V1 vẫn là nơi nhập trong giai đoạn kiểm thử,
 * lần V1 đổi tiếp theo ghi đè). `NATIVE`: tạo ở V2.
 */
export enum OpexSource {
  KGARA_V1 = 'KGARA_V1',
  NATIVE = 'NATIVE',
}

/** Chu kỳ lặp; hiện chỉ có hằng tháng. */
export enum OpexRecurrenceType {
  MONTHLY = 'monthly',
}
