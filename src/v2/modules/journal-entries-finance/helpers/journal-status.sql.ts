import type { JournalSourceType } from '@/v2/core/posting-flow-core';

/**
 * Trạng thái ghi sổ của một chứng từ để lọc và sắp xếp ở bảng của module khác (chỉ đọc):
 * `PENDING`, `POSTED` hoặc `UNPOSTED`. `idSql` là biểu thức id trong truy vấn gọi, không nhận từ client.
 */
export const journalStatusSql = (
  sourceType: JournalSourceType,
  idSql: string,
): string =>
  `COALESCE((SELECT j.status FROM journal_entries_finance j WHERE j.source_type = '${sourceType}' AND j.source_id = ${idSql} AND j.is_deleted = false AND j.status IN ('PENDING', 'POSTED') LIMIT 1), 'UNPOSTED')`;
