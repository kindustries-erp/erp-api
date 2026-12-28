import { Injectable } from '@nestjs/common';
import { IsNull, type EntityManager } from 'typeorm';
import { toMoney } from '@/v2/core/flows/debts';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import {
  GarageVoucherCaseSplitService,
  type VoucherCaseShare,
} from '../services/garage-voucher-case-split.service';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import { GarageDebtLedgerProjector } from '../services/garage-debt-ledger.projector';
import { GarageDebtSettlementService } from '../services/garage-debt-settlement.service';
import { shouldHaveSettlement } from '../rules/cashflow-payment.rules';
import {
  planVoucherAllocation,
  type PlannedAllocation,
} from '../helpers/voucher-allocation.planner';

import type { CaseSplitInput } from '../helpers/voucher-case-split.rules';
import {
  assertDebtLineBalances,
  assertVoucherDebtLines,
  planPickedAllocation,
} from '../helpers/voucher-debt-lines.rules';

/** Quy tắc V1: phiếu thu trừ nợ khi không phải dự thu/hủy; phiếu chi chỉ khi PAID và không thuộc nhóm opex/hoa hồng. */
export function voucherSettlesDebt(v: CashflowVoucherGarage): boolean {
  return (
    !!v.caseId &&
    shouldHaveSettlement({
      voucherType: v.voucherType,
      paymentStatus: v.status,
      paymentContent: v.paymentContent,
    })
  );
}

/**
 * Áp và đảo phân bổ của MỘT phiếu thu chi vào sổ nợ. Chỉ chạy trong `manager` của transaction
 * orchestrator; mọi thay đổi số dư đi qua `GarageDebtSettlementService` (khóa + idempotent).
 */
@Injectable()
export class GarageVoucherAllocationService {
  constructor(
    private readonly settlement: GarageDebtSettlementService,
    private readonly projector: GarageDebtLedgerProjector,
    private readonly splits: GarageVoucherCaseSplitService,
  ) {}

  /**
   * Phiếu đủ điều kiện trừ nợ (theo quy tắc V1): với từng phiếu DV phiếu cấn vào (dòng chia, hoặc cả phiếu
   * vào `caseId`), dựng nợ gốc rồi chia phần tiền đó vào các khoản nợ của phiếu DV. Ghi theo `debtId` tăng dần.
   */
  async applyForVoucher(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
    actorId: string | null,
  ): Promise<number> {
    if (!voucherSettlesDebt(voucher)) return 0;
    const plan: PlannedAllocation[] = [];
    for (const share of await this.splits.sharesOf(manager, voucher)) {
      if (share.amount <= 0) continue;
      plan.push(
        ...(await this.planForCase(
          manager,
          voucher,
          share.caseId,
          share.amount,
          share.debtLines,
        )),
      );
    }
    const allocations = manager.getRepository(DebtAllocationGarage);
    for (const item of [...plan].sort((a, b) =>
      a.debtId.localeCompare(b.debtId),
    )) {
      // Số lần đã ghi cho (phiếu, khoản nợ), kể cả đã đảo, để khóa idempotent của lần áp lại không trùng.
      const round = await allocations.count({
        where: { voucherId: voucher.id, debtId: item.debtId },
      });
      await this.settlement.apply(manager, {
        debtId: item.debtId,
        sourceType: 'CASHFLOW_VOUCHER',
        sourceId: voucher.voucherCode,
        amount: item.amount,
        idempotencyKey: `voucher:${voucher.id}:${item.debtId}:${round}`,
        voucherId: voucher.id,
        payerType: voucher.payerType,
        transDate: voucher.transDate,
        actorId,
        allowOverpay: item.allowOverpay,
      });
    }
    return plan.length;
  }

  /** Kế hoạch chia một phần tiền của phiếu vào các khoản nợ của MỘT phiếu DV. */
  private async planForCase(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
    caseId: string,
    amount: number,
    debtLines?: VoucherCaseShare['debtLines'],
  ): Promise<PlannedAllocation[]> {
    const candidates = await this.candidatesOf(manager, caseId);
    const source = {
      voucherType: voucher.voucherType,
      payerType: voucher.payerType,
      candidates,
    };
    return debtLines?.length
      ? planPickedAllocation({ ...source, lines: debtLines })
      : planVoucherAllocation({ ...source, amount: toMoney(amount) });
  }

  /**
   * Kiểm khoản nợ người dùng chọn trên phiếu vừa ghi, TRƯỚC khi áp phân bổ (sai thì cả lệnh rollback).
   * `sent` là bộ chia của lần lưu này (kèm xác nhận ghi dư); lệnh sửa không gửi bộ chia thì khoản đã lưu
   * không so lại với số còn nợ.
   */
  async assertDebtLines(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
    sent?: CaseSplitInput[],
  ): Promise<void> {
    const splits = await this.splits.listForVoucher(manager, voucher.id);
    assertVoucherDebtLines({ ...voucher, splits });
    for (const { caseId, debtLines } of sent ?? []) {
      if (debtLines?.length)
        assertDebtLineBalances(
          debtLines,
          await this.candidatesOf(manager, caseId),
        );
    }
  }

  /** Dựng nợ gốc rồi đọc các khoản còn hiệu lực của phiếu DV. */
  private async candidatesOf(manager: EntityManager, caseId: string) {
    await this.projector.projectCase(manager, caseId);
    const debts = await manager.getRepository(DebtGarage).find({
      // Công nợ thuộc vụ việc; không lọc theo UUID KGara (GR/GN dùng chung UUID).
      where: { caseId, isDeleted: false },
      order: { id: 'ASC' },
    });
    return debts
      .filter((d) => d.status !== 'VOID')
      .map((d) => ({
        id: d.id,
        direction: d.direction,
        partyType: d.partyType,
        partyKey: d.partyKey,
        balance: toMoney(d.balanceAmount),
      }));
  }

  /**
   * Đưa phân bổ của phiếu về đúng trạng thái hiện tại: hết điều kiện trừ nợ thì đảo hết,
   * đủ điều kiện mà chưa có phân bổ thì áp. Đã có phân bổ thì giữ (đổi số tiền đi qua đảo + áp lại).
   */
  async syncForVoucher(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
    actorId: string | null,
  ): Promise<void> {
    if (!voucherSettlesDebt(voucher)) {
      await this.reverseForVoucher(manager, voucher.id, actorId);
      return;
    }
    const live = await manager.getRepository(DebtAllocationGarage).count({
      where: { voucherId: voucher.id, reversedAt: IsNull() },
    });
    if (live === 0) await this.applyForVoucher(manager, voucher, actorId);
  }

  /** Bên trả mặc định của phiếu thu gắn vụ việc: còn nợ bảo hiểm thì BH trước (như V1), không thì KH. */
  async resolvePayer(
    manager: EntityManager,
    caseId: string | null | undefined,
  ): Promise<'KH' | 'BH'> {
    if (!caseId) return 'KH';
    const insurer = await manager.getRepository(DebtGarage).findOne({
      where: {
        caseId,
        direction: 'RECEIVABLE',
        partyType: 'INSURER',
        isDeleted: false,
      },
    });
    return insurer &&
      insurer.status !== 'VOID' &&
      toMoney(insurer.balanceAmount) > 0
      ? 'BH'
      : 'KH';
  }

  /**
   * Đảo mọi phân bổ còn hiệu lực của phiếu (hủy, đổi số tiền, đổi vụ việc).
   * Lọc bằng `IsNull()`: TypeORM 0.3 bỏ qua `null` trong `where`, sẽ lấy cả dòng đã đảo và dòng đảo.
   */
  async reverseForVoucher(
    manager: EntityManager,
    voucherId: string,
    actorId: string | null,
  ): Promise<number> {
    const live = await manager.getRepository(DebtAllocationGarage).find({
      where: { voucherId, reversedAt: IsNull() },
      order: { debtId: 'ASC', id: 'ASC' },
    });
    for (const allocation of live) {
      await this.settlement.reverse(manager, {
        allocationId: allocation.id,
        idempotencyKey: `voucher-reverse:${allocation.id}`,
        actorId,
      });
    }
    return live.length;
  }
}
