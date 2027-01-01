import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { AskCaseDto } from '../dto/case-question.dto';
import { CaseQuestionService } from '../services/case-question.service';

/** Chat hỏi đáp phiếu dịch vụ. Chỉ đọc; dùng POST vì câu hỏi có thể chứa tên khách, không để lọt vào URL. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: service lọc theo `branchId` của header ở mọi truy vấn.
@BranchScoped()
@Controller('api/v2/cases-garage')
export class CaseQuestionController {
  constructor(private readonly questions: CaseQuestionService) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Hỏi về phiếu dịch vụ theo biển số, số phiếu, số tiền, tên khách',
  })
  @HttpCode(200)
  @Post('ask')
  ask(
    @Body() dto: AskCaseDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.questions.ask(dto, branchId);
  }
}
