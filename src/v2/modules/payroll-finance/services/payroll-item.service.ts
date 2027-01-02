import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { ItemKind } from '@/v2/core/engines/payroll';
import {
  assertMonth,
  assertOpenFrom,
  firstDay,
  lockBranches,
} from '../helpers/payroll-period.helper';
import { loadProfiles } from '../helpers/payroll.sql';

export interface ItemInput {
  employeeId: string;
  kind: ItemKind;
  /** 0: xóa khoản này. */
  amount: number;
  /** Không gửi thì giữ ghi chú đang có. */
  note?: string | null;
}

/** Hoa hồng, khoán, thưởng, phạt, tạm ứng của tháng. */
@Injectable()
export class PayrollItemService {
  constructor(private readonly dataSource: DataSource) {}

  save(
    month: string,
    branchId: string,
    items: ItemInput[],
    actorId: string | null,
  ): Promise<{ saved: number; removed: number }> {
    return this.dataSource.transaction((m) =>
      this.write(m, month, branchId, items, actorId),
    );
  }

  /** Mỗi người mỗi loại một số tiền, ghi lại thì thay số cũ. */
  async write(
    m: EntityManager,
    month: string,
    branchId: string,
    items: ItemInput[],
    actorId: string | null,
  ): Promise<{ saved: number; removed: number }> {
    assertMonth(month);
    const keys = items.map((i) => `${i.employeeId}|${i.kind}`);
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('Một khoản bị gửi hai lần');
    }
    await lockBranches(m, 'payroll', [branchId]);
    await assertOpenFrom(m, [branchId], month);
    const paidHere = new Set(
      (await loadProfiles(m, month))
        .filter((p) => p.branchId === branchId)
        .map((p) => p.employeeId),
    );
    if (items.some((i) => !paidHere.has(i.employeeId))) {
      throw new BadRequestException(
        'Có nhân viên chưa có hồ sơ lương ở chi nhánh này',
      );
    }
    const period = firstDay(month);
    const remove = items.filter((i) => i.amount === 0);
    const upsert = items.filter((i) => i.amount > 0);
    if (remove.length) {
      await m.query(
        `DELETE FROM payroll_items_finance i
          USING unnest($2::uuid[], $3::varchar[]) AS x(employee_id, kind)
          WHERE i.period = $1::date AND i.employee_id = x.employee_id AND i.kind = x.kind`,
        [period, remove.map((i) => i.employeeId), remove.map((i) => i.kind)],
      );
    }
    if (upsert.length) {
      await m.query(
        `INSERT INTO payroll_items_finance (branch_id, period, employee_id, kind, amount, note, updated_by)
         SELECT $1, $2::date, x.employee_id, x.kind, x.amount, x.note, $7
           FROM unnest($3::uuid[], $4::varchar[], $5::numeric[], $6::text[]) AS x(employee_id, kind, amount, note)
         ON CONFLICT (employee_id, period, kind) DO UPDATE
           SET branch_id = EXCLUDED.branch_id, amount = EXCLUDED.amount,
               note = CASE WHEN EXCLUDED.note IS NULL THEN payroll_items_finance.note
                           ELSE NULLIF(EXCLUDED.note, '') END,
               updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [
          branchId,
          period,
          upsert.map((i) => i.employeeId),
          upsert.map((i) => i.kind),
          upsert.map((i) => i.amount),
          upsert.map((i) =>
            i.note === undefined ? null : (i.note ?? '').trim(),
          ),
          actorId,
        ],
      );
      await m.query(
        `UPDATE payroll_items_finance SET note = NULL WHERE period = $1::date AND note = ''`,
        [period],
      );
    }
    return { saved: upsert.length, removed: remove.length };
  }
}
