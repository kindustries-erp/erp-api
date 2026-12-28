import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { QueryDebtExcessCasesDto } from '../dto/query-debt-excess-cases.dto';
import { isDebtExcessKind } from '../helpers/ledger-excess.helper';
import { DebtExcessCasesService } from '../services/debt-excess-cases.service';

/** Phiếu tạo ra số thu dư, chi dư, chi vượt phần NCC trên tổng quan công nợ garage v2 (chỉ đọc). */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/debts/overview/excess')
export class DebtsExcessGarageController {
  constructor(private readonly excess: DebtExcessCasesService) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_DEBTS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary:
      'Phiếu thu/chi vượt theo kind: over-collected, over-paid, supplier-excess',
  })
  @Get(':kind/cases')
  excessCases(
    @Param('kind') kind: string,
    @Query() query: QueryDebtExcessCasesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    if (!isDebtExcessKind(kind)) {
      throw new BadRequestException('Loại thu, chi vượt không hợp lệ.');
    }
    return this.excess.findCases({
      kind,
      branchId,
      dateFrom: query.date_from,
      dateTo: query.date_to,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });
  }
}
