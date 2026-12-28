import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PeriodCompareDto } from '@/common/dto/period-compare.dto';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  QueryCashflowPartnerDetailDto,
  QueryCashflowPartnersDto,
} from '../dto/cashflow-overview.dto';
import { CashflowOverviewFacade } from '../cashflow-overview.facade';

interface RequestWithUser {
  user?: { sub?: string };
}

const READ_ANY = [
  { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
  { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.READ },
];

/** Tổng quan dòng tiền và dòng tiền theo đối tượng. Đăng ký trước controller có `GET :id`. */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: mọi truy vấn lọc theo chi nhánh của TK ngân hàng / sổ quỹ như báo cáo B03.
@BranchScoped()
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowOverviewController {
  constructor(private readonly facade: CashflowOverviewFacade) {}

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({
    summary: 'Tổng quan dòng tiền theo kỳ: số dư, thu chi, mục đích, tài khoản',
  })
  @Get('overview')
  overview(
    @Query() q: PeriodCompareDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.overview({ userId: req.user?.sub ?? '', branchId }, q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Dòng tiền theo đối tượng (tìm, lọc, phân trang)' })
  @Get('partners')
  partners(
    @Query() q: QueryCashflowPartnersDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.partners({ userId: req.user?.sub ?? '', branchId }, q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Thu chi 12 tháng và số tài khoản của đối tượng' })
  @Get('partners/detail')
  partnerDetail(
    @Query() q: QueryCashflowPartnerDetailDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.partnerDetail(
      { userId: req.user?.sub ?? '', branchId },
      q,
    );
  }
}
