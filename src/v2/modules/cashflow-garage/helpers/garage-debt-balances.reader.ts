import { In, IsNull, type EntityManager } from 'typeorm';

import { type Balance, toBalance } from '@/v2/core/flows/base';
import { toMoney } from '@/v2/core/flows/debts';

import { CaseGarage } from '../../cases-garage/entities/case-garage.entity';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';

/** `type` của khoản nợ garage trong `DocumentRef`. */
export const GARAGE_DEBT_REF_TYPE = 'DEBT_GARAGE';

/** Số tiền phiếu đang trừ vào từng khoản nợ (phân bổ còn hiệu lực). */
export async function voucherAllocatedByDebt(
  manager: EntityManager,
  voucherId: string,
): Promise<Map<string, number>> {
  const rows = await manager
    .getRepository(DebtAllocationGarage)
    .find({ where: { voucherId, reversedAt: IsNull() } });
  const out = new Map<string, number>();
  for (const row of rows) {
    out.set(row.debtId, toMoney((out.get(row.debtId) ?? 0) + +row.amount));
  }
  return out;
}

/**
 * Số dư các khoản nợ của những phiếu dịch vụ bị lệnh ảnh hưởng, đọc sau khi ghi.
 * `adding` là phần phiếu này trừ thêm (âm khi trả lại) so với `before`, nên không lẫn tiền của phiếu
 * khác ghi cùng lúc; `used` là phần còn lại của số đã trừ.
 */
export async function readVoucherDebtBalances(
  manager: EntityManager,
  voucherId: string,
  caseIds: string[],
  before: Map<string, number>,
): Promise<Balance[]> {
  const ids = [...new Set(caseIds)];
  if (!ids.length) return [];
  const debts = await manager.getRepository(DebtGarage).find({
    where: { caseId: In(ids), isDeleted: false },
    order: { id: 'ASC' },
  });
  const codes = await caseCodesOf(manager, ids);
  const after = await voucherAllocatedByDebt(manager, voucherId);
  return debts
    .filter((d) => d.status !== 'VOID')
    .sort((a, b) => ids.indexOf(a.caseId!) - ids.indexOf(b.caseId!))
    .map((d) => {
      const adding = toMoney((after.get(d.id) ?? 0) - (before.get(d.id) ?? 0));
      return debtBalance(d, codes, adding, true);
    });
}

/**
 * Số dư một khoản nợ của lệnh phân bổ tay. `applied` false là lệnh bị chặn: `adding` chưa nằm trong
 * số đã trừ, nên `remaining` âm cho biết vượt bao nhiêu.
 */
export async function readDebtBalance(
  manager: EntityManager,
  debtId: string,
  adding: number,
  applied: boolean,
): Promise<Balance[]> {
  const debt = await manager
    .getRepository(DebtGarage)
    .findOne({ where: { id: debtId } });
  if (!debt) return [];
  const codes = await caseCodesOf(manager, debt.caseId ? [debt.caseId] : []);
  return [debtBalance(debt, codes, adding, applied)];
}

async function caseCodesOf(
  manager: EntityManager,
  ids: string[],
): Promise<Map<string, string | null | undefined>> {
  if (!ids.length) return new Map();
  const cases = await manager
    .getRepository(CaseGarage)
    .find({ where: { id: In(ids) } });
  return new Map(cases.map((c) => [c.id, c.caseCode]));
}

function debtBalance(
  debt: DebtGarage,
  codes: Map<string, string | null | undefined>,
  adding: number,
  applied: boolean,
): Balance {
  const code = [codes.get(debt.caseId ?? ''), debt.partyName || debt.partyCode]
    .filter(Boolean)
    .join(' - ');
  const settled = toMoney(debt.settledAmount);
  return toBalance(
    { type: GARAGE_DEBT_REF_TYPE, id: debt.id, code: code || null },
    {
      total: debt.originalAmount,
      used: applied ? toMoney(settled - adding) : settled,
      adding,
    },
  );
}
