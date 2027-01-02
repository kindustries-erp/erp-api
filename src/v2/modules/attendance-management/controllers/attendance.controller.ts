import {
  BadRequestException,
  Body,
  Controller,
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
import {
  XLSX_CONTENT_TYPE,
  xlsxImportUploadOptions,
} from '@/v2/core/engines/xlsx';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  AttendancePeriodDto,
  ImportAttendanceDto,
  ReopenSheetDto,
  SaveCellsDto,
  StandardDaysDto,
} from '../dto/attendance.dto';
import { requireBranch } from '../helpers/attendance-sheet.helper';
import { AttendanceImportService } from '../import/attendance-import.service';
import { AttendanceCommandService } from '../services/attendance-command.service';
import { AttendanceQueryService } from '../services/attendance-query.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const actorOf = (req: RequestWithUser) => req.user?.sub ?? null;
const can = (action: ErpAction) => ({
  resource: ErpResource.ATTENDANCE,
  action,
});
const audit = (actionType: string) => ({
  module: 'ATTENDANCE',
  actionType,
  entityType: 'ATTENDANCE_SHEET',
});

/** Bảng công theo chi nhánh. Quyền giới hạn chi nhánh chỉ đọc, ghi được chi nhánh của mình. */
@ApiTags('attendance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({
  record: { table: 'attendance_sheets_management' },
  queryParam: 'branchId',
})
@Controller('api/v2/attendance-management')
export class AttendanceController {
  constructor(
    private readonly query: AttendanceQueryService,
    private readonly command: AttendanceCommandService,
    private readonly importer: AttendanceImportService,
  ) {}

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Tổng hợp công một tháng, mỗi chi nhánh một dòng' })
  @Get('overview')
  overview(
    @Query() query: AttendancePeriodDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.query.overview(query.period, query.branchId ?? branchId);
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Lưới công một tháng của một chi nhánh' })
  @Get('grid')
  grid(
    @Query() query: AttendancePeriodDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.query.grid(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('SAVE_CELLS'))
  @ApiOperation({ summary: 'Sửa hoặc xóa các ô công' })
  @Put('cells')
  saveCells(
    @Body() dto: SaveCellsDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.command.saveCells(
      dto.period,
      requireBranch(dto.branchId ?? branchId),
      dto.cells,
      actorOf(req),
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('SET_STANDARD_DAYS'))
  @ApiOperation({ summary: 'Sửa công chuẩn của tháng' })
  @Put('standard-days')
  setStandardDays(
    @Body() dto: StandardDaysDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.command.setStandardDays(
      dto.period,
      requireBranch(dto.branchId ?? branchId),
      dto.standardDays,
      actorOf(req),
    );
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @AuditLog(audit('LOCK_SHEET'))
  @ApiOperation({ summary: 'Chốt bảng công của một chi nhánh' })
  @Post('lock')
  lock(
    @Body() dto: AttendancePeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.command.lock(
      dto.period,
      requireBranch(dto.branchId ?? branchId),
      actorOf(req),
    );
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @AuditLog(audit('REOPEN_SHEET'))
  @ApiOperation({ summary: 'Bỏ chốt tháng mới nhất, bắt buộc lý do' })
  @Post('sheets/:id/reopen')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenSheetDto,
    @Req() req: RequestWithUser,
  ) {
    return this.command.reopen(id, dto.reason, actorOf(req));
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Tải file công đã điền sẵn nhân viên' })
  @Get('template')
  async template(
    @Query() query: AttendancePeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.importer.template(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Cham_cong_${query.period}.xlsx"`,
    );
    res.send(buffer);
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('IMPORT_SHEET'))
  @ApiOperation({ summary: 'Nạp công từ Excel; dryRun=true chỉ kiểm tra' })
  @ApiConsumes('multipart/form-data')
  @Post('import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))
  import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query() query: ImportAttendanceDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    if (!file) throw new BadRequestException('Vui lòng chọn file');
    return this.importer.import(file, query.dryRun ?? false, {
      month: query.period,
      branchId: requireBranch(query.branchId ?? branchId),
      actorId: actorOf(req),
    });
  }
}
