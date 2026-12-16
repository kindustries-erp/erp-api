import { Injectable } from '@nestjs/common';
import { In, IsNull, type EntityManager } from 'typeorm';

import { CashflowVoucherCaseSplitGarage } from '../entities/cashflow-voucher-case-split-garage.entity';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import {
  buildNativeCaseDebtOrigins,
  type NativeCaseDebtSource,
} from '../helpers/native-case-debt-origin.builder';
import { caseDebtKeyOf } from '../helpers/garage-debt-origin.builder';
import { readNativeCaseDebtSource } from '../helpers/native-case-debt.reader';
import type { NativeCaseDebtSyncPort } from '@/v2/modules/cases-garage/helpers/native-case-debt.notify';
import { GarageDebtLedgerProjector } from './garage-debt-ledger.projector';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';

const sortedUnique = (ids: (string | null | undefined)[]) =>
  [...new Set(ids.filter((id): id is string => !!id))].sort();

/**
 * Đưa sổ nợ phải thu của MỘT phiếu dịch vụ V2 (`origin = NATIVE`) về đúng trạng thái hiện tại, trong
 * transaction của người gọi (Hoàn thành, rời Hoàn thành, hủy, xóa, sửa khách/biển số, bật tắt loại trừ):
 * 1. Đảo phân bổ phiếu thu vào các dòng nợ sắp VOID (`voidOrigin` không tự đảo).
 * 2. Dựng lại nợ gốc qua projector (nhánh NATIVE).
 * 3. Áp phân bổ cho phiếu thu của phiếu DV (kể cả phiếu thu lập trước khi Hoàn thành) và phiếu thu vừa đảo.
 * Phiếu KGara bỏ qua: đi đường đồng bộ KGara cũ.
 */
@Injectable()
export class NativeCaseDebtSyncService implements NativeCaseDebtSyncPort {
  constructor(
    private readonly projector: GarageDebtLedgerProjector,
    private readonly allocations: GarageVoucherAllocationService,
  ) {}

  async syncCase(
    manager: EntityManager,
    caseId: string,
    actorId: string | null,
  ): Promise<void> {
    const source = await readNativeCaseDebtSource(manager, caseId);
    if (!source) return;
    const reversed = await this.reverseLeaving(manager, source, actorId);
    await this.projector.projectCase(manager, caseId);
    await this.applyVouchers(manager, caseId, reversed, actorId);
  }

  /** Có phân bổ phiếu thu còn hiệu lực vào dòng nợ đang hoạt động của phiếu DV (chặn sửa báo giá, Q6). */
  async hasLiveAllocations(
    manager: EntityManager,
    caseId: string,
  ): Promise<boolean> {
    const debts = await this.activeDebts(manager, caseId);
    if (!debts.length) return false;
    const live = await manager.getRepository(DebtAllocationGarage).count({
      where: { debtId: In(debts.map((d) => d.id)), reversedAt: IsNull() },
    });
    return live > 0;
  }

  /** Đảo phân bổ của các phiếu thu đang trừ vào dòng nợ không còn hiệu lực; trả id phiếu đã đảo. */
  private async reverseLeaving(
    manager: EntityManager,
    source: NativeCaseDebtSource,
    actorId: string | null,
  ): Promise<string[]> {
    const keep = new Set(buildNativeCaseDebtOrigins(source).map(caseDebtKeyOf));
    const leaving = (await this.activeDebts(manager, source.id)).filter(
      (d) => !keep.has(caseDebtKeyOf(d)),
    );
    if (!leaving.length) return [];
    const live = await manager.getRepository(DebtAllocationGarage).find({
      where: { debtId: In(leaving.map((d) => d.id)), reversedAt: IsNull() },
    });
    const voucherIds = sortedUnique(live.map((a) => a.voucherId));
    for (const voucherId of voucherIds) {
      await this.allocations.reverseForVoucher(manager, voucherId, actorId);
    }
    return voucherIds;
  }

  /**
   * Phiếu thu của phiếu DV (gắn `case_id` hoặc có dòng chia) và phiếu vừa đảo: áp lại theo quy tắc hiện có.
   * Phiếu đã có phân bổ nhưng không trừ vào dòng nào của phiếu DV (ví dụ phiếu chia nhiều phiếu DV, lúc lập
   * phiếu DV này chưa có nợ) thì đảo rồi áp lại để phần của phiếu DV này được trừ.
   */
  private async applyVouchers(
    manager: EntityManager,
    caseId: string,
    reversed: string[],
    actorId: string | null,
  ): Promise<void> {
    const splits = await manager
      .getRepository(CashflowVoucherCaseSplitGarage)
      .find({ where: { caseId, isDeleted: false } });
    const own = await manager
      .getRepository(CashflowVoucherGarage)
      .find({ where: { caseId, isDeleted: false } });
    const ids = sortedUnique([
      ...own.map((v) => v.id),
      ...splits.map((s) => s.voucherId),
      ...reversed,
    ]);
    if (!ids.length) return;
    const caseDebtIds = new Set(
      (await this.activeDebts(manager, caseId)).map((d) => d.id),
    );
    const vouchers = await manager
      .getRepository(CashflowVoucherGarage)
      .find({ where: { id: In(ids) }, order: { id: 'ASC' } });
    for (const voucher of vouchers) {
      if (
        caseDebtIds.size &&
        (await this.missesCase(manager, voucher.id, caseDebtIds))
      ) {
        await this.allocations.reverseForVoucher(manager, voucher.id, actorId);
      }
      await this.allocations.syncForVoucher(manager, voucher, actorId);
    }
  }

  /** Phiếu đang có phân bổ nhưng không có dòng nào vào nợ của phiếu DV. */
  private async missesCase(
    manager: EntityManager,
    voucherId: string,
    caseDebtIds: Set<string>,
  ): Promise<boolean> {
    const live = await manager.getRepository(DebtAllocationGarage).find({
      where: { voucherId, reversedAt: IsNull() },
    });
    return live.length > 0 && !live.some((a) => caseDebtIds.has(a.debtId));
  }

  private async activeDebts(
    manager: EntityManager,
    caseId: string,
  ): Promise<DebtGarage[]> {
    const rows = await manager.getRepository(DebtGarage).find({
      where: { sourceType: 'CASE', sourceId: caseId, isDeleted: false },
      order: { id: 'ASC' },
    });
    return rows.filter((d) => d.status !== 'VOID');
  }
}
