import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { DebtDiagnosisGarageService } from '../debt-diagnosis-garage.service';
import {
  AskDebtDiagnosisDto,
  ConfirmBankLineDto,
} from '../dto/debt-diagnosis-request.dto';
import { DebtDiagnosisConfirmationService } from '../services/debt-diagnosis-confirmation.service';

interface RequestWithUser {
  user?: { sub?: string; email?: string };
}

/** Ai xem được công nợ garage thì hỏi và xác nhận được; xác nhận không đổi số liệu công nợ. */
const DEBTS_READ = {
  resource: ErpResource.GARAGE_DEBTS,
  action: ErpAction.READ,
};

const actorOf = (req: RequestWithUser) => ({
  id: req.user?.sub,
  name: req.user?.email,
});

@ApiTags('debt-diagnosis-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/debt-diagnosis-garage')
export class DebtDiagnosisGarageController {
  constructor(
    private readonly service: DebtDiagnosisGarageService,
    private readonly confirmations: DebtDiagnosisConfirmationService,
  ) {}

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary:
      'Hỏi vì sao còn công nợ theo biển số, số phiếu dịch vụ hoặc số tiền (chỉ đọc)',
  })
  @HttpCode(200)
  @Post('ask')
  ask(
    @Body() dto: AskDebtDiagnosisDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.service.ask(dto, branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary: 'Xác nhận dòng tiền đúng là của khách. Không đổi công nợ',
  })
  @Post('confirmations')
  confirm(
    @Body() dto: ConfirmBankLineDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.confirmations.confirm(dto, actorOf(req), branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({ summary: 'Bỏ xác nhận (xóa mềm)' })
  @Delete('confirmations/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.confirmations.remove(id, actorOf(req), branchId);
  }
}
