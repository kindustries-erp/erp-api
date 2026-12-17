import type { ReconciliationBatch } from '../entities/reconciliation-batch.entity';

export function toReconBatchItem(
  batch: ReconciliationBatch,
  actorNames: Map<string, string>,
) {
  return {
    id: batch.id,
    kind: batch.kind,
    status: batch.status,
    parentId: batch.parentId,
    sourceType: batch.sourceType,
    accountId: batch.accountId,
    dateFrom: batch.dateFrom,
    dateTo: batch.dateTo,
    fileName: batch.fileName,
    changeCount: batch.changes?.length ?? 0,
    actorName: actorNames.get(batch.actorId ?? '') || null,
    appliedAt: batch.appliedAt,
    createdAt: batch.createdAt,
  };
}
