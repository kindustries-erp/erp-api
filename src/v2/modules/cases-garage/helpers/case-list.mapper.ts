export interface CaseLinkCounts {
  total: number;
  outCount: number;
  inCount: number;
  invoiceNumbers?: string[];
}

type Raw = Record<string, unknown> | null | undefined;

/** Số phải thu của bảo hiểm trên `raw_data`; module công nợ garage đang dùng. */
export function insuranceReceivable(raw: Raw): number {
  const paidByInsurer = raw?.TienThanhToanBH;
  if (paidByInsurer != null && !isNaN(Number(paidByInsurer))) {
    return Number(paidByInsurer);
  }
  const approved = Number(raw?.TienBaoHiemDuyet);
  if (raw?.XeLamBaoHiem === true && approved > 0) return approved;
  return 0;
}
