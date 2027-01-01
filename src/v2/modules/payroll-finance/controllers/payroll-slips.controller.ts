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
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  PaperSlipDto,
  PayrollPeriodDto,
  SendSlipsDto,
} from '../dto/payroll.dto';
import { requireBranch } from '../helpers/payroll-period.helper';
import { PayrollSlipService } from '../services/payroll-slip.service';
import {
  actorIdOf,
  auditPayroll,
  canPayroll,
  type RequestWithUser,
} from './controller.helpers';

/** Gửi phiếu lương và theo dõi xác nhận của nhân viên. */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ queryParam: 'branchId' })
@Controller('api/v2/payroll-finance/slips')
export class PayrollSlipsController {
  constructor(private readonly slips: PayrollSlipService) {}

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Tình trạng phiếu lương từng người trong tháng' })
  @Get()
  list(@Query() query: PayrollPeriodDto, @CurrentBranchId() branchId?: string) {
    return this.slips.list(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('SEND_SLIPS'))
  @ApiOperation({ summary: 'Gửi hoặc gửi lại phiếu lương' })
  @Post('send')
  send(
    @Body() dto: SendSlipsDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.slips.send(
      {
        month: dto.period,
        branchId: requireBranch(dto.branchId ?? branchId),
        employeeIds: dto.employeeIds,
        reply: dto.reply,
      },
      actorIdOf(req),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('CONFIRM_SLIP_ON_PAPER'))
  @ApiOperation({ summary: 'Ghi nhận nhân viên đã ký phiếu giấy' })
  @Post('paper')
  paper(
    @Body() dto: PaperSlipDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.slips.confirmOnPaper(
      dto.period,
      requireBranch(dto.branchId ?? branchId),
      dto.employeeId,
      actorIdOf(req),
    );
  }
}
