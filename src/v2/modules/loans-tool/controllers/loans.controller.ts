import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PersonalScopeGuard } from '@/auth/guards/personal-scope.guard';
import { AuditLog } from '@/v2/core/platform/audit';
import { LoansService } from '../loans.service';
import {
  BatchCreateLoansDto,
  CashflowProjectionResponseDto,
  CreateLoanDto,
  LoanListResponseDto,
  LoanResponseDto,
  QueryLoanDto,
  RecordPaymentDto,
  UpdateLoanDto,
  UpdatePaymentDto,
} from '../dto';

interface RequestWithUser {
  user?: { sub?: string };
}

@ApiTags('loans')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PersonalScopeGuard)
@AuditLog({ skip: true })
@Controller('api/v2/loans-tool')
export class LoansController {
  constructor(private readonly loansService: LoansService) {}

  @Get()
  @ApiOkResponse({ type: LoanListResponseDto })
  @ApiOperation({ summary: 'Lấy danh sách các khoản vay cá nhân' })
  findAll(
    @Query() query: QueryLoanDto,
    @Req() req?: RequestWithUser,
  ): Promise<LoanListResponseDto> {
    return this.loansService.findAll(query, req?.user?.sub);
  }

  @Get('column-options')
  @ApiOperation({
    summary: 'Gợi ý giá trị của một cột, áp dụng bộ lọc các cột khác',
  })
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
    @Query('deleted') deleted?: string,
    @Req() req?: RequestWithUser,
  ) {
    return this.loansService.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
      deleted === 'only' ? 'only' : undefined,
      req?.user?.sub,
    );
  }

  @Get('cashflow/projection')
  @ApiOperation({
    summary: 'Dự toán dòng tiền trả nợ tương lai hoặc toàn kỳ đa khoản vay',
  })
  getCashflowProjection(
    @Query('includeAllPeriods') includeAllPeriods?: string,
    @Req() req?: RequestWithUser,
  ): Promise<CashflowProjectionResponseDto> {
    return this.loansService.getCashflowProjection(
      includeAllPeriods === 'true' || includeAllPeriods === '1',
      req?.user?.sub,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết khoản vay kèm bảng phân kỳ' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto> {
    return this.loansService.findOne(id, req?.user?.sub);
  }

  @Post()
  @ApiOperation({ summary: 'Tạo mới hợp đồng vay cá nhân' })
  create(
    @Body() dto: CreateLoanDto,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto> {
    return this.loansService.create(dto, req?.user?.sub);
  }

  @Post('batch')
  @ApiOperation({ summary: 'Tạo hàng loạt hợp đồng vay (Batch)' })
  createBatch(
    @Body() dto: BatchCreateLoansDto,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto[]> {
    return this.loansService.createBatch(dto.loans, req?.user?.sub);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật thông tin khoản vay cá nhân' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLoanDto,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto> {
    return this.loansService.update(id, dto, req?.user?.sub);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa mềm khoản vay cá nhân' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<void> {
    return this.loansService.remove(id, req?.user?.sub);
  }

  @Delete(':id/permanent')
  @ApiOperation({
    summary: 'Xóa cứng khoản vay đã xóa mềm (chặn khi có lịch sử thanh toán)',
  })
  hardDelete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<{ id: string }> {
    return this.loansService.hardDelete(id, req?.user?.sub);
  }

  @Post(':id/payments')
  @ApiOperation({ summary: 'Ghi nhận thanh toán kỳ của khoản vay' })
  recordPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto> {
    return this.loansService.recordPayment(id, dto, req?.user?.sub);
  }

  @Patch(':id/payments/:paymentId')
  @ApiOperation({ summary: 'Cập nhật bản ghi thanh toán của khoản vay' })
  updatePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: UpdatePaymentDto,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto> {
    return this.loansService.updatePayment(id, paymentId, dto, req?.user?.sub);
  }

  @Delete(':id/payments/:paymentId')
  @ApiOperation({ summary: 'Xóa bản ghi thanh toán của khoản vay' })
  deletePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Req() req?: RequestWithUser,
  ): Promise<LoanResponseDto> {
    return this.loansService.deletePayment(id, paymentId, req?.user?.sub);
  }
}
