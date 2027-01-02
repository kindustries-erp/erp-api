import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import { ListPaymentsDto, MatchPaymentDto } from '../dto/payroll.dto';
import { requireBranch } from '../helpers/payroll-period.helper';
import { PayrollPaymentService } from '../services/payroll-payment.service';
import {
  actorIdOf,
  auditPayroll,
  canPayroll,
  type RequestWithUser,
} from './controller.helpers';

/** Đối soát lương đã chốt với tiền đã chi. */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({
  record: { table: 'payroll_payments_finance' },
  queryParam: 'branchId',
})
@Controller('api/v2/payroll-finance/payments')
export class PayrollPaymentsController {
  constructor(private readonly payments: PayrollPaymentService) {}

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Lương phải trả, đã trả và phiếu chi kèm gợi ý' })
  @Get()
  list(@Query() query: ListPaymentsDto, @CurrentBranchId() branchId?: string) {
    return this.payments.list(
      query.period,
      requireBranch(query.branchId ?? branchId),
      query.all ?? false,
    );
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('MATCH_PAYMENT'))
  @ApiOperation({ summary: 'Khớp một phiếu chi cho một hoặc nhiều người' })
  @Post()
  match(
    @Body() dto: MatchPaymentDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.payments.match(
      {
        month: dto.period,
        branchId: requireBranch(dto.branchId ?? branchId),
        voucherId: dto.voucherId,
        items: dto.items,
      },
      actorIdOf(req),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('UNMATCH_PAYMENT'))
  @ApiOperation({ summary: 'Bỏ khớp một khoản' })
  @Delete(':id')
  unmatch(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.unmatch(id);
  }
}
