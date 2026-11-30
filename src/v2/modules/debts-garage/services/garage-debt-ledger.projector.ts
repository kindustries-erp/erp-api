import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import {
  resolveLegacyCasePayable,
  type StoredCaseCost,
} from '@/v2/modules/cases-garage/legacy-source/legacy-case-cost';
import {
  buildCaseDebtOrigins,
  CASE_DEBT_KEYS,
} from '../helpers/garage-debt-origin.builder';
import { GarageDebtOriginService } from './garage-debt-origin.service';

/**
 * Dựng nợ gốc của sổ nợ từ một vụ việc (hôm nay là nguồn duy nhất, `source_type = CASE`).
 * Chạy trong transaction của người gọi; chỉ đi qua `DebtOriginPort`, không đụng `settled_amount`.
 */
@Injectable()
export class GarageDebtLedgerProjector {
  constructor(private readonly origins: GarageDebtOriginService) {}

  /** Upsert các khoản nợ đang hiệu lực, void các khoản không còn (vụ việc xóa, loại khỏi công nợ, đổi trạng thái). */
  async projectCase(
    manager: EntityManager,
    caseId: string,
  ): Promise<{ upserted: number; voided: number }> {
    const kgaraCase = await manager
      .getRepository(KgaraCase)
      .findOne({ where: { id: caseId } });
    const stored = kgaraCase ? await this.v2CaseOf(manager, caseId) : null;
    const payable = kgaraCase
      ? await resolveLegacyCasePayable(manager, kgaraCase, stored)
      : null;
    const built =
      kgaraCase && payable
        ? buildCaseDebtOrigins(
            kgaraCase,
            payable.amount,
            payable.commissionLines,
          )
        : [];
    const wanted = built.map((w) => ({
      ...w,
      branchId: stored?.branch_id ?? null,
    }));

    for (const command of wanted)
      await this.origins.upsertOrigin(manager, command);

    let voided = 0;
    for (const key of CASE_DEBT_KEYS) {
      if (
        wanted.some(
          (w) => w.direction === key.direction && w.partyType === key.partyType,
        )
      ) {
        continue;
      }
      const hit = await this.origins.voidOrigin(manager, {
        sourceType: 'CASE',
        sourceId: caseId,
        ...key,
      });
      if (hit) voided += 1;
    }
    return { upserted: wanted.length, voided };
  }

  /** Vụ việc v2 cùng id với `kgara_cases`: chi nhánh ERP, chi phí, HH chung và field sửa đè đang lưu. */
  private async v2CaseOf(
    manager: EntityManager,
    caseId: string,
  ): Promise<(StoredCaseCost & { branch_id: string | null }) | null> {
    const rows: Array<StoredCaseCost & { branch_id: string | null }> =
      await manager.query(
        `SELECT branch_id, cost, kgara_commission_amount, overrides FROM cases_garage WHERE id = $1 LIMIT 1`,
        [caseId],
      );
    return rows[0] ?? null;
  }
}
