/** Ba tài khoản kế toán của hàng kho: hàng tồn kho, doanh thu, giá vốn. */
export const GARAGE_ITEM_ACCOUNT_KEYS = [
  'inventoryAccountId',
  'revenueAccountId',
  'cogsAccountId',
] as const;
export type GarageItemAccountKey = (typeof GARAGE_ITEM_ACCOUNT_KEYS)[number];

/** `ITEM`: ghi đè trên mã hàng; `GROUP`: theo nhóm hàng. */
export type GarageItemAccountSource = 'ITEM' | 'GROUP';

export type GarageItemAccounts = Partial<
  Record<GarageItemAccountKey, string | null>
>;

export interface EffectiveGarageItemAccounts {
  inventoryAccountId: string | null;
  revenueAccountId: string | null;
  cogsAccountId: string | null;
  /** Nguồn của từng tài khoản; null khi chưa cấu hình ở đâu. */
  sources: Record<GarageItemAccountKey, GarageItemAccountSource | null>;
}

/**
 * Tài khoản hiệu lực của một mã hàng: ghi đè trên mã hàng trước, nhóm hàng sau,
 * không có thì `null`. Nhóm đã ngừng dùng không còn cấp tài khoản. Hàm thuần.
 */
export function resolveGarageItemAccounts(
  item: GarageItemAccounts,
  group?: (GarageItemAccounts & { isActive?: boolean }) | null,
): EffectiveGarageItemAccounts {
  const usableGroup = group && group.isActive !== false ? group : null;
  const result: EffectiveGarageItemAccounts = {
    inventoryAccountId: null,
    revenueAccountId: null,
    cogsAccountId: null,
    sources: {
      inventoryAccountId: null,
      revenueAccountId: null,
      cogsAccountId: null,
    },
  };
  for (const key of GARAGE_ITEM_ACCOUNT_KEYS) {
    const own = item[key] ?? null;
    const inherited = usableGroup?.[key] ?? null;
    result[key] = own ?? inherited;
    result.sources[key] = own ? 'ITEM' : inherited ? 'GROUP' : null;
  }
  return result;
}
