import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import { assertBranchIdsExist } from '@/v2/core/platform/branches';
import { CreateOperatingExpenseGarageDto } from '../dto/create-operating-expense-garage.dto';
import { UpdateOperatingExpenseGarageDto } from '../dto/update-operating-expense-garage.dto';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import { OpexSource } from '../entities/operating-expense-garage.enums';
import { toOperatingExpenseGarageFields } from '../helpers/operating-expense-garage.mapper';
import { assertNotAutoPayroll } from '../helpers/garage-payroll';
import { resolveCostGroup } from '../rules/cost-group.rules';
import {
  assertAmounts,
  assertNotAutoCommission,
  assertNotAutoDepreciation,
  assertNotVoucherSourced,
} from '../rules/opex-write.rules';
import { periodStartOf } from '../rules/recurrence.rules';

/**
 * Ghi opex garage V2: tạo (nguồn NATIVE), sửa, xóa mềm. Kiểm tồn tại theo id do Facade làm.
 * `costGroup` và `periodStart` luôn tính lại từ `categoryKey` và kỳ, không nhận từ client.
 */
@Injectable()
export class OperatingExpenseGarageCommandService {
  constructor(
    @InjectRepository(OperatingExpenseGarage)
    private readonly repo: Repository<OperatingExpenseGarage>,
  ) {}

  async create(
    dto: CreateOperatingExpenseGarageDto,
    actorId?: string,
  ): Promise<OperatingExpenseGarage> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    assertNotAutoCommission(dto.categoryKey);
    const fields = toOperatingExpenseGarageFields(dto);
    const entity = this.repo.create({
      ...fields,
      amount: fields.amount ?? '0',
      ojAmount: fields.ojAmount ?? '0',
      branchIds: fields.branchIds ?? [],
      source: OpexSource.NATIVE,
      sourceCashflowVoucherId: null,
      recurrenceAnchorId: null,
      createdBy: actorId ?? null,
      updatedBy: actorId ?? null,
      extraData: dto.extraData ?? {},
      isDeleted: false,
    });
    this.applyDerived(entity);
    assertNotAutoDepreciation(entity.categoryKey, entity.periodYear);
    await assertNotAutoPayroll(this.repo.manager, entity);
    assertAmounts(entity.amount, entity.ojAmount);
    await assertBranchIdsExist(this.repo.manager, entity.branchIds);
    return this.repo.save(entity);
  }

  async update(
    entity: OperatingExpenseGarage,
    dto: UpdateOperatingExpenseGarageDto,
    actorId?: string,
  ): Promise<OperatingExpenseGarage> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    assertNotAutoCommission(entity.categoryKey, dto.categoryKey);
    assertNotVoucherSourced(entity);
    const fields = toOperatingExpenseGarageFields(dto);
    await assertBranchIdsExist(this.repo.manager, fields.branchIds);
    Object.assign(entity, fields);
    if (dto.extraData !== undefined) {
      entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
    }
    entity.updatedBy = actorId ?? entity.updatedBy ?? null;
    this.applyDerived(entity);
    assertNotAutoDepreciation(entity.categoryKey, entity.periodYear);
    await assertNotAutoPayroll(this.repo.manager, entity);
    assertAmounts(entity.amount, entity.ojAmount);
    return this.repo.save(entity);
  }

  /** Xóa mềm. Dòng sinh từ phiếu chi chỉ xóa qua phiếu gốc. */
  async softDelete(
    entity: OperatingExpenseGarage,
    actorId?: string,
  ): Promise<OperatingExpenseGarage> {
    assertNotVoucherSourced(entity);
    entity.isDeleted = true;
    entity.updatedBy = actorId ?? entity.updatedBy ?? null;
    return this.repo.save(entity);
  }

  private applyDerived(entity: OperatingExpenseGarage): void {
    entity.costGroup = resolveCostGroup(entity.categoryKey);
    entity.periodStart = periodStartOf({
      year: entity.periodYear,
      month: entity.periodMonth,
    });
  }
}
