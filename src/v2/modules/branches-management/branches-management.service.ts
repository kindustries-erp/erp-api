import { toPagedList } from '@/common/utils/paginated-result';
import { Injectable } from '@nestjs/common';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { CreateBranchInput, UpdateBranchInput } from './dto/create-branch.dto';
import { toBranchResponse } from './helpers/branch.mapper';
import { BranchManagementCommandService } from './services/branch-management-command.service';
import { BranchUnitService } from './services/branch-unit.service';
import {
  type BranchUnitKey,
  unitKeysOfBranch,
} from './helpers/branch-unit.helper';
import { BranchManagementQueryService } from './services/branch-management-query.service';

@Injectable()
export class BranchesManagementService {
  constructor(
    private readonly query: BranchManagementQueryService,
    private readonly command: BranchManagementCommandService,
    private readonly units: BranchUnitService,
  ) {}

  async findAll(query: PaginationDto, onlyId?: string) {
    const page = await this.query.findAll(query, onlyId);
    const units = page.items.length ? await this.units.findAll() : [];
    return toPagedList(
      page.items.map((item) => ({
        ...toBranchResponse(item),
        unitKeys: unitKeysOfBranch(units, item.id),
      })),
      page.page,
      page.pageSize,
      page.total,
    );
  }

  async findGarageDefault() {
    const { branchId, branchName } = await this.query.findGarageDefault();
    return { id: branchId, name: branchName };
  }

  async setGarageDefault(branchId: string, actorId?: string | null) {
    const saved = await this.units.assign('garage', branchId, actorId);
    return { id: saved.branchId, name: saved.branchName };
  }

  async findUnits() {
    return { items: await this.units.findAll() };
  }

  assignUnit(
    unitKey: BranchUnitKey,
    branchId: string,
    actorId?: string | null,
  ) {
    return this.units.assign(unitKey, branchId, actorId);
  }

  async create(body: CreateBranchInput) {
    const result = await this.command.create(body);
    return { data: toBranchResponse(result.data), message: result.message };
  }

  async update(id: string, body: UpdateBranchInput) {
    const result = await this.command.update(id, body);
    return {
      data: result.data ? toBranchResponse(result.data) : null,
      message: result.message,
    };
  }

  remove(id: string) {
    return this.command.remove(id);
  }
}
