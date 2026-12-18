import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreatePostingRuleDto,
  UpdatePostingRuleDto,
} from '../dto/posting-rule.dto';
import { QueryPostingRuleDto } from '../dto/query-posting-rule.dto';
import { PostingRuleCommandService } from '../services/posting-rule-command.service';
import { PostingRuleCoverageService } from '../services/posting-rule-coverage.service';
import { PostingRuleQueryService } from '../services/posting-rule-query.service';

const can = (action: ErpAction) => ({
  resource: ErpResource.ACCOUNTING_CONFIGS,
  action,
});

@ApiTags('api/v2/posting-rules-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/posting-rules-finance')
export class PostingRuleController {
  constructor(
    private readonly query: PostingRuleQueryService,
    private readonly command: PostingRuleCommandService,
    private readonly coverage: PostingRuleCoverageService,
  ) {}

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách quy tắc hạch toán' })
  @Get()
  findAll(@Query() query: QueryPostingRuleDto) {
    return this.query.findAll(query);
  }

  // Đặt trước `:id`
  @RequirePermissions(can(ErpAction.READ))
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
    );
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Phân loại chưa có quy tắc hạch toán' })
  @Get('coverage')
  async findMissing() {
    return { message: 'OK', data: await this.coverage.findMissing() };
  }

  @RequirePermissions(can(ErpAction.READ))
  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return { message: 'OK', data: await this.query.findOne(id) };
  }

  @RequirePermissions(can(ErpAction.CREATE))
  @AuditLog({ actionType: 'CREATE_POSTING_RULE' })
  @Post()
  async create(@Body() dto: CreatePostingRuleDto) {
    const id = await this.command.create(dto);
    return { message: 'Đã tạo quy tắc', data: await this.query.findOne(id) };
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog({ actionType: 'UPDATE_POSTING_RULE' })
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePostingRuleDto,
  ) {
    await this.command.update(id, dto);
    return { message: 'Đã lưu quy tắc', data: await this.query.findOne(id) };
  }

  @RequirePermissions(can(ErpAction.DELETE))
  @AuditLog({ actionType: 'DELETE_POSTING_RULE' })
  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.command.softDelete(id);
    return { message: 'Đã xóa quy tắc' };
  }
}
