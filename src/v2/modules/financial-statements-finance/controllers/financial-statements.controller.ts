import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import {
  BranchScoped,
  StrictBranchId,
} from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CreateOpeningBalanceDto } from '../dto/create-opening-balance.dto';
import {
  QueryStatementYearDto,
  QueryTrialBalanceDto,
} from '../dto/query-financial-statement.dto';
import { FinancialStatementsFinanceFacade } from '../financial-statements-finance.facade';

const READ = { resource: ErpResource.JOURNAL_ENTRIES, action: ErpAction.READ };
const CREATE = {
  resource: ErpResource.JOURNAL_ENTRIES,
  action: ErpAction.CREATE,
};

interface RequestWithUser {
  user?: { sub?: string };
}

/** Báo cáo tài chính V2 (chỉ đọc): cân đối số phát sinh, B02, B01 theo TT200/TT133. */
@ApiTags('financial-statements-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/financial-statements-finance')
export class FinancialStatementsController {
  constructor(private readonly facade: FinancialStatementsFinanceFacade) {}

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Bảng cân đối số phát sinh theo TK (gộp TK con lên TK gốc)',
  })
  @BranchScoped({ queryParam: 'branchId' })
  @Get('trial-balance')
  async trialBalance(
    @Query() q: QueryTrialBalanceDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return { data: await this.facade.trialBalance(q, branchId) };
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Báo cáo kết quả hoạt động kinh doanh (B02) theo tháng',
  })
  @BranchScoped({ queryParam: 'branchId' })
  @Get('b02')
  async b02(
    @Query() q: QueryStatementYearDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return { data: await this.facade.b02(q, branchId) };
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Bảng cân đối kế toán (B01): số đầu năm và cuối từng tháng',
  })
  @BranchScoped({ queryParam: 'branchId' })
  @Get('b01')
  async b01(
    @Query() q: QueryStatementYearDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return { data: await this.facade.b01(q, branchId) };
  }

  @RequirePermissions(CREATE)
  @AuditLog({ actionType: 'CREATE_OPENING_BALANCE' })
  @ApiOperation({
    summary: 'Tạo bút toán số dư đầu kỳ (chờ duyệt, duyệt như bút toán thường)',
  })
  @BranchScoped()
  @Post('opening-balances')
  async createOpeningBalance(
    @Body() dto: CreateOpeningBalanceDto,
    @Req() req: RequestWithUser,
    @StrictBranchId() scope: string | undefined,
  ) {
    // Khóa chi nhánh: dòng chưa chọn chi nhánh nhận chi nhánh đang khóa (dòng chi nhánh khác đã bị guard chặn).
    if (scope) {
      for (const line of dto.lines) line.branchId ??= scope;
    }
    return {
      data: await this.facade.createOpeningBalance(dto, req.user?.sub ?? null),
      message: 'Đã tạo bút toán số dư đầu kỳ, chờ duyệt',
    };
  }
}
