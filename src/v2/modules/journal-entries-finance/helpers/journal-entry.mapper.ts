import type { JournalEntryEntity } from '../entities/journal-entry.entity';
import type { JournalEntryResponseDto } from '../dto/journal-entry-response.dto';

export function toJournalEntryResponse(
  entity: JournalEntryEntity,
): JournalEntryResponseDto {
  const lines = entity.lines
    ? [...entity.lines]
        .sort((a, b) => a.sort - b.sort)
        .map((l) => ({
          id: l.id,
          accountId: l.accountId,
          accountCode: l.account?.accountCode ?? null,
          accountName: l.account?.accountName ?? null,
          branchId: l.branchId,
          invoiceFlag: l.invoiceFlag ?? null,
          debit: Number(l.debit),
          credit: Number(l.credit),
          description: l.description,
        }))
    : undefined;
  return {
    id: entity.id,
    entryNo: entity.entryNo,
    sourceType: entity.sourceType,
    sourceId: entity.sourceId,
    status: entity.status,
    origin: entity.origin,
    manuallyEdited: entity.manuallyEdited,
    isStale: entity.isStale,
    entryDate: entity.entryDate,
    documentDate: entity.documentDate,
    description: entity.description,
    subjectName: entity.subjectName,
    reference: entity.reference,
    totalAmount: Number(entity.totalAmount),
    branchIds: entity.branchIds ?? [],
    warnings: entity.warnings ?? [],
    statusReason: entity.statusReason,
    approvedAt: entity.approvedAt,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    ...(lines ? { lines } : {}),
  };
}
