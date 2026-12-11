import {
  BankStatementExcelBuilder,
  type NetOffInvoiceItem,
} from '@/bank-transactions-core/services/bank-statement-excel.builder';
import type { ErpBankTransaction } from '@/bank-transactions-core/entities/erp_bank_transaction.entity';

export type { NetOffInvoiceItem };

/** Một dòng sao kê đưa vào file Excel (dạng V2, đủ trường builder 25 cột cần). */
export interface StatementExcelRow {
  id: string;
  transDate: Date;
  referenceNumber: string | null;
  description: string | null;
  debitAmount: string | number;
  creditAmount: string | number;
  balance: string | number | null;
  correspondentName: string | null;
  correspondentAccount: string | null;
  correspondentBank: string | null;
  cashflowClassification: string | null;
  cashflowPurpose: string | null;
  note: string | null;
  bankAccountId: string | null;
  cashBookId: string | null;
  bankAccount: { id: string; bankCode: string; accountNumber: string } | null;
  cashBook: { id: string; name: string } | null;
  partner: { name: string } | null;
  branchNames: string;
}

/**
 * Ranh giới V1: dựng file xlsx bằng `BankStatementExcelBuilder` của `bank-transactions-core` để file V2 giống hệt
 * file V1 (25 cột, nhóm theo tài khoản, dòng hóa đơn cấn trừ). Builder không có phụ thuộc nên tạo trực tiếp.
 */
export function buildStatementExcel(options: {
  sourceType?: 'BANK' | 'CASH';
  rows: StatementExcelRow[];
  netOffDetails: NetOffInvoiceItem[];
  selectedColumns?: string[];
  onProgress?: (percent: number, message: string) => void;
}): Promise<Buffer> {
  return new BankStatementExcelBuilder().build({
    sourceType: options.sourceType,
    transactions: options.rows as unknown as ErpBankTransaction[],
    netOffDetails: options.netOffDetails,
    selectedColumns: options.selectedColumns,
    onProgress: options.onProgress,
  });
}
