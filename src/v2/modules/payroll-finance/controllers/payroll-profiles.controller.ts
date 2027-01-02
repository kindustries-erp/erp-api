import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { xlsxImportUploadOptions } from '@/v2/core/engines/xlsx';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  ImportPayrollDto,
  PayrollPeriodDto,
  ProfileHistoryDto,
  SaveProfileDto,
} from '../dto/payroll.dto';
import { requireBranch } from '../helpers/payroll-period.helper';
import { PayrollProfileImportService } from '../import/payroll-profile-import.service';
import { PayrollProfileService } from '../services/payroll-profile.service';
import {
  actorOf,
  auditPayroll,
  canPayroll,
  type RequestWithUser,
  sendXlsx,
} from './controller.helpers';

/** Hồ sơ lương của nhân viên, theo chi nhánh trả lương và tháng hiệu lực. */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({
  record: { table: 'payroll_profiles_finance' },
  queryParam: 'branchId',
})
@Controller('api/v2/payroll-finance/profiles')
export class PayrollProfilesController {
  constructor(
    private readonly profiles: PayrollProfileService,
    private readonly importer: PayrollProfileImportService,
  ) {}

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({
    summary: 'Nhân viên của chi nhánh và hồ sơ lương trong tháng',
  })
  @Get()
  list(@Query() query: PayrollPeriodDto, @CurrentBranchId() branchId?: string) {
    return this.profiles.list(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Các lần đổi lương của một nhân viên' })
  @Get('history')
  history(@Query() query: ProfileHistoryDto, @Req() req: RequestWithUser) {
    return this.profiles.history(
      query.employeeId,
      actorOf(req).allowedBranchIds,
    );
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('SAVE_PROFILE'))
  @ApiOperation({ summary: 'Thêm hoặc sửa hồ sơ lương từ một tháng' })
  @Put()
  save(@Body() dto: SaveProfileDto, @Req() req: RequestWithUser) {
    return this.profiles.save(dto, actorOf(req));
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('DELETE_PROFILE'))
  @ApiOperation({ summary: 'Xóa một bản hồ sơ lương chưa dùng để chốt' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.profiles.remove(id, actorOf(req));
  }

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Tải file Excel đã điền sẵn nhân viên' })
  @Get('template')
  async template(
    @Query() query: PayrollPeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.importer.template(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
    sendXlsx(res, `Ho_so_luong_${query.period}`, buffer);
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('IMPORT_PROFILES'))
  @ApiOperation({ summary: 'Nạp từ Excel; dryRun=true chỉ kiểm tra' })
  @ApiConsumes('multipart/form-data')
  @Post('import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))
  import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query() query: ImportPayrollDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    if (!file) throw new BadRequestException('Vui lòng chọn file');
    return this.importer.import(file, query.dryRun ?? false, {
      month: query.period,
      branchId: requireBranch(query.branchId ?? branchId),
      actor: actorOf(req),
    });
  }
}
