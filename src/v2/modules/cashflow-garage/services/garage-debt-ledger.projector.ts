import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import type { UpsertDebtOriginCommand } from '@/v2/core/flows/debts';
import {
  resolveLegacyCasePayable,
  type StoredCaseCost,
} from '@/v2/modules/cases-garage/legacy-source/legacy-case-cost';
import {
  buildCaseDebtOrigins,
  caseDebtKeyOf,
  type CaseDebtKey,
} from '../helpers/garage-debt-origin.builder';
import { isInternalPaymentApplied } from '@/v2/modules/cases-garage/rules/internal-payment.rules';
import { buildNativeCaseDebtOrigins } from '../helpers/native-case-debt-origin.builder';
import { readNativeCaseDebtSource } from '../helpers/native-case-debt.reader';
import { GarageDebtOriginService } from './garage-debt-origin.service';

type StoredDebtCase = StoredCaseCost & {
  branch_id: string | null;
  exclude_from_debt: boolean;
  exclude_from_reports: boolean;
  total_amount_with_tax: string | number | null;
  insurer_receivable_amount: string | number | null;
};

/** Phần khách hoặc bảo hiểm trả đã tính lại trên V2 (dòng, báo giá đổi) thì nợ phải thu theo số V2. */
const v2ReceivableOf = (stored: StoredDebtCase) =>
  isInternalPaymentApplied(stored.quote_detail) ||
  stored.overrides?.customerReceivableAmount ||
  stored.overrides?.insurerReceivableAmount
    ? {
        total: Number(stored.total_amount_with_tax ?? 0),
        insurer: Number(stored.insurer_receivable_amount ?? 0),
      }
    : null;

/**
 * Dựng nợ gốc của sổ nợ từ một vụ việc (`source_type = CASE`). Phiếu V2 (`origin = NATIVE`) dựng từ
 * `cases_garage` (chỉ phải thu); phiếu KGara dựng từ `kgara_cases`, phần phải thu theo số V2 nếu đã sửa.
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
    // Phiếu nhập trên V2 không có dòng KGara: dựng từ `cases_garage`, không coi "thiếu KGara" là hết nợ.
    const native = await readNativeCaseDebtSource(manager, caseId);
    const wanted = native
      ? buildNativeCaseDebtOrigins(native)
      : await this.kgaraOrigins(manager, caseId);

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

  /** Nợ gốc của phiếu đồng bộ KGara (đọc `kgara_cases`); phải thu đã sửa trên V2 thì theo V2. */
  private async kgaraOrigins(
    manager: EntityManager,
    caseId: string,
  ): Promise<UpsertDebtOriginCommand[]> {
    const kgaraCase = await manager
      .getRepository(KgaraCase)
      .findOne({ where: { id: caseId } });
    if (!kgaraCase) return [];
    const stored = await this.v2CaseOf(manager, caseId);
    const payable = await resolveLegacyCasePayable(manager, kgaraCase, stored);
    if (!payable) return [];
    return buildCaseDebtOrigins(
      // Cờ loại trừ do v2 sở hữu; chưa có vụ việc v2 thì theo nguồn.
      stored
        ? {
            ...kgaraCase,
            excludeFromDebt: stored.exclude_from_debt,
            excludeFromReports: stored.exclude_from_reports,
            v2Receivable: v2ReceivableOf(stored),
          }
        : kgaraCase,
      payable.amount,
      payable.commissionLines,
      payable.journalItems,
      // Phiếu đã theo cách Nội bộ thanh toán: khoản này đã trừ khỏi phần khách trả.
      isInternalPaymentApplied(stored?.quote_detail)
        ? null
        : (stored?.kgara_commission_amount ?? null),
    ).map((w) => ({ ...w, branchId: stored?.branch_id ?? null }));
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
  ): Promise<StoredDebtCase | null> {
    const rows: StoredDebtCase[] = await manager.query(
      `SELECT branch_id, cost, kgara_commission_amount, overrides, exclude_from_debt, exclude_from_reports, quote_detail,
              total_amount_with_tax, insurer_receivable_amount
         FROM cases_garage WHERE id = $1 LIMIT 1`,
      [caseId],
    );
    return rows[0] ?? null;
  }
}
