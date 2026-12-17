import type {
  CASHFLOW_CLASSIFICATIONS,
  CASHFLOW_PURPOSES,
} from '../constants/cashflow-attributes.constants';

/** Một dòng sao kê parser đọc ra từ file (ngày dạng chuỗi), độc lập với DTO của V1. */
export interface ParsedBankTransaction {
  sourceType: 'BANK' | 'CASH';
  bankAccountId?: string;
  cashBookId?: string;
  branchId?: string;
  branchIds?: string[];
  stt?: number;
  transDate: string;
  efdDate?: string;
  referenceNumber?: string;
  debitAmount: number;
  creditAmount: number;
  balance?: number;
  seqNo?: string;
  description?: string;
  note?: string;
  correspondentAccount?: string;
  correspondentName?: string;
  correspondentBank?: string;
  importBatchId?: string;
  cashflowClassification?: (typeof CASHFLOW_CLASSIFICATIONS)[number] | null;
  cashflowPurpose?: (typeof CASHFLOW_PURPOSES)[number] | null;
  categoryId?: string | null;
  attributes?: Record<string, any>;
}
