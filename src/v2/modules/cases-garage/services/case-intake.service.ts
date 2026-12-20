import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { applyBranchScope } from '@/v2/core/platform/branches';
import { runInOptionalTransaction } from '@/v2/core/platform/base/helpers/run-in-optional-transaction.util';
import type { CreateCaseDto, UpdateCaseDto } from '../dto/case-write.dto';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { normalizePlate, PLATE_SQL } from '../helpers/case-workshop-plate';
import { CaseCommandService } from './case-command.service';

export interface CaseCreateOutcome {
  case: CaseGarage;
  /** `true`: dùng lại phiếu Tiếp nhận cùng biển số và chuyển sang Báo giá, không tạo phiếu mới. */
  promoted: boolean;
}

/**
 * Bảng tiến độ xưởng chỉ là một cách xem phiếu dịch vụ (`cases_garage`), nên mỗi xe đang ở xưởng
 * là một phiếu. Tạo phiếu dịch vụ gặp phiếu Tiếp nhận cùng biển số (ví dụ xe thêm bằng "Thêm xe mới"
 * trên bảng xưởng) thì dùng lại phiếu đó và chuyển sang Báo giá, không ra phiếu thứ hai.
 * Khóa theo biển số cùng khóa với "Thêm xe mới" để hai thao tác không chen nhau.
 */
@Injectable()
export class CaseIntakeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
  ) {}

  /**
   * Tạo phiếu dịch vụ: có phiếu Tiếp nhận cùng biển số thì gộp vào (giữ mã phiếu đang có),
   * không thì tạo mới ở Báo giá. Phiếu Báo giá hay Đang sửa cùng biển không chặn (Nhân bản dùng lối này).
   */
  createOrPromote(
    branchId: string | undefined,
    dto: CreateCaseDto,
    actorId: string,
    outer?: EntityManager,
  ): Promise<CaseCreateOutcome> {
    return runInOptionalTransaction(this.dataSource, outer, async (m) => {
      const open = await this.lockOpenIntake(m, branchId, dto.licensePlate);
      if (open) {
        return {
          case: await this.promote(m, branchId, open, dto, actorId),
          promoted: true,
        };
      }
      const created = await this.cases.create(dto.branchId, dto, actorId, m);
      return { case: created, promoted: false };
    });
  }

  /** Ghi dữ liệu form lên phiếu Tiếp nhận rồi chuyển sang Báo giá. Mã phiếu giữ nguyên. */
  async promote(
    m: EntityManager,
    branchId: string | undefined,
    current: CaseGarage,
    dto: CreateCaseDto,
    actorId: string,
  ): Promise<CaseGarage> {
    await this.applyIntakeData(m, branchId, current, dto);
    return this.cases.updateStatus(
      branchId,
      current.id,
      CaseStatus.QUOTED,
      actorId,
      m,
    );
  }

  private applyIntakeData(
    m: EntityManager,
    branchId: string | undefined,
    current: CaseGarage,
    dto: CreateCaseDto,
  ): Promise<CaseGarage> {
    const { caseCode: _code, branchId: _branch, extraData, ...rest } = dto;
    const patch: UpdateCaseDto = {
      ...rest,
      // `extraData` ghi đè cả object: gộp để giữ dấu vết phiếu tiếp nhận và field khác đã có.
      extraData: { ...(current.extraData ?? {}), ...(extraData ?? {}) },
    };
    return this.cases.update(branchId, current.id, patch, m);
  }

  /** Phiếu NATIVE đang Tiếp nhận, có trên bảng xưởng, cùng biển số (chuẩn hóa), trong chi nhánh nếu có. */
  private async lockOpenIntake(
    m: EntityManager,
    branchId: string | undefined,
    plate: string | undefined,
  ): Promise<CaseGarage | null> {
    const key = normalizePlate(plate);
    if (!key) return null;
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `workshop:${key}`,
    ]);
    const qb = m
      .getRepository(CaseGarage)
      .createQueryBuilder('c')
      .where('c.is_deleted = false')
      .andWhere('c.external_deleted_at IS NULL')
      .andWhere('c.origin = :origin', { origin: CaseOrigin.NATIVE })
      .andWhere('c.status = :status', { status: CaseStatus.INTAKE })
      .andWhere('c.workshop_tracked_at IS NOT NULL')
      .andWhere(`${PLATE_SQL} = :key`, { key })
      .orderBy('c.created_at', 'DESC');
    applyBranchScope(qb, 'c', branchId);
    return qb.setLock('pessimistic_write').getOne();
  }
}
