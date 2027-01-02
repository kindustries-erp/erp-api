import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { AnswerSlipDto } from '../dto/payroll.dto';
import { PayrollSlipService } from '../services/payroll-slip.service';
import { auditPayroll } from './controller.helpers';

interface LoggedIn {
  user: { sub: string };
}

/** Phiếu lương của chính người đăng nhập: không cần quyền `payroll`, không nhận mã nhân viên từ ngoài. */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/my-payslips')
export class MyPayslipsController {
  constructor(private readonly slips: PayrollSlipService) {}

  @ApiOperation({ summary: 'Phiếu lương của tôi, tháng mới trước' })
  @Get()
  mine(@Req() req: LoggedIn) {
    return this.slips.mine(req.user.sub);
  }

  @AuditLog(auditPayroll('ANSWER_SLIP'))
  @ApiOperation({ summary: 'Xác nhận đúng, hoặc báo có sai sót kèm lý do' })
  @Post(':id/answer')
  answer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnswerSlipDto,
    @Req() req: LoggedIn,
  ) {
    return this.slips.answer(id, req.user.sub, dto);
  }
}
