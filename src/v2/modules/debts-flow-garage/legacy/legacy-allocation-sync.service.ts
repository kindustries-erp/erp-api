import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { KgaraCaseSettlement } from '@/kgara-api-core/entities/kgara_case_settlement.entity';
import { CashflowVoucherGarage } from '../../cashflow-vouchers-garage/entities/cashflow-voucher-garage.entity';
import { DebtAllocationGarage } from '../../debts-garage/entities/debt-allocation-garage.entity';
import { DebtGarage } from '../../debts-garage/entities/debt-garage.entity';
import { GarageDebtLedgerProjector } from '../../debts-garage/services/garage-debt-ledger.projector';
import { GarageDebtSettlementService } from '../../debts-garage/services/garage-debt-settlement.service';
import { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';
import {
  buildWantedLegacyAllocations,
  LEGACY_KEY,
  legacyPrefix,
  planRegularRelease,
} from './legacy-allocation-plan.helper';
import { planCommissionAllocations } from './legacy-commission-plan.helper';
import { loadCommissionSources } from './legacy-commission.reader';

/** Phân bổ LEGACY gốc còn hiệu lực (không phải dòng đảo, chưa bị đảo). */
const isLiveLegacy = (a: DebtAllocationGarage) =>
  a.origin === 'LEGACY' &&
  !a.reversalOfId &&
  !a.reversedAt &&
  a.idempotencyKey.startsWith(LEGACY_KEY);

/**
 * Đưa phân bổ `LEGACY` của một vụ việc về đúng bộ settlement V1, phiếu chi hoa hồng 6.x và khoản hoa
 * hồng ghi nhận từ dữ liệu cũ. Phân bổ NATIVE chỉ bị đảo khi tiền chi thường phải chuyển sang dòng hoa hồng.
 * Bộ cần có tính lại từ đầu mỗi lần (`buildWantedLegacyAllocations`): phiếu thu chia theo bên trả,
 * phần vượt dòng của bên trả sang dòng phải thu còn lại, nên tổng số dư phải thu khớp số còn thu của V1.
 */
@Injectable()
export class LegacyAllocationSyncService {
  constructor(
    private readonly ledger: GarageDebtLedgerProjector,
    private readonly settlement: GarageDebtSettlementService,
  ) {}

  /** Dựng nợ gốc rồi đưa phân bổ LEGACY của vụ việc về đúng dữ liệu nguồn hiện có. */
  async syncCase(manager: EntityManager, caseId: string): Promise<void> {
    await this.ledger.projectCase(manager, caseId);
    const caseDebts = await manager.getRepository(DebtGarage).find({
      where: { caseId, isDeleted: false },
      order: { id: 'ASC' },
    });
    const debts = caseDebts.filter((d) => d.status !== 'VOID');
    const settlements = await manager
      .getRepository(KgaraCaseSettlement)
      .find({ where: { caseId } });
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

    const sources = await loadCommissionSources(manager, caseId);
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

    // Áp phần cần có chưa có phân bổ LEGACY hiệu lực. Tiền V1 đã thực thu nên luôn cho thu dư.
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
