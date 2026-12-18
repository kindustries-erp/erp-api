/** Một sự kiện nghiệp vụ phát SAU khi transaction đã commit. */
export interface DebtFlowEvent {
  /** Loại sự kiện, ví dụ GOODS_RECEIPT_POSTED. */
  type: string;
  documentType: string;
  documentId: string;
  actorId?: string | null;
  payload?: Record<string, unknown>;
}
