import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import {
  BranchScoped,
  BranchScopeRestricted,
} from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { QueryJournalEntryDto } from '../dto/query-journal-entry.dto';
import { UpdateJournalEntryDto } from '../dto/update-journal-entry.dto';
import { JournalEntryCommandService } from '../services/journal-entry-command.service';
import { JournalEntryQueryService } from '../services/journal-entry-query.service';

const can = (action: ErpAction) => ({
  resource: ErpResource.JOURNAL_ENTRIES,
  action,
});

/** Nhật ký chung V2. Duyệt, từ chối, hủy nằm ở `posting-flow-finance`. */
@ApiTags('api/v2/journal-entries-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: danh sách lọc theo header, route `:id` kiểm chi nhánh của bút toán.
@BranchScoped({ record: { table: 'journal_entries_finance' } })
@Controller('api/v2/journal-entries-finance')
export class JournalEntryController {
  constructor(
    private readonly query: JournalEntryQueryService,
    private readonly command: JournalEntryCommandService,
  ) {}

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách bút toán' })
  @Get()
  findAll(
    @Query() query: QueryJournalEntryDto,
    @CurrentBranchId() branchId: string | undefined,
    @BranchScopeRestricted() strictBranch: boolean,
  ) {
    return this.query.findAll(query, branchId, strictBranch);
  }

  // Đặt trước `:id`
  @RequirePermissions(can(ErpAction.READ))
  @Get('column-options')
  columnOptions(
    @CurrentBranchId() branchId: string | undefined,
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
    @BranchScopeRestricted() strictBranch = false,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
      branchId,
      strictBranch,
    );
  }

  @RequirePermissions(can(ErpAction.READ))
  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return { message: 'OK', data: await this.query.findOne(id) };
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog({ actionType: 'UPDATE_JOURNAL' })
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateJournalEntryDto,
  ) {
    await this.command.update(id, dto);
    return { message: 'Đã lưu bút toán', data: await this.query.findOne(id) };
  }

  @RequirePermissions(can(ErpAction.DELETE))
  @AuditLog({ actionType: 'DELETE_JOURNAL' })
  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.command.softDelete(id);
    return { message: 'Đã xóa bút toán chờ duyệt' };
  }
}
