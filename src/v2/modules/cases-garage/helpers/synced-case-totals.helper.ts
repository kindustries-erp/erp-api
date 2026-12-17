import type { EntityManager } from 'typeorm';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import type { NativeQuote } from './case-native-quote.helper';
import { markOverrides } from './case-override.helper';
import { CASE_OVERRIDABLE_KEYS } from './case-override.keys';
import { computeNativeCaseAmounts } from './case-totals.helper';

/** Tiền header của phiếu KGara tính lại từ dòng khi dòng đổi trên v2. */
export const SYNCED_LINE_TOTAL_KEYS = [
  'totalAmountWithTax',
  'revenue',
  'cost',
  'profit',
] as const;

/**
 * KGara đã ngừng: dòng của phiếu đồng bộ sửa trên v2 thì tổng header tính theo dòng hiệu lực như phiếu
 * nhập tay, ghi vào cột hiệu lực và đánh dấu `overrides`. Nếu KGara bật lại, sync qua V1 không ghi đè các
 * số này. `paidAmount`/`outstandingAmount` do người gọi tính lại sau (theo tổng đã sửa đè).
 */
export async function recomputeSyncedCaseTotals(
  m: EntityManager,
  caseId: string,
): Promise<void> {
  const header = await m.findOne(CaseGarage, { where: { id: caseId } });
  if (!header || header.origin !== CaseOrigin.KGARA_SYNC) return;
  const lines = await m.find(CaseLineGarage, { where: { caseId } });
  const { totals } = computeNativeCaseAmounts(
    lines,
    header.status,
    header.paidAmount,
    header.quoteDetail as NativeQuote | null,
    header.customerPhone,
  );
  const fields: Record<string, unknown> = {};
  for (const key of SYNCED_LINE_TOTAL_KEYS) fields[key] = totals[key];
  const overrides = markOverrides(
    fields,
    header.sourceSnapshot,
    header.overrides,
    CASE_OVERRIDABLE_KEYS,
  );
  await m.update(CaseGarage, { id: caseId }, {
    ...fields,
    overrides,
  } as never);
}
