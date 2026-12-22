/** Kết quả một lượt khớp sổ kho hóa đơn. */
export interface InvoiceStockSyncResult {
  invoices: number;
  matched: number;
  posted: number;
  short: number;
  reversed: number;
}

export const emptyResult = (): InvoiceStockSyncResult => ({
  invoices: 0,
  matched: 0,
  posted: 0,
  short: 0,
  reversed: 0,
});
