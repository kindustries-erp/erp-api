import { toMoney } from '@/v2/core/flows/debts';
import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';

const iso = (d: Date | string | null | undefined): string | null =>
  d ? new Date(d).toISOString() : null;

/** Map entity sang dòng response: tiền number, thời điểm ISO; không lộ `extra_data`. */
export function toCashflowManagementRow(
  v: CashflowVoucherManagement,
  accountName: string | null = null,
  bankCode: string | null = null,
  accountNumber: string | null = null,
): CashflowManagementRow {
  const credit = toMoney(v.creditAmount);
  const debit = toMoney(v.debitAmount);
  return {
    id: v.id,
    voucherCode: v.voucherCode,
    voucherType: v.voucherType,
    status: v.status,
    sourceType: v.sourceType,
    transDate: v.transDate,
    transactedAt: iso(v.transactedAt) ?? '',
    amount: toMoney(v.amount),
    signedAmount: credit - debit,
    creditAmount: credit,
    debitAmount: debit,
    balance:
      v.balance === null || v.balance === undefined ? null : toMoney(v.balance),
    description: v.description ?? null,
    referenceNumber: v.referenceNumber ?? null,
    seqNo: v.seqNo ?? null,
    stt: v.stt ?? null,
    bankAccountId: v.bankAccountId ?? null,
    cashBookId: v.cashBookId ?? null,
    accountName,
    bankCode,
    accountNumber,
    branchId: v.branchId ?? null,
    branchIds: v.branchIds ?? [],
    partnerId: v.partnerId ?? null,
    partnerName: v.partnerName ?? null,
    correspondentName: v.correspondentName ?? null,
    correspondentAccount: v.correspondentAccount ?? null,
    correspondentBank: v.correspondentBank ?? null,
    categoryId: v.categoryId ?? null,
    hasInvoice: v.hasInvoice ?? null,
    invoiceStatus: v.invoiceStatus ?? null,
    cashflowClassification: v.cashflowClassification ?? null,
    cashflowPurpose: v.cashflowPurpose ?? null,
    paymentMethod: v.paymentMethod ?? null,
    note: v.note ?? null,
    source: v.source,
    importBatchId: v.importBatchId ?? null,
    createdAt: iso(v.createdAt) ?? '',
  };
}
