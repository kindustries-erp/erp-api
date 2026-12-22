import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  LOCK_MATCH_INVOICES_SQL,
  MATCHES_OF_INVOICES_SQL,
} from './invoice-adjustment-match.sql';

interface MatchedAmounts {
  totalAmount?: number | string | null;
  taxInvoiceStatus?: number | null;
}

/** Sửa tổng tiền hoặc trạng thái thuế làm đổi giá trị của hóa đơn gốc đã ghép. */
export const changesMatchedValue = (
  current: MatchedAmounts,
  next: MatchedAmounts,
): boolean =>
  (['totalAmount', 'taxInvoiceStatus'] as const).some(
    (key) =>
      next[key] !== undefined && Number(next[key]) !== Number(current[key]),
  );

/** Hóa đơn đang ghép điều chỉnh thì phải bỏ ghép trước khi sửa tay số tiền, trạng thái hoặc xóa. */
export async function assertNotMatched(
  manager: EntityManager,
  invoiceId: string,
): Promise<void> {
  await manager.query(LOCK_MATCH_INVOICES_SQL, [[invoiceId]]);
  const matches: unknown[] = await manager.query(MATCHES_OF_INVOICES_SQL, [
    [invoiceId],
  ]);
  if (matches.length)
    throw new BadRequestException(
      'Hóa đơn đang ghép điều chỉnh, hãy bỏ ghép trước khi đổi số tiền, trạng thái hoặc xóa',
    );
}
