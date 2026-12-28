import type { EntityManager } from 'typeorm';
import { lockDocumentSeries } from '@/common/numbering/document-numbering';
import type { CashflowVoucherType } from '@/v2/core/data/cashflow-vouchers';

const SERIES: Record<CashflowVoucherType, string> = {
  RECEIPT: 'PT-GARA',
  PAYMENT: 'PC-GARA',
};

/**
 * Khóa dãy số phiếu thu, phiếu chi tới hết transaction. Lệnh nào khóa công nợ hoặc tạo nhiều phiếu
 * thì gọi hàm này trước tiên; làm ngược lại có thể khóa chéo với lệnh tạo phiếu khác.
 */
export function lockGarageVoucherSeries(
  manager: Pick<EntityManager, 'query'>,
  types: readonly CashflowVoucherType[],
): Promise<void> {
  return lockDocumentSeries(
    manager,
    types.map((type) => SERIES[type]),
  );
}

/** Tiền tố mã phiếu: PT-GARA (thu), PC-GARA (chi), theo quy tắc V1. */
export function voucherCodePrefix(
  type: CashflowVoucherType,
  transDate: string,
): string {
  const yymmdd = transDate.slice(0, 10).replace(/-/g, '').slice(2);
  return `${SERIES[type]}-${yymmdd}`;
}

/** `PT-GARA-261117-001`: số thứ tự 3 chữ số, vượt 999 thì dài thêm. */
export function formatVoucherCode(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(3, '0')}`;
}
