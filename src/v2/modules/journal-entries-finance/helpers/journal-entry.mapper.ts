import type { JournalEntryEntity } from '../entities/journal-entry.entity';
import type {
  JournalEntryResponseDto,
  JournalEntrySiblingDto,
} from '../dto/journal-entry-response.dto';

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
    invoiceFlag: entity.invoiceFlag ?? null,
    branchIds: entity.branchIds ?? [],
    warnings: entity.warnings ?? [],
    statusReason: entity.statusReason,
    approvedAt: entity.approvedAt,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    ...(lines ? { lines } : {}),
  };
}

export const toJournalEntrySibling = (
  entity: JournalEntryEntity,
): JournalEntrySiblingDto => ({
  id: entity.id,
  entryNo: entity.entryNo,
  status: entity.status,
  invoiceFlag: entity.invoiceFlag ?? null,
  totalAmount: Number(entity.totalAmount),
});

/**
 * Gộp các bút toán cặp của một chứng từ thành một bản xem cho màn chứng từ: lấy bút toán đầu làm gốc,
 * dòng của mọi sổ nối theo thứ tự, còn bút toán chờ duyệt thì cả chứng từ là chờ duyệt.
 */
export function toSourcePostingResponse(
  entities: JournalEntryEntity[],
): JournalEntryResponseDto | null {
  if (!entities.length) return null;
  const [first, ...rest] = entities.map(toJournalEntryResponse);
  if (!rest.length) return first;
  const all = [first, ...rest];
  return {
    ...first,
    status: all.some((e) => e.status === 'PENDING') ? 'PENDING' : first.status,
    isStale: all.some((e) => e.isStale),
    manuallyEdited: all.some((e) => e.manuallyEdited),
    invoiceFlag: null,
    totalAmount: all.reduce((sum, e) => sum + e.totalAmount, 0),
    warnings: [...new Set(all.flatMap((e) => e.warnings))],
    lines: all.flatMap((e) => e.lines ?? []),
    siblings: entities.slice(1).map(toJournalEntrySibling),
  };
}
