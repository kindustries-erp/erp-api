import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UserAuditContext } from '@/v2/modules/users-management/helpers/audit-context';
import { UsersManagementService } from '@/v2/modules/users-management/users-management.service';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import { EmployeeManagement } from './entities/employee-management.entity';
import { CreateEmployeeManagementDto } from './dto/create-employee-management.dto';
import { UpdateEmployeeManagementDto } from './dto/update-employee-management.dto';
import { UpdateEmployeeStatusDto } from './dto/update-employee-status.dto';
import { QueryEmployeeManagementDto } from './dto/query-employee-management.dto';
import { toEmployeeManagementResponse } from './helpers/employee-management.mapper';
import { nextEmployeeCode } from './helpers/employee-code.helper';
import { EmployeeCommandService } from './services/employee-command.service';
import { EmployeeQueryService } from './services/employee-query.service';

/** Facade của module Employees Management: điều phối query/command, sinh mã và luôn trả response DTO, không lộ entity. */
@Injectable()
export class EmployeesManagementService {
  constructor(
    private readonly query: EmployeeQueryService,
    private readonly command: EmployeeCommandService,
    private readonly users: UsersManagementService,
  ) {}

  async findAll(dto: QueryEmployeeManagementDto) {
    const page = await this.query.findAll(dto);
    const linked = await this.query.findLinkedUsers(
      page.items.map((item) => item.userId ?? ''),
    );
    const branches = await this.query.findBranches(page.items);
    const banks = await this.query.findBanks(page.items);
    return toPaginatedResult(
      page.items.map((item) =>
        toEmployeeManagementResponse(
          item,
          linked.get(item.userId ?? '') ?? null,
          branches,
          banks,
        ),
      ),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
    scopeBranchId?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
      scopeBranchId,
    );
  }

  /** Mã dự kiến kế tiếp (NV-001...), chỉ để tham khảo; mã thật cấp lúc tạo. */
  async getNextCode(): Promise<{ nextCode: string }> {
    return { nextCode: nextEmployeeCode(await this.query.findAllCodes()) };
  }

  async findOne(id: string) {
    const entity = await this.requireById(id);
    return {
      message: 'Lấy thông tin thành công',
      data: await this.toResponse(entity),
    };
  }

  /** CCCD đầy đủ; controller chỉ cho người có quyền cập nhật. */
  async getNationalId(id: string) {
    const value = await this.query.findNationalId(id);
    if (value === undefined) this.throwNotFound(id);
    return { message: 'Lấy thông tin thành công', data: { nationalId: value } };
  }

  /** Mã nhân viên do command tự sinh trong transaction có khóa, client không gửi mã. */
  async create(dto: CreateEmployeeManagementDto) {
    if (dto.nationalId)
      await this.command.assertNationalIdAvailable(dto.nationalId);

    const created = await this.command.create(dto);
    const entity = await this.requireById(created.id);
    return { message: 'Tạo thành công', data: await this.toResponse(entity) };
  }

  async update(
    id: string,
    dto: UpdateEmployeeManagementDto,
    ctx: UserAuditContext,
  ) {
    const entity = await this.requireById(id);
    this.assertNotLeavingSelf(entity, dto.status, ctx);
    if (dto.nationalId) {
      await this.command.assertNationalIdAvailable(dto.nationalId, id);
    }

    await this.command.update(entity, dto);
    await this.lockAccountIfLeft(entity, ctx);
    const reloaded = await this.requireById(id);
    return {
      message: 'Cập nhật thành công',
      data: await this.toResponse(reloaded),
    };
  }

  async updateStatus(
    id: string,
    dto: UpdateEmployeeStatusDto,
    ctx: UserAuditContext,
  ) {
    const entity = await this.requireById(id);
    this.assertNotLeavingSelf(entity, dto.status, ctx);
    await this.command.setStatus(entity, dto.status);
    await this.lockAccountIfLeft(entity, ctx);
    const reloaded = await this.requireById(id);
    return {
      message: 'Cập nhật trạng thái thành công',
      data: await this.toResponse(reloaded),
    };
  }

  async remove(id: string) {
    const entity = await this.requireById(id);
    if (entity.userId) {
      throw new ConflictException(
        'Nhân viên đang liên kết tài khoản, hãy gỡ liên kết trước khi xóa',
      );
    }
    const saved = await this.command.softDelete(entity);
    return { message: 'Xóa thành công', data: await this.toResponse(saved) };
  }

  /** Người đang đăng nhập không tự chuyển mình sang nghỉ việc (tài khoản đang dùng sẽ bị khóa). */
  private assertNotLeavingSelf(
    entity: EmployeeManagement,
    status: string | undefined,
    ctx: UserAuditContext,
  ): void {
    if (
      status === 'INACTIVE' &&
      entity.status !== 'INACTIVE' &&
      entity.userId &&
      entity.userId === ctx.actorUserId
    ) {
      throw new BadRequestException(
        'Không thể chuyển chính mình sang nghỉ việc vì tài khoản đang dùng sẽ bị khóa',
      );
    }
  }

  /**
   * Nhân viên đang nghỉ việc thì tài khoản liên kết phải bị khóa. Xét theo trạng thái sau khi lưu (không theo
   * lần đổi), nên gọi lại sau một lần lỗi vẫn khóa được. Đi làm lại không tự mở tài khoản.
   */
  private async lockAccountIfLeft(
    entity: EmployeeManagement,
    ctx: UserAuditContext,
  ): Promise<void> {
    if (entity.status === 'INACTIVE' && entity.userId) {
      await this.users.deactivateForEmployee(entity.id, ctx);
    }
  }

  private async toResponse(entity: EmployeeManagement) {
    const linked = await this.query.findLinkedUsers(
      entity.userId ? [entity.userId] : [],
    );
    const branches = await this.query.findBranches([entity]);
    const banks = await this.query.findBanks([entity]);
    return toEmployeeManagementResponse(
      entity,
      entity.userId ? (linked.get(entity.userId) ?? null) : null,
      branches,
      banks,
    );
  }

  private async requireById(id: string): Promise<EmployeeManagement> {
    const entity = await this.query.findById(id);
    if (!entity) this.throwNotFound(id);
    return entity as EmployeeManagement;
  }

  private throwNotFound(id: string): never {
    throw new NotFoundException(`Không tìm thấy nhân viên với id ${id}`);
  }
}
