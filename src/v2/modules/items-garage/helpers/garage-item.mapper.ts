import { normalizeVietnamese } from '@/v2/core/platform/base';
import { GarageItem } from '../entities/garage-item.entity';
import { CreateGarageItemDto } from '../dto/create-garage-item.dto';
import { GarageItemResponseDto } from '../dto/garage-item-response.dto';
import {
  resolveGarageItemAccounts,
  type GarageItemAccounts,
} from './garage-item-account.resolver';
import { normalizeItemCode } from './garage-item-code.helper';

/**
 * Chuyển entity sang response DTO. Hàm thuần, không gọi DB.
 * `group`: nhóm hàng của mã (nếu có) để tính tài khoản hiệu lực.
 */
export function toGarageItemResponse(
  entity: GarageItem,
  group?: (GarageItemAccounts & { isActive?: boolean }) | null,
): GarageItemResponseDto {
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    itemCode: entity.itemCode,
    itemName: entity.itemName,
    unit: entity.unit ?? undefined,
    itemType: entity.itemType ?? undefined,
    isOutsourced: entity.isOutsourced === true,
    isInvoiceOnly: entity.isInvoiceOnly === true,
    itemGroup: entity.itemGroup ?? null,
    unitPrice: toUnitPrice(entity.unitPrice),
    purchasePrice: toUnitPrice(entity.purchasePrice),
    inventoryAccountId: entity.inventoryAccountId ?? null,
    revenueAccountId: entity.revenueAccountId ?? null,
    cogsAccountId: entity.cogsAccountId ?? null,
    effectiveAccounts: resolveGarageItemAccounts(entity, group),
    source: entity.source,
    isActive: entity.isActive,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

/**
 * Chuyển dữ liệu DTO sang dạng ghi vào entity: chuẩn hóa mã, tự tính tên không dấu.
 * Bỏ các key `undefined` để cập nhật một phần không ghi đè giá trị cũ.
 */
export function toGarageItemEntityFields(
  dto: Partial<CreateGarageItemDto>,
): Partial<GarageItem> {
  const itemName = dto.itemName?.replace(/\s+/g, ' ').trim();
  return omitUndefined<Partial<GarageItem>>({
    itemCode:
      dto.itemCode === undefined ? undefined : normalizeItemCode(dto.itemCode),
    itemName,
    nameNormalized:
      itemName === undefined ? undefined : normalizeVietnamese(itemName),
    unit: dto.unit?.trim(),
    itemType: dto.itemType,
    isOutsourced: dto.isOutsourced,
    itemGroup:
      dto.itemGroup === undefined
        ? undefined
        : dto.itemGroup?.trim().toUpperCase() || null,
    unitPrice: toPriceField(dto.unitPrice),
    purchasePrice: toPriceField(dto.purchasePrice),
    // `null` xóa ghi đè (về theo nhóm hàng); bỏ trống thì giữ nguyên.
    inventoryAccountId:
      dto.inventoryAccountId === undefined
        ? undefined
        : dto.inventoryAccountId || null,
    revenueAccountId:
      dto.revenueAccountId === undefined
        ? undefined
        : dto.revenueAccountId || null,
    cogsAccountId:
      dto.cogsAccountId === undefined ? undefined : dto.cogsAccountId || null,
    isActive: dto.isActive,
  });
}

/** Giá từ DTO sang cột numeric: `undefined` giữ nguyên, `null` xóa giá. */
function toPriceField(
  value: number | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  return value === null ? null : value.toFixed(2);
}

/** Chuỗi numeric của Postgres sang số; trống hoặc không hợp lệ thì `null`. */
function toUnitPrice(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function omitUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}
