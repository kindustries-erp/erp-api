import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { assertValidExtraData } from '@/v2/core/platform/base/helpers/extra-data.util';
import { assertBranchIdsExist } from '@/v2/core/platform/branches';
import {
  ApplyRecurringOperatingExpenseGarageDto,
  ApplyRecurringResultDto,
} from '../dto/apply-recurring-operating-expense-garage.dto';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  OpexRecurrenceType,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import { toOperatingExpenseGarageFields } from '../helpers/operating-expense-garage.mapper';
import {
  assertNotAutoPayroll,
  inMonths,
  payrollMonths,
} from '../helpers/garage-payroll';
import { resolveCostGroup } from '../rules/cost-group.rules';
import {
  assertAmounts,
  assertNotAutoCommission,
  assertNotAutoDepreciation,
  assertNotVoucherSourced,
  isAutoDepreciation,
} from '../rules/opex-write.rules';
import {
  Period,
  periodStartOf,
  planRecurrencePeriods,
  resolveAnchorId,
} from '../rules/recurrence.rules';

/** Các trường chép từ dòng gốc sang các tháng của chuỗi lặp. */
const COPIED_FIELDS = [
  'amount',
  'ojAmount',
  'categoryName',
  'note',
  'recurrenceType',
  'recurrenceUntilYear',
  'recurrenceUntilMonth',
] as const;

/**
 * Lặp tháng (kiểu Google Calendar), cùng logic V1 `applyRecurring`. Mọi ghi trong một transaction và khóa
 * advisory theo id neo để hai lượt áp cùng chuỗi không chen nhau.
 * Tháng đã có dòng cùng kỳ, cùng loại và cùng bộ chi nhánh thì cập nhật; dòng sinh từ phiếu chi bị bỏ qua.
 */
@Injectable()
export class OperatingExpenseGarageRecurrenceService {
  constructor(
    @InjectRepository(OperatingExpenseGarage)
    private readonly repo: Repository<OperatingExpenseGarage>,
  ) {}

  async apply(
    row: OperatingExpenseGarage,
    dto: ApplyRecurringOperatingExpenseGarageDto,
    actorId?: string,
  ): Promise<ApplyRecurringResultDto> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    assertNotAutoCommission(row.categoryKey, dto.categoryKey);
    assertNotVoucherSourced(row);
    const fields = toOperatingExpenseGarageFields(dto);
    await assertBranchIdsExist(this.repo.manager, fields.branchIds);

    const anchorId = resolveAnchorId(row);
    return this.repo.manager.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `opex-garage-recurrence:${anchorId}`,
      ]);
      const repo = manager.getRepository(OperatingExpenseGarage);
      Object.assign(row, fields);
      row.recurrenceType = row.recurrenceType ?? OpexRecurrenceType.MONTHLY;
      row.costGroup = resolveCostGroup(row.categoryKey);
      row.updatedBy = actorId ?? row.updatedBy ?? null;
      assertNotAutoDepreciation(row.categoryKey, row.periodYear);
      await assertNotAutoPayroll(manager, row);
      assertAmounts(row.amount, row.ojAmount);
      const saved = await repo.save(row);

      const planned = planRecurrencePeriods(saved, dto.scope, {
        untilYear: dto.recurrenceUntilYear,
        untilMonth: dto.recurrenceUntilMonth,
        // Chuỗi lặp khấu hao dừng ở 12/2026, từ 01/2027 sổ tài sản tính.
      }).filter((p) => !isAutoDepreciation(saved.categoryKey, p.year));
      // Tháng đã lấy chi phí nhân sự từ lương thì chuỗi lặp bỏ qua.
      const locked = await payrollMonths(manager, saved.categoryKey, planned);
      const periods = planned.filter((p) => !inMonths(locked, p));
      let updated = 1;
      let created = 0;
      for (const period of periods) {
        const result = await this.upsertMonth(
          manager,
          saved,
          period,
          anchorId,
          actorId,
        );
        if (result === 'updated') updated++;
        if (result === 'created') created++;
      }
      return { updated, created, total: updated + created, anchorId };
    });
  }

  private async upsertMonth(
    manager: EntityManager,
    source: OperatingExpenseGarage,
    period: Period,
    anchorId: string,
    actorId?: string,
  ): Promise<'updated' | 'created' | 'skipped'> {
    const repo = manager.getRepository(OperatingExpenseGarage);
    const branchIds = source.branchIds ?? [];
    const existing = await repo
      .createQueryBuilder('o')
      .where('o.isDeleted = false')
      .andWhere('o.periodYear = :y AND o.periodMonth = :m', {
        y: period.year,
        m: period.month,
      })
      .andWhere('o.categoryKey = :key', { key: source.categoryKey })
      .andWhere(
        'o.branchIds @> CAST(:branchIds AS uuid[]) AND o.branchIds <@ CAST(:branchIds AS uuid[])',
        { branchIds },
      )
      .orderBy('o.createdAt', 'ASC')
      .getOne();

    const copied = Object.fromEntries(
      COPIED_FIELDS.map((key) => [key, source[key]]),
    ) as Partial<OperatingExpenseGarage>;

    if (existing) {
      if (existing.sourceCashflowVoucherId) return 'skipped';
      Object.assign(existing, copied, {
        recurrenceAnchorId: anchorId,
        updatedBy: actorId ?? existing.updatedBy ?? null,
      });
      await repo.save(existing);
      return 'updated';
    }

    await repo.save(
      repo.create({
        ...copied,
        periodYear: period.year,
        periodMonth: period.month,
        periodStart: periodStartOf(period),
        categoryKey: source.categoryKey,
        costGroup: source.costGroup,
        branchIds: [...branchIds],
        source: OpexSource.NATIVE,
        sourceCashflowVoucherId: null,
        recurrenceAnchorId: anchorId,
        createdBy: actorId ?? null,
        updatedBy: actorId ?? null,
        extraData: {},
        isDeleted: false,
      }),
    );
    return 'created';
  }
}
