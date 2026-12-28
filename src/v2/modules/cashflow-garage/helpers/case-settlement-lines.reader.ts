import { In, type EntityManager } from 'typeorm';

import { CashflowVoucherCaseSplitGarage } from '../entities/cashflow-voucher-case-split-garage.entity';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { voucherSettlesDebt } from '../services/garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from '../services/garage-voucher-case-split.service';

/** Phần tiền của một phiếu thu chi V2 dành cho một phiếu dịch vụ. */
export interface CaseSettlementLine {
  /** Id dòng chia; phiếu không chia là id phiếu. */
  id: string;
  caseId: string;
  settlementType: 'RECEIPT' | 'PAYMENT';
  amount: number;
  transDate: string;
  createdAt?: Date;
  cashflowVoucherId: string;
  payerType: 'KH' | 'BH';
  receiptNumber: string | null;
  /** Người dùng đã chọn rõ khoản nợ: không rút tiền của dòng này sang khoản khác. */
  picked?: boolean;
}

export interface CaseVoucherShare {
  voucher: CashflowVoucherGarage;
  line: CaseSettlementLine;
}

/** Mọi phiếu V2 còn hiệu lực có tiền của phiếu dịch vụ (kể cả phiếu chia nhiều phiếu dịch vụ). */
export async function loadCaseVoucherShares(
  manager: EntityManager,
  caseId: string,
): Promise<CaseVoucherShare[]> {
  const splits = new GarageVoucherCaseSplitService();
  const repo = manager.getRepository(CashflowVoucherGarage);
  const direct = await repo.find({ where: { caseId, isDeleted: false } });
  const splitRows = await manager
    .getRepository(CashflowVoucherCaseSplitGarage)
    .find({ where: { caseId, isDeleted: false } });
  const otherIds = splitRows
    .map((s) => s.voucherId)
    .filter((id) => !direct.some((v) => v.id === id));
  const others = otherIds.length
    ? await repo.find({ where: { id: In(otherIds), isDeleted: false } })
    : [];

  const out: CaseVoucherShare[] = [];
  for (const voucher of [...direct, ...others]) {
    for (const share of await splits.sharesOf(manager, voucher)) {
      if (share.caseId !== caseId || share.amount <= 0) continue;
      out.push({
        voucher,
        line: {
          id: share.splitId ?? voucher.id,
          caseId,
          settlementType: voucher.voucherType,
          amount: share.amount,
          transDate: voucher.transDate,
          createdAt: voucher.createdAt,
          cashflowVoucherId: voucher.id,
          payerType:
            voucher.voucherType === 'RECEIPT' && voucher.payerType === 'BH'
              ? 'BH'
              : 'KH',
          receiptNumber: voucher.voucherCode ?? null,
          picked: !!share.debtLines?.length,
        },
      });
    }
  }
  return out;
}

/** Các dòng được trừ công nợ (cùng quy tắc với phân bổ lúc ghi phiếu). */
export const settlingLines = (
  shares: CaseVoucherShare[],
): CaseSettlementLine[] =>
  shares.filter((s) => voucherSettlesDebt(s.voucher)).map((s) => s.line);
