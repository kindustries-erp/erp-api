import { Injectable, NotFoundException } from '@nestjs/common';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import { ChartOfAccount } from './entities/chart-of-account.entity';
import { CreateChartOfAccountDto } from './dto/create-chart-of-account.dto';
import { QueryChartOfAccountDto } from './dto/query-chart-of-account.dto';
import { UpdateChartOfAccountDto } from './dto/update-chart-of-account.dto';
import { toChartOfAccountResponse } from './helpers/chart-of-account.mapper';
import { ChartOfAccountCommandService } from './services/chart-of-account-command.service';
import { ChartOfAccountQueryService } from './services/chart-of-account-query.service';

/** Facade của module: điều phối query/command và luôn trả response DTO, không lộ entity. */
@Injectable()
export class ChartOfAccountsManagementService {
  constructor(
    private readonly query: ChartOfAccountQueryService,
    private readonly command: ChartOfAccountCommandService,
  ) {}

  async findAll(dto: QueryChartOfAccountDto) {
    const page = await this.query.findAll(dto);
    return toPaginatedResult(
      page.items.map((item) => toChartOfAccountResponse(item)),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
    );
  }

  async findOptions(isActive?: string) {
    const rows = await this.query.findOptions(
      isActive === 'true' ? true : isActive === 'false' ? false : undefined,
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        accountCode: row.accountCode,
        accountName: row.accountName,
        accountType: row.accountType,
        parentId: row.parentId ?? null,
        isActive: row.isActive,
      })),
    };
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
    );
  }

  async findOne(id: string) {
    const entity = await this.requireById(id);
    return {
      message: 'Lấy thông tin thành công',
      data: toChartOfAccountResponse(entity),
    };
  }

  async create(dto: CreateChartOfAccountDto) {
    const saved = await this.command.create(dto);
    return this.respond(saved.id, 'Tạo thành công');
  }

  async update(id: string, dto: UpdateChartOfAccountDto) {
    await this.command.update(id, dto);
    return this.respond(id, 'Cập nhật thành công');
  }

  async remove(id: string) {
    const saved = await this.command.softDelete(id);
    return {
      message: 'Xóa thành công',
      data: toChartOfAccountResponse(saved),
    };
  }

  private async respond(id: string, message: string) {
    return {
      message,
      data: toChartOfAccountResponse(await this.requireById(id)),
    };
  }

  private async requireById(id: string): Promise<ChartOfAccount> {
    const entity = await this.query.findById(id);
    if (!entity) {
      throw new NotFoundException('Tài khoản kế toán không tồn tại');
    }
    return entity;
  }
}
