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
