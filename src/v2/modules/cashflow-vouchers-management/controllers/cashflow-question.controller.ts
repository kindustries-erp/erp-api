import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { AskCashflowDto } from '../dto/cashflow-question.dto';
import { CashflowQuestionService } from '../services/cashflow-question.service';

/** Chat hỏi đáp dòng tiền. Chỉ đọc; dùng POST vì câu hỏi có thể chứa tên khách, không để lọt vào URL. */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: service lọc theo `branchId` của header ở mọi truy vấn.
@BranchScoped()
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowQuestionController {
  constructor(private readonly questions: CashflowQuestionService) {}

  @RequireAnyPermissions(
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
    { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.READ },
  )
  @ApiOperation({
    summary: 'Hỏi về dòng tiền theo số tiền, ngày, mã, hóa đơn, đối tác',
  })
  @HttpCode(200)
  @Post('ask')
  ask(
    @Body() dto: AskCashflowDto,
    @Req() req: { user?: { sub?: string } },
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.questions.ask(
      { userId: req.user?.sub ?? '', branchId },
      dto.question,
    );
  }
}
