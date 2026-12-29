import { BadRequestException, ConflictException } from '@nestjs/common';

export const ASSET_CLASSES = ['FIXED_ASSET', 'TOOL'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export interface AssetLineInput {
  lineType: string;
  qtyOrdered: number;
  assetClass?: AssetClass | null;
  assetCategoryId?: string | null;
}

/**
 * Dòng tài sản của đơn mua chung: ghi rõ TSCĐ hay CCDC, số lượng nguyên vì mỗi cái thành một thẻ.
 * Chi phí kèm theo phải đi cùng ít nhất một dòng tài sản. Loại dòng khác thì bỏ hai trường tài sản.
 */
export function normalizeAssetLines<T extends AssetLineInput>(lines: T[]): T[] {
  const hasAsset = lines.some((l) => l.lineType === 'ASSET');
  return lines.map((line, i) => {
    if (line.lineType === 'ASSET_COST' && !hasAsset) {
      throw new BadRequestException(
        `Dòng ${i + 1}: chi phí kèm theo phải đi cùng ít nhất một dòng tài sản`,
      );
    }
    if (line.lineType !== 'ASSET') {
      return { ...line, assetClass: null, assetCategoryId: null };
    }
    if (!line.assetClass) {
      throw new BadRequestException(
        `Dòng ${i + 1}: chọn tài sản cố định hoặc công cụ dụng cụ`,
      );
    }
    if (!Number.isInteger(line.qtyOrdered)) {
      throw new BadRequestException(
        `Dòng ${i + 1}: số lượng tài sản phải là số nguyên`,
      );
    }
    return { ...line, assetCategoryId: line.assetCategoryId ?? null };
  });
}

export interface AssetCostLine {
  id: string;
  lineType: string;
  amount: string | number | null;
}

/**
 * Giá gốc của từng dòng tài sản = tiền dòng + phần chi phí kèm theo chia theo tỷ trọng tiền dòng.
 * Dòng cuối nhận phần lẻ nên tổng luôn bằng tiền tài sản cộng chi phí. Mọi dòng giá 0 thì chia đều.
 */
export function assetLineCosts(lines: AssetCostLine[]): Map<string, number> {
  const cents = (v: string | number | null) => Math.round(Number(v ?? 0) * 100);
  const assets = lines.filter((l) => l.lineType === 'ASSET');
  const extra = lines
    .filter((l) => l.lineType === 'ASSET_COST')
    .reduce((sum, l) => sum + cents(l.amount), 0);
  const base = assets.reduce((sum, l) => sum + cents(l.amount), 0);
  let left = extra;
  return new Map(
    assets.map((line, i) => {
      const own = cents(line.amount);
      const weight = base > 0 ? own / base : 1 / assets.length;
      // Làm tròn đồng; dòng cuối nhận phần lẻ.
      const share =
        i === assets.length - 1
          ? left
          : Math.round((extra * weight) / 100) * 100;
      left -= share;
      return [line.id, (own + share) / 100];
    }),
  );
}

/** Giá gốc của một lần nhận: lần nhận đủ dòng lấy hết phần còn lại để tổng khớp từng đồng. */
export function receivedAssetAmount(input: {
  lineCost: number;
  qtyOrdered: number;
  qtyBefore: number;
  qty: number;
  amountBefore: number;
}): number {
  const { lineCost, qtyOrdered, qtyBefore, qty, amountBefore } = input;
  if (qtyBefore + qty >= qtyOrdered - 1e-9) {
    return Math.round((lineCost - amountBefore) * 100) / 100;
  }
  return Math.round((lineCost * qty) / qtyOrdered);
}

/** Đã chốt không có hóa đơn thì không gắn hóa đơn, và ngược lại: tránh một món nằm ở cả hai sổ. */
export function assertInvoiceStatusFits(
  invoiceStatus: 'PENDING' | 'NONE',
  supplierInvoiceId: string | null,
): void {
  if (invoiceStatus === 'NONE' && supplierInvoiceId) {
    throw new ConflictException(
      'Đơn đã gắn hóa đơn, không xác nhận nhận hàng không có hóa đơn được',
    );
  }
}

/** Ngày nhận chọn trên màn hình (giờ Việt Nam) thành mốc thời gian lưu; không nhận ngày trong tương lai. */
export function receivedAtOf(
  day: string | undefined,
  now: Date = new Date(),
): Date {
  if (!day) return now;
  const at = new Date(`${day.slice(0, 10)}T00:00:00+07:00`);
  if (Number.isNaN(at.getTime()) || at > now) {
    throw new BadRequestException('Ngày nhận không được sau hôm nay');
  }
  return at;
}
