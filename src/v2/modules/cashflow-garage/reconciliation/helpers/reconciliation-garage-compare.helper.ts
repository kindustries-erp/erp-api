import type { ReconCompareEntry } from '@/v2/core/engines/reconciliation';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';

/** Cột trong bảng so sánh: phiếu thu chi, mã dòng tiền của phiếu, hóa đơn cấn vào khoản nợ. */
type CompareField = 'voucher' | 'managementCode' | 'invoice';

/** Hóa đơn chỉ liên kết với phiếu, không cấn vào khoản nợ nào nên không có số tiền. */
const LINKED = 'LINKED';

interface EntryInput {
  key: string;
  linkCode: string | null;
  money?: boolean;
  before: string | null;
  after: string | null;
}

const entry = (
  change: ReconciliationGarageChange,
  field: CompareField,
  input: EntryInput,
): ReconCompareEntry => ({
  key: `${change.groupId}|${field}|${input.key}`,
  entityCode: change.caseCode,
  linkCode: input.linkCode,
  field,
  money: input.money ?? false,
  before: input.before,
  after: input.after,
  beforeLabel: null,
  afterLabel: null,
});

function createdVoucher(c: ReconciliationGarageChange): ReconCompareEntry[] {
  if (!c.voucherId || !c.draft) return [];
  const voucher = entry(c, 'voucher', {
    key: c.voucherId,
    linkCode: c.voucherCode ?? c.draft.paymentContent,
    money: true,
    before: null,
    after: String(c.draft.amount),
  });
  if (!c.managementId) return [voucher];
  return [
    voucher,
    entry(c, 'managementCode', {
      key: c.voucherId,
      linkCode: voucher.linkCode,
      before: null,
      after: c.draft.managementCode ?? null,
    }),
  ];
}

/** Đổi hóa đơn là gỡ hóa đơn cũ và gắn hóa đơn mới: mỗi hóa đơn một dòng, so theo số tiền cấn. */
function invoiceEntries(c: ReconciliationGarageChange): ReconCompareEntry[] {
  const out: ReconCompareEntry[] = [];
  const add = (
    debtId: string | null | undefined,
    invoiceId: string | null | undefined,
    code: string | null,
    amount: number | null,
    side: 'before' | 'after',
  ) => {
    if (!invoiceId) return;
    const value = amount === null ? LINKED : String(amount);
    out.push(
      entry(c, 'invoice', {
        key: `${debtId ?? ''}:${invoiceId}`,
        linkCode: code,
        money: amount !== null,
        before: side === 'before' ? value : null,
        after: side === 'after' ? value : null,
      }),
    );
  };
  const previous = c.previous;
  if (previous) {
    const amounts = previous.allocations ?? [];
    add(
      previous.debtId,
      previous.invoiceId,
      c.current ?? c.before,
      amounts.length ? amounts.reduce((sum, a) => sum + a.amount, 0) : null,
      'before',
    );
  }
  if (c.kind !== 'LINK_REMOVE') {
    add(c.debtId, c.invoiceId, c.after, c.invoiceAmount ?? null, 'after');
  }
  return out;
}

function forward(c: ReconciliationGarageChange): ReconCompareEntry[] {
  if (c.kind === 'CREATE') return createdVoucher(c);
  if (c.target === 'INVOICE') return invoiceEntries(c);
  if (c.target !== 'MANAGEMENT' || !c.voucherId) return [];
  return [
    entry(c, 'managementCode', {
      key: c.voucherId,
      linkCode: c.voucherCode,
      before: c.current,
      after: c.after,
    }),
  ];
}

/** Thay đổi đã ghi của một lô. Lô hoàn tác garage lưu nguyên thay đổi gốc nên phải đảo chiều. */
export function toGarageCompareEntries(
  batch: Pick<ReconciliationBatchGarage, 'kind' | 'changes'>,
): ReconCompareEntry[] {
  const entries = (
    batch.changes as (ReconciliationGarageChange & { applied?: boolean })[]
  )
    .filter((c) => c.applied === true)
    .flatMap(forward);
  if (batch.kind !== 'REVERT') return entries;
  return entries.map((e) => ({ ...e, before: e.after, after: e.before }));
}
