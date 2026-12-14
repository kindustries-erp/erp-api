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

import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import {
  CreateClassificationRuleDto,
  QueryClassificationRuleDto,
  UpdateClassificationRuleDto,
} from '@/v2/core/chart-of-accounts-core';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';
import { CashflowRuleCommandService } from '../services/cashflow-rule-command.service';
import { CashflowRuleQueryService } from '../services/cashflow-rule-query.service';

/** Quyền đọc sao kê NH hoặc sổ quỹ. */
const READ_ANY = [
  { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
  { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.READ },
];

/** Quy tắc "phân loại → tài khoản kế toán". Đăng ký trước controller có `GET :id`. */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-vouchers-management/account-mappings')
export class CashflowAccountMappingController {
  constructor(
    private readonly query: CashflowRuleQueryService,
    private readonly command: CashflowRuleCommandService,
  ) {}

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Danh sách quy tắc ánh xạ tài khoản' })
  @Get()
  findAll(@Query() query: QueryClassificationRuleDto) {
    return this.query.findAll(query);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo quy tắc ánh xạ tài khoản' })
  @Post()
  create(@Body() dto: CreateClassificationRuleDto) {
    return this.command.create(dto);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật quy tắc ánh xạ tài khoản' })
  @Patch(':ruleId')
  update(
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
    @Body() dto: UpdateClassificationRuleDto,
  ) {
    return this.command.update(ruleId, dto);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Xóa mềm quy tắc ánh xạ tài khoản' })
  @Delete(':ruleId')
  remove(@Param('ruleId', ParseUUIDPipe) ruleId: string) {
    return this.command.remove(ruleId);
  }
}
