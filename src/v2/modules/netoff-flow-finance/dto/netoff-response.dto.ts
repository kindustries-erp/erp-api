import type { NetoffDirection } from '@/v2/core/netoff-flow-core';

export interface NetoffSourceDto {
  id: string;
  code: string;
  direction: NetoffDirection;
  amount: number;
  /** Đã cấn vào hóa đơn (hạn mức hóa đơn). */
  used: number;
  remaining: number;
  blockedReason: string | null;
  /** Đã có bút toán: cấn trừ sẽ sinh lại bút toán của dòng này. */
  journalPosted: boolean;
}

export interface NetoffAllocationDto {
  id: string;
  targetType: string;
  targetId: string;
  code: string;
  issueDate: string | null;
  partnerName: string | null;
  totalAmount: number;
  /** Số còn phải cấn của hóa đơn sau mọi cấn trừ. */
  invoiceRemaining: number;
  amount: number;
  /** NATIVE (ghi ở V2) hoặc LEGACY (kéo từ V1). */
  origin: string;
  note: string | null;
  createdAt: string;
}

export interface NetoffSuggestionDto {
  invoiceId: string;
  code: string;
  issueDate: string | null;
  partnerName: string | null;
  totalAmount: number;
  remaining: number;
  score: number;
  grade: string | null;
  reasons: string[];
}

export interface NetoffPartnerDto {
  id: string;
  name: string;
  taxCode: string | null;
}

export interface NetoffOpenInvoiceDto {
  invoiceId: string;
  code: string;
  issueDate: string | null;
  totalAmount: number;
  remaining: number;
  /** Số đề xuất khi phân bổ từ hóa đơn cũ nhất; 0 nếu không tới lượt. */
  proposed: number;
}

export interface NetoffHistoryDto {
  id: string;
  code: string;
  amount: number;
  origin: string;
  createdAt: string;
  createdBy: string | null;
  /** null nếu phân bổ còn hiệu lực. */
  reversedAt: string | null;
  reversedBy: string | null;
  reverseReason: string | null;
  /** Tên file đối chiếu đã sinh ra phân bổ, nếu có. */
  batchFileName: string | null;
}

/** Một phân bổ còn hiệu lực của hóa đơn, nhìn từ phía chứng từ đích. */
export interface NetoffTargetAllocationDto {
  id: string;
  sourceId: string;
  sourceType: 'BANK' | 'CASH';
  code: string;
  transDate: string | null;
  description: string;
  amount: number;
  /** NATIVE (ghi ở V2) hoặc LEGACY (kéo từ V1). */
  origin: string;
  canReverse: boolean;
  /** Số còn chưa cấn của dòng tiền. */
  sourceRemaining: number;
}

/** Một dòng tiền còn cấn được vào hóa đơn. */
export interface NetoffSourceSuggestionDto {
  sourceId: string;
  sourceType: 'BANK' | 'CASH';
  code: string;
  transDate: string;
  description: string;
  partnerName: string | null;
  amount: number;
  remaining: number;
  score: number;
  reasons: string[];
}
