import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PeriodCompareDto } from '@/common/dto/period-compare.dto';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { InvoiceOverviewResponseDto } from '../dto/invoice-overview.dto';
import { InvoiceOverviewService } from '../services/invoice-overview.service';

@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: mọi truy vấn tổng quan lọc theo chi nhánh từ header.
@BranchScoped()
@Controller('api/v2/invoices')
export class InvoiceOverviewController {
  constructor(private readonly service: InvoiceOverviewService) {}

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Tổng quan hóa đơn theo kỳ: bán ra, mua vào, VAT, đối tác lớn',
  })
  @ApiOkResponse({ type: InvoiceOverviewResponseDto })
  @Get('overview')
  overview(
    @Query() period: PeriodCompareDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.service.overview(period, branchId);
  }
}
