import type { ReconCompareEntry } from '@/v2/core/engines/reconciliation';

import type { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import type { ReconStoredChange } from './reconciliation-finance.types';

/** "C26TGA-2335 · còn 275.171" → "C26TGA-2335": phần còn lại đổi theo từng lần ghi, không thuộc mã. */
const codeOnly = (linkCode: string | null) =>
  linkCode?.split(' · còn ')[0] ?? null;

/**
 * Thay đổi đã ghi của một lô. Lô hoàn tác đã lưu đảo chiều sẵn (`before` là giá trị bị gỡ);
 * lô ghi thì giá trị ngay trước là `current`, vì `before` là lúc mở trang.
 */
export function toFinanceCompareEntries(
  batch: Pick<ReconciliationBatchFinance, 'kind' | 'changes'>,
): ReconCompareEntry[] {
  const reverted = batch.kind === 'REVERT';
  return (batch.changes as (ReconStoredChange & { applied?: boolean })[])
    .filter((c) => c.applied === true)
    .map((c) => ({
      key: `${c.entityId}|${c.linkId ?? ''}|${c.field ?? ''}`,
      entityCode: c.entityCode,
      linkCode: codeOnly(c.linkCode),
      field: c.field,
      money: c.kind !== 'FIELD',
      before: reverted ? c.before : c.current,
      beforeLabel: reverted ? c.beforeLabel : c.currentLabel,
      after: c.after,
      afterLabel: c.afterLabel,
    }));
}
