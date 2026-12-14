import { TableQueryDto } from '@/common/dto/table-query.dto';

/** `status` (kế thừa) là một trong `JOURNAL_STATUSES`; `date_from`, `date_to` lọc theo ngày hạch toán. */
export class QueryJournalEntryDto extends TableQueryDto {}
