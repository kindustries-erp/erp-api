import { Injectable } from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import { GarageDebtLedgerProjector } from './garage-debt-ledger.projector';
import { GarageDebtSettlementService } from './garage-debt-settlement.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';
import {
  loadCaseVoucherShares,
  settlingLines,
} from '../helpers/case-settlement-lines.reader';
import { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';
import {
  buildWantedLegacyAllocations,
  LEGACY_KEY,
  legacyPrefix,
  planRegularRelease,
} from '../helpers/case-allocation-plan.helper';
import { planCommissionAllocations } from '../helpers/case-commission-plan.helper';
import { loadCommissionSources } from '../helpers/case-commission.reader';

/** Phân bổ LEGACY gốc còn hiệu lực (không phải dòng đảo, chưa bị đảo). */
const isLiveLegacy = (a: DebtAllocationGarage) =>
  a.origin === 'LEGACY' &&
  !a.reversalOfId &&
  !a.reversedAt &&
  a.idempotencyKey.startsWith(LEGACY_KEY);

/**
 * Đưa phân bổ `LEGACY` của một vụ việc về đúng bộ phiếu thu chi V2, phiếu chi hoa hồng 6.x và khoản hoa
 * hồng ghi nhận từ dữ liệu cũ. Phân bổ NATIVE chỉ bị đảo khi tiền chi thường phải chuyển sang dòng hoa hồng.
 * Bộ cần có tính lại từ đầu mỗi lần (`buildWantedLegacyAllocations`): phiếu thu chia theo bên trả,
 * phần vượt dòng của bên trả sang dòng phải thu còn lại, nên tổng số dư phải thu khớp số còn thu.
 */
@Injectable()
export class GarageAllocationSyncService {
  constructor(
    private readonly ledger: GarageDebtLedgerProjector,
    private readonly settlement: GarageDebtSettlementService,
    private readonly vouchers: GarageVoucherAllocationService,
  ) {}

  /** Dựng nợ gốc rồi đưa phân bổ LEGACY của vụ việc về đúng dữ liệu nguồn hiện có. */
  async syncCase(manager: EntityManager, caseId: string): Promise<void> {
    await this.ledger.projectCase(manager, caseId);
    const caseDebts = await manager.getRepository(DebtGarage).find({
      where: { caseId, isDeleted: false },
      order: { id: 'ASC' },
    });
    await this.releaseVoidLines(manager, caseDebts);
    const debts = caseDebts.filter((d) => d.status !== 'VOID');
    const shares = await loadCaseVoucherShares(manager, caseId);
    const settlements = settlingLines(shares);
    const repo = manager.getRepository(DebtAllocationGarage);
    const loadAllocations = async () => {
      const rows: DebtAllocationGarage[] = [];
      // Dòng hoa hồng đã VOID (không còn tách được) vẫn phải đảo phân bổ cũ của nó.
      for (const d of caseDebts)
        if (d.status !== 'VOID' || d.partyType.startsWith('COMMISSION_'))
          rows.push(...(await repo.find({ where: { debtId: d.id } })));
      return rows;
    };
    let all = await loadAllocations();

    const sources = await loadCommissionSources(manager, caseId, shares);
    const commissionInput = {
      debts,
      dues: sources.dues,
      vouchers: sources.vouchers,
      settlements: sources.settlements,
    };
    const release = planRegularRelease({
      settlements,
      debts,
      allocations: all,
      needed: planCommissionAllocations({
        ...commissionInput,
        movableRegular: Number.MAX_SAFE_INTEGER,
      }).movedFromRegular,
    });
    for (const allocationId of release.releaseIds) {
      await this.settlement.reverse(manager, {
        allocationId,
        idempotencyKey: `commission-release:${allocationId}`,
      });
    }
    if (release.releaseIds.length > 0) all = await loadAllocations();

    const commission = planCommissionAllocations({
      ...commissionInput,
      movableRegular: release.movable,
    });
    const wanted = buildWantedLegacyAllocations({
      settlements,
      debts,
      allocations: all,
      commissionParts: commission.parts,
      movedFromRegular: commission.movedFromRegular,
    });
    const wantedPrefixes = new Set(wanted.map((w) => legacyPrefix(w.key)));

    // Đảo phân bổ LEGACY không còn khớp (nguồn mất, đổi số tiền, đổi khoản nợ, đổi cách chia).
    const kept = new Set<string>();
    for (const a of all.filter(isLiveLegacy)) {
      const prefix = legacyPrefix(a.idempotencyKey);
      if (wantedPrefixes.has(prefix) && !kept.has(prefix)) {
        kept.add(prefix);
        continue;
      }
      await this.settlement.reverse(manager, {
        allocationId: a.id,
        idempotencyKey: `legacy-reverse:${a.id}`,
      });
    }

    // Áp phần cần có chưa có phân bổ LEGACY hiệu lực. Tiền đã thực thu nên luôn cho thu dư.
    const v2Vouchers = await this.existingV2Vouchers(
      manager,
      wanted.map((w) => w.voucherRef),
    );
    for (const w of wanted) {
      if (kept.has(legacyPrefix(w.key))) continue;
      const out = await this.settlement.apply(manager, {
        debtId: w.debt.id,
        sourceType: w.voucherRef ? 'CASHFLOW_VOUCHER' : 'MANUAL',
        sourceId: w.sourceId,
        amount: w.amount,
        idempotencyKey: w.key,
        voucherId:
          w.voucherRef && v2Vouchers.has(w.voucherRef) ? w.voucherRef : null,
        payerType: w.payerType,
        transDate: w.transDate,
        allowOverpay: true,
      });
      await repo.update({ id: out.allocation.id }, { origin: 'LEGACY' });
    }
  }

  /**
   * Dòng nợ thường bị VOID (nguồn hết nợ, ví dụ chiết khấu bằng toàn bộ chi phí) mà còn phân bổ hiệu lực thì
   * tiền kẹt trên dòng đã hủy, không hiện ở đâu. Đảo các phân bổ đó: phiếu nhập trên V2 (NATIVE) được chia lại
   * vào các dòng còn hiệu lực của phiếu; phân bổ LEGACY đảo ở đây rồi bước dưới tự áp lại theo dữ liệu nguồn.
   * Dòng hoa hồng VOID đã có cách xử lý riêng (`loadAllocations`), không đụng.
   */
  private async releaseVoidLines(
    manager: EntityManager,
    caseDebts: DebtGarage[],
  ): Promise<void> {
    const voidIds = caseDebts
      .filter(
        (d) => d.status === 'VOID' && !d.partyType.startsWith('COMMISSION_'),
      )
      .map((d) => d.id);
    if (!voidIds.length) return;
    const stuck = (
      await manager
        .getRepository(DebtAllocationGarage)
        .find({ where: { debtId: In(voidIds) } })
    ).filter((a) => !a.reversalOfId && !a.reversedAt);
    const replan = new Set<string>();
    for (const a of stuck) {
      if (a.origin === 'NATIVE' && a.voucherId) {
        replan.add(a.voucherId);
        continue;
      }
      await this.settlement.reverse(manager, {
        allocationId: a.id,
        idempotencyKey: `void-reverse:${a.id}`,
      });
    }
    for (const voucherId of replan) {
      const voucher = await manager
        .getRepository(CashflowVoucherGarage)
        .findOne({ where: { id: voucherId } });
      await this.vouchers.reverseForVoucher(manager, voucherId, null);
      if (voucher) await this.vouchers.applyForVoucher(manager, voucher, null);
    }
  }

  /** Id phiếu v2 (`cashflow_vouchers_garage`) có thật trong các phiếu nguồn, để gắn `voucherId` hợp lệ. */
  private async existingV2Vouchers(
    manager: EntityManager,
    voucherIds: Array<string | null>,
  ): Promise<Set<string>> {
    const found = new Set<string>();
    for (const id of new Set(voucherIds)) {
      if (
        id &&
        (await manager
          .getRepository(CashflowVoucherGarage)
          .findOne({ where: { id } }))
      )
        found.add(id);
    }
    return found;
  }
}
