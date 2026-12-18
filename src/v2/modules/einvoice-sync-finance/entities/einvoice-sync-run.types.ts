/** Loại lượt đồng bộ, dùng để web chọn đúng lượt cho từng drawer. */
export type EinvoiceSyncRunKind =
  | 'gdt-range'
  | 'gdt-detail'
  | 'xml-refetch'
  | 'xml-import'
  | 'original-pdf';

/** Nguồn khởi chạy lượt. */
export type EinvoiceSyncRunTrigger = 'manual' | 'cron' | 'hook';

/** `interrupted`: API khởi động lại khi lượt còn dở, lượt không bao giờ gửi dòng kết thúc. */
export type EinvoiceSyncRunStatus =
  | 'running'
  | 'done'
  | 'error'
  | 'interrupted';

export const EINVOICE_SYNC_RUN_KINDS: readonly EinvoiceSyncRunKind[] = [
  'gdt-range',
  'gdt-detail',
  'xml-refetch',
  'xml-import',
  'original-pdf',
];

export const EINVOICE_SYNC_RUN_STATUSES: readonly EinvoiceSyncRunStatus[] = [
  'running',
  'done',
  'error',
  'interrupted',
];
