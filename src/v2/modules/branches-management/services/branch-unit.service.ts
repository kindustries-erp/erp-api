import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BranchManagement } from '../entities/branch-management.entity';
import { BranchUnit } from '../entities/branch-unit.entity';
import {
  type BranchUnitFields,
  type BranchUnitKey,
  readBranchUnits,
} from '../helpers/branch-unit.helper';

/** Gắn chi nhánh cho nhóm đơn vị (Garage, Đào Trí, Lê Văn Lương) và đọc lại để menu, sơ đồ dùng. */
@Injectable()
export class BranchUnitService {
  constructor(
    @InjectRepository(BranchManagement)
    private readonly repository: Repository<BranchManagement>,
  ) {}

  findAll(): Promise<BranchUnitFields[]> {
    return readBranchUnits(this.repository.manager);
  }

  async assign(
    unitKey: BranchUnitKey,
    branchId: string,
    actorId?: string | null,
  ): Promise<BranchUnitFields> {
    return this.repository.manager.transaction(async (m) => {
      // Khóa theo thứ tự id: hai người cùng đổi thì lần lượt, không đụng unique index.
      const branches = await m.find(BranchManagement, {
        where: { isDeleted: false },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const target = branches.find((b) => b.id === branchId);
      if (!target) throw new BadRequestException('Chi nhánh không tồn tại.');
      if (!target.isActive) {
        throw new BadRequestException(
          `Chi nhánh ${target.name} đã ngưng hoạt động, không chọn được.`,
        );
      }
      await m.upsert(
        BranchUnit,
        {
          unitKey,
          branchId,
          updatedBy: actorId ?? null,
          updatedAt: new Date(),
        },
        ['unitKey'],
      );
      if (unitKey === 'garage' && !target.isGarageDefault) {
        // Ghi song song cờ cũ để quay lui được; không còn là nguồn đọc.
        await m.update(
          BranchManagement,
          { isGarageDefault: true },
          { isGarageDefault: false },
        );
        await m.update(BranchManagement, branchId, { isGarageDefault: true });
      }
      return { unitKey, branchId, branchName: target.name };
    });
  }
}
