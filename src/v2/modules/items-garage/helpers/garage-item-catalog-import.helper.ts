import { normalizeVietnamese } from '@/v2/core/platform/base';
import type { GarageItemRawData } from '../entities/garage-item.entity';
import {
  type GarageItemType,
  itemTypeOfCode,
  normalizeItemCode,
} from './garage-item-code.helper';

/** Một dòng sheet `SanPham` của file nạp danh mục (giá trị thô đọc từ Excel). */
export interface GarageCatalogSourceRow {
  code: unknown;
  name: unknown;
  unit?: unknown;
  typeCode?: unknown;
  groupCode?: unknown;
  vehicleBrand?: unknown;
  note?: unknown;
  purchasePrice?: unknown;
  salePrice?: unknown;
  extendData?: unknown;
}

/** Bản ghi sẵn sàng ghi vào `items_garage`. */
export interface GarageCatalogRecord {
  itemCode: string;
  itemName: string;
  nameNormalized: string;
  unit: string | null;
  itemType: GarageItemType;
  itemGroup: string | null;
  /** Đơn giá bán (GiaBan1, làm tròn 2 số lẻ); trống hoặc âm thì null. */
  unitPrice: number | null;
  /** Giá mua (GiaNhap, làm tròn 2 số lẻ); trống hoặc âm thì null. */
  purchasePrice: number | null;
  rawData: GarageItemRawData | null;
}

export interface GarageCatalogParseResult {
  records: GarageCatalogRecord[];
  errors: string[];
}

const NAME_MAX = 255;
const UNIT_MAX = 50;
const GROUP_MAX = 32;
/** Nhóm vật tư tiêu hao: hàng thuộc nhóm này là loại VT. */
const CONSUMABLE_GROUP = 'VTTH-SCC';

/** Chuỗi từ ô Excel: chỉ nhận chuỗi/số/boolean; kiểu khác coi như trống. */
export const cellText = (value: unknown): string =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean'
    ? String(value).trim()
    : '';

const text = cellText;

const numberOrUndefined = (value: unknown): number | undefined => {
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : undefined;
  const raw = text(value);
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Loại hàng: tiền tố chuẩn của mã thắng (giữ nhất quán với cách hệ thống sinh và suy loại),
 * sau đó tới loại trong file: DV → DV; nhóm vật tư tiêu hao → VT; còn lại → PT.
 */
export function resolveCatalogItemType(
  itemCode: string,
  sourceType: string,
  itemGroup: string | null,
): GarageItemType {
  const fromCode = itemTypeOfCode(itemCode);
  if (fromCode) return fromCode;
  if (sourceType.toUpperCase() === 'DV') return 'DV';
  if (itemGroup === CONSUMABLE_GROUP) return 'VT';
  return 'PT';
}

/** Đọc `{"mergedMaSo": [...]}` từ cột ExtendData; rỗng hoặc sai định dạng thì trả mảng rỗng. */
export function parseMergedCodes(extendData: unknown): string[] {
  const raw = text(extendData);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { mergedMaSo?: unknown };
    if (!Array.isArray(parsed?.mergedMaSo)) return [];
    return parsed.mergedMaSo
      .map((c) => normalizeItemCode(text(c)))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Giá từ file (GiaBan1, GiaNhap): số không âm, làm tròn 2 số lẻ; còn lại null. */
export function catalogUnitPrice(price: unknown): number | null {
  const n = numberOrUndefined(price);
  if (n === undefined || n < 0) return null;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Gom dữ liệu gốc; không có trường nào thì trả null. */
export function buildCatalogRawData(
  row: GarageCatalogSourceRow,
): GarageItemRawData | null {
  const data: GarageItemRawData = {};
  const merged = parseMergedCodes(row.extendData);
  if (merged.length) data.mergedCodes = merged;
  const purchasePrice = numberOrUndefined(row.purchasePrice);
  if (purchasePrice !== undefined) data.purchasePrice = purchasePrice;
  const salePrice = numberOrUndefined(row.salePrice);
  if (salePrice !== undefined) data.salePrice = salePrice;
  const vehicleBrand = text(row.vehicleBrand);
  if (vehicleBrand) data.vehicleBrand = vehicleBrand;
  const note = text(row.note);
  if (note) data.note = note;
  return Object.keys(data).length ? data : null;
}

/**
 * Chuyển các dòng file nạp danh mục thành bản ghi `items_garage`.
 * Báo lỗi theo số dòng Excel (dòng 1 là tiêu đề) cho mã trống, tên trống, trùng mã, vượt độ dài cột.
 */
export function parseGarageCatalogRows(
  rows: GarageCatalogSourceRow[],
  firstRowNumber = 2,
): GarageCatalogParseResult {
  const records: GarageCatalogRecord[] = [];
  const errors: string[] = [];
  const seen = new Map<string, number>();

  rows.forEach((row, index) => {
    const line = firstRowNumber + index;
    const itemCode = normalizeItemCode(text(row.code));
    const itemName = text(row.name).replace(/\s+/g, ' ');
    const unit = text(row.unit) || null;
    const itemGroup = text(row.groupCode).toUpperCase() || null;

    if (!itemCode) return void errors.push(`Dòng ${line}: thiếu MaSo`);
    if (!itemName)
      return void errors.push(`Dòng ${line} (${itemCode}): thiếu TenSanPham`);
    const dup = seen.get(itemCode);
    if (dup !== undefined)
      return void errors.push(
        `Dòng ${line} (${itemCode}): trùng mã với dòng ${dup}`,
      );
    if (itemName.length > NAME_MAX)
      return void errors.push(
        `Dòng ${line} (${itemCode}): TenSanPham dài hơn ${NAME_MAX} ký tự`,
      );
    if (unit && unit.length > UNIT_MAX)
      return void errors.push(
        `Dòng ${line} (${itemCode}): ĐVT dài hơn ${UNIT_MAX} ký tự`,
      );
    if (itemGroup && itemGroup.length > GROUP_MAX)
      return void errors.push(
        `Dòng ${line} (${itemCode}): MaSoNhomSanPham dài hơn ${GROUP_MAX} ký tự`,
      );
    seen.set(itemCode, line);

    records.push({
      itemCode,
      itemName,
      nameNormalized: normalizeVietnamese(itemName).slice(0, NAME_MAX),
      unit,
      itemType: resolveCatalogItemType(itemCode, text(row.typeCode), itemGroup),
      itemGroup,
      unitPrice: catalogUnitPrice(row.salePrice),
      purchasePrice: catalogUnitPrice(row.purchasePrice),
      rawData: buildCatalogRawData(row),
    });
  });

  return { records, errors };
}
