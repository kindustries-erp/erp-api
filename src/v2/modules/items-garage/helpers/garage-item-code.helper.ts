import {
  codeCandidates as coreCodeCandidates,
  itemTypeOfCode as coreItemTypeOfCode,
  toItemType,
  withTypePrefix as coreWithTypePrefix,
} from '@/v2/core/data/items';

export {
  formatSequenceCode,
  normalizeItemCode,
  sequencePattern,
} from '@/v2/core/data/items';

/** Nhóm hàng và tiền tố mã của garage. Giá trị nhóm cũng là tiền tố. */
export const GARAGE_ITEM_TYPES = [
  'VF', // phụ tùng VinFast
  'PT', // phụ tùng khác
  'VT', // vật tư tiêu hao
  'DV', // dịch vụ, thuê ngoài
  'CK', // chiết khấu
  'CCDC', // công cụ dụng cụ
  'HC', // hành chính, văn phòng phẩm
] as const;
export type GarageItemType = (typeof GARAGE_ITEM_TYPES)[number];

export const DEFAULT_GARAGE_ITEM_TYPE: GarageItemType = 'PT';

/** Phụ tùng nối tiếp dãy `HH-xxxxxx` đang dùng từ KGara, không sinh dãy `PT-` riêng. */
export const GARAGE_SEQUENCE_PREFIXES: Partial<Record<GarageItemType, string>> =
  { PT: 'HH' };

/** Loại hàng được đánh dấu gia công ngoài (GCN). */
export const GARAGE_SERVICE_ITEM_TYPE: GarageItemType = 'DV';

/** Cấu hình nhóm hàng truyền cho lõi `items-core`. */
export const GARAGE_ITEM_KIT = {
  types: GARAGE_ITEM_TYPES,
  defaultType: DEFAULT_GARAGE_ITEM_TYPE,
};

export function toGarageItemType(value: unknown): GarageItemType {
  return toItemType(value, GARAGE_ITEM_TYPES, DEFAULT_GARAGE_ITEM_TYPE);
}

/** Nhóm hàng suy từ tiền tố của mã; mã không có tiền tố chuẩn thì trả `null`. */
export function itemTypeOfCode(code: string): GarageItemType | null {
  return coreItemTypeOfCode(code, GARAGE_ITEM_TYPES);
}

/** Gắn tiền tố nhóm cho mã gốc trên chứng từ; mã đã có tiền tố chuẩn thì giữ nguyên. */
export function withTypePrefix(rawCode: string, type: GarageItemType): string {
  return coreWithTypePrefix(rawCode, type, GARAGE_ITEM_TYPES);
}

/** Các mã có thể đã lưu cho một mã gốc: chính nó và bản có từng tiền tố. */
export function codeCandidates(rawCode: string | null | undefined): string[] {
  return coreCodeCandidates(rawCode, GARAGE_ITEM_TYPES);
}

/**
 * Loại dòng mua mặc định theo nhóm hàng: phụ tùng nhập kho, dịch vụ nghiệm thu, còn vật tư,
 * công cụ dụng cụ và hành chính là mua về dùng ngay. Người lập đơn đổi được trên từng dòng.
 */
export function defaultProcurementLineTypeOf(
  type: GarageItemType | null,
): 'GOODS' | 'SERVICE' | 'EXPENSE' {
  if (type === 'DV') return 'SERVICE';
  if (type === 'VT' || type === 'CCDC' || type === 'HC') return 'EXPENSE';
  return 'GOODS';
}
