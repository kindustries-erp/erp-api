import { toMoney } from '@/v2/core/flows/debts';
import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';

/** Map entity sang dòng response: số tiền number, không lộ cột nội bộ (`pnl_*`, liên kết ngân hàng). */
export function toCashflowVoucherRow(
  v: CashflowVoucherGarage,
): CashflowVoucherGarageRow {
  return {
    id: v.id,
    branchExternalId: v.branchExternalId,
    voucherCode: v.voucherCode,
    voucherType: v.voucherType,
    direction: v.voucherType === 'RECEIPT' ? 'IN' : 'OUT',
    status: v.status,
    transDate: v.transDate,
    amount: toMoney(v.amount),
    caseId: v.caseId ?? null,
    caseCode: null,
    licensePlate: v.licensePlate ?? null,
    paymentMethod: v.paymentMethod ?? null,
    paymentContent: v.paymentContent ?? null,
    partnerName: v.partnerName ?? null,
    payerType: v.payerType,
    note: v.note ?? null,
    otherNote: v.otherNote ?? null,
    source: v.source,
    createdBy: v.createdBy ?? null,
    isAutoExpected: v.isAutoExpected,
    cashflowManagementId: v.cashflowManagementId ?? null,
    procurementOrderId: v.procurementOrderId ?? null,
    createdAt: new Date(v.createdAt).toISOString(),
    qrCompanyAccountId: v.qrCompanyAccountId ?? null,
    qrBankBin: v.qrBankBin ?? null,
    qrBankCode: v.qrBankCode ?? null,
    qrAccountNumber: v.qrAccountNumber ?? null,
    qrAccountName: v.qrAccountName ?? null,
    qrTransferContent: v.qrTransferContent ?? null,
    warnings: [],
  };
}
