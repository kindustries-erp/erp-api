import { toPagedList } from '@/common/utils/paginated-result';
import { Injectable } from '@nestjs/common';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { CreateBranchInput, UpdateBranchInput } from './dto/create-branch.dto';
import { toBranchResponse } from './helpers/branch.mapper';
import { BranchManagementCommandService } from './services/branch-management-command.service';
import { BranchManagementQueryService } from './services/branch-management-query.service';

@Injectable()
export class BranchesManagementService {
  constructor(
    private readonly query: BranchManagementQueryService,
    private readonly command: BranchManagementCommandService,
  ) {}

  async findAll(query: PaginationDto, onlyId?: string) {
    const page = await this.query.findAll(query, onlyId);
    return toPagedList(
      page.items.map((item) => toBranchResponse(item)),
      page.page,
      page.pageSize,
      page.total,
    );
  }

  async findGarageDefault() {
    const { branchId, branchName } = await this.query.findGarageDefault();
    return { id: branchId, name: branchName };
  }

  async setGarageDefault(branchId: string) {
    const saved = await this.command.setGarageDefault(branchId);
    return { id: saved.branchId, name: saved.branchName };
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
