import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import {
  resolveLegacyCasePayable,
  type StoredCaseCost,
} from '@/v2/modules/cases-garage/legacy-source/legacy-case-cost';
import {
  buildCaseDebtOrigins,
  caseDebtKeyOf,
  type CaseDebtKey,
} from '../helpers/garage-debt-origin.builder';
import { GarageDebtOriginService } from './garage-debt-origin.service';

/**
 * Dựng nợ gốc của sổ nợ từ một vụ việc (hôm nay là nguồn duy nhất, `source_type = CASE`).
 * Chạy trong transaction của người gọi; chỉ đi qua `DebtOriginPort`, không đụng `settled_amount`.
 */
@Injectable()
export class GarageDebtLedgerProjector {
  constructor(private readonly origins: GarageDebtOriginService) {}

  /** Upsert các khoản nợ đang hiệu lực, void các dòng chưa VOID không còn trong kết quả (vụ việc xóa, loại khỏi công nợ, đổi trạng thái, NCC gia công đổi). */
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
            payable.journalItems,
            stored?.kgara_commission_amount ?? null,
          )
        : [];
    const wanted = built.map((w) => ({
      ...w,
      branchId: stored?.branch_id ?? null,
    }));

    for (const command of wanted)
      await this.origins.upsertOrigin(manager, command);

    const keep = new Set(wanted.map(caseDebtKeyOf));
    let voided = 0;
    for (const key of await this.activeKeysOf(manager, caseId)) {
      if (keep.has(caseDebtKeyOf(key))) continue;
      const hit = await this.origins.voidOrigin(manager, {
        sourceType: 'CASE',
        sourceId: caseId,
        ...key,
      });
      if (hit) voided += 1;
    }
    return { upserted: wanted.length, voided };
  }

  /** Khóa các dòng nợ chưa VOID của vụ việc (gồm dòng NCC gia công theo `party_key`). */
  private async activeKeysOf(
    manager: EntityManager,
    caseId: string,
  ): Promise<Required<CaseDebtKey>[]> {
    const rows: Array<{
      direction: CaseDebtKey['direction'];
      party_type: CaseDebtKey['partyType'];
      party_key: string;
    }> = await manager.query(
      `SELECT direction, party_type, party_key FROM debts_garage
        WHERE source_type = 'CASE' AND source_id = $1 AND status <> 'VOID'`,
      [caseId],
    );
    return rows.map((r) => ({
      direction: r.direction,
      partyType: r.party_type,
      partyKey: r.party_key,
    }));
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
