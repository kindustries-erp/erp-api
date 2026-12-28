import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { toMoney } from '@/v2/core/flows/debts';
import { CashflowVoucherCaseSplitGarage } from '../entities/cashflow-voucher-case-split-garage.entity';
import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import {
  assertCaseSplits,
  type CaseSplitInput,
} from '../helpers/voucher-case-split.rules';

/** Phần tiền của phiếu cấn vào một phiếu DV; `splitId` null khi phiếu không chia (cả phiếu vào `caseId`). */
export interface VoucherCaseShare {
  caseId: string;
  amount: number;
  splitId: string | null;
  debtLines?: CaseSplitInput['debtLines'];
}

/** Kết quả chuẩn bị khi sửa phiếu: `splits` undefined = giữ nguyên các dòng đang có. */
export interface CaseSplitUpdatePlan {
  caseId?: string | null;
  splits?: CaseSplitInput[];
}

/** `acceptOver` chỉ là xác nhận của lần lưu, không ghi lại. */
const storedDebtLines = (lines: CaseSplitInput['debtLines']) =>
  lines?.length ? lines.map(({ acceptOver: _ok, ...line }) => line) : null;

/**
 * Cấn trừ một phiếu thu chi garage vào nhiều phiếu dịch vụ (`cashflow_voucher_case_splits_garage`).
 * Mọi ghi chạy trong `manager` của transaction orchestrator. Phiếu DV đầu tiên là `caseId` của phiếu.
 */
@Injectable()
export class GarageVoucherCaseSplitService {
  /** Tạo phiếu: kiểm tổng, trả `caseId` chính và các dòng cần ghi. */
  planCreate(dto: {
    amount: number;
    caseId?: string | null;
    caseSplits?: CaseSplitInput[];
  }): { caseId: string | null; splits: CaseSplitInput[] } {
    const splits = dto.caseSplits ?? [];
    assertCaseSplits({ amount: dto.amount, caseId: dto.caseId, splits });
    return { caseId: splits[0]?.caseId ?? dto.caseId ?? null, splits };
  }

  /**
   * Sửa phiếu: gửi `caseSplits` thì thay bộ chia (rỗng = bỏ chia); chỉ đổi `caseId` thì bỏ chia;
   * chỉ đổi số tiền thì bộ chia cũ phải còn vừa số tiền mới.
   */
  async planUpdate(
    manager: EntityManager,
    before: CashflowVoucherGarage,
    dto: {
      amount?: number;
      caseId?: string | null;
      caseSplits?: CaseSplitInput[];
    },
  ): Promise<CaseSplitUpdatePlan> {
    const amount = dto.amount ?? before.amount;
    if (dto.caseSplits) {
      assertCaseSplits({ amount, caseId: dto.caseId, splits: dto.caseSplits });
      return {
        caseId: dto.caseSplits[0]?.caseId ?? dto.caseId,
        splits: dto.caseSplits,
      };
    }
    const current = await this.listForVoucher(manager, before.id);
    if (current.length === 0) return {};
    if (dto.caseId !== undefined) return { caseId: dto.caseId, splits: [] };
    assertCaseSplits({ amount, splits: current });
    return {};
  }

  /** Thay bộ chia của phiếu: xóa mềm dòng cũ rồi ghi dòng mới theo thứ tự gửi lên. */
  async replace(
    manager: EntityManager,
    voucherId: string,
    splits: CaseSplitInput[],
  ): Promise<void> {
    const repo = manager.getRepository(CashflowVoucherCaseSplitGarage);
    await repo.update({ voucherId, isDeleted: false }, { isDeleted: true });
    for (const [i, s] of splits.entries()) {
      await repo.save(
        repo.create({
          voucherId,
          caseId: s.caseId,
          amount: toMoney(s.amount).toFixed(2),
          debtLines: storedDebtLines(s.debtLines),
          otherAmount: toMoney(s.otherAmount ?? 0).toFixed(2),
          otherNote: s.otherAmount ? s.otherNote?.trim() || null : null,
          sortOrder: i,
        }),
      );
    }
  }

  /** Dòng chia còn hiệu lực của phiếu, theo thứ tự. */
  async listForVoucher(
    manager: EntityManager,
    voucherId: string,
  ): Promise<Array<CaseSplitInput & { id: string }>> {
    const rows = await manager
      .getRepository(CashflowVoucherCaseSplitGarage)
      .find({
        where: { voucherId, isDeleted: false },
        order: { sortOrder: 'ASC', createdAt: 'ASC' },
      });
    return rows.map((r) => ({
      id: r.id,
      caseId: r.caseId,
      amount: toMoney(r.amount),
      ...(r.debtLines?.length ? { debtLines: r.debtLines } : {}),
      ...(toMoney(r.otherAmount ?? 0) > 0
        ? { otherAmount: toMoney(r.otherAmount), otherNote: r.otherNote }
        : {}),
    }));
  }

  /** Phần trừ nợ theo từng phiếu DV (0 khi dòng chỉ có tiền khác): có dòng chia thì theo dòng, không thì cả phiếu vào `caseId`. */
  async sharesOf(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
  ): Promise<VoucherCaseShare[]> {
    const splits = await this.listForVoucher(manager, voucher.id);
    if (splits.length > 0) return splits.map((s) => ({ ...s, splitId: s.id }));
    return voucher.caseId
      ? [
          {
            caseId: voucher.caseId,
            amount: toMoney(voucher.amount),
            splitId: null,
          },
        ]
      : [];
  }

  /** Mọi phiếu DV phiếu đang cấn vào (để tính lại công nợ, báo sự kiện). */
  async caseIdsOf(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
  ): Promise<string[]> {
    return (await this.sharesOf(manager, voucher)).map((s) => s.caseId);
  }
}
