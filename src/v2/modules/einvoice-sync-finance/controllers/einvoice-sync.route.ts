/** Route gốc của module V2 `einvoice-sync-finance` (đồng bộ hóa đơn điện tử). */
export const EINVOICE_SYNC_ROUTE = 'api/v2/einvoice-sync-finance';

export interface EinvoiceSyncRequest {
  user?: { sub?: string };
}
