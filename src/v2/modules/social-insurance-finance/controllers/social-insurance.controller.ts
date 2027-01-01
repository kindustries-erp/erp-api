import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
  ImportC12Dto,
  InsurancePeriodDto,
  SaveCodeDto,
  SaveNoteDto,
} from '../dto/social-insurance.dto';
import { buildInsuranceWorkbook } from '../export/insurance-workbook.builder';
import { C12ImportService } from '../import/c12-import.service';
import { SocialInsuranceService } from '../services/social-insurance.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const can = (action: ErpAction) => ({
  resource: ErpResource.SOCIAL_INSURANCE,
  action,
});
/** Nhật ký không ghi mức đóng, mã số BHXH. */
const audit = (actionType: string) => ({
  module: 'SOCIAL_INSURANCE',
  actionType,
  entityType: 'SOCIAL_INSURANCE',
  bodyKeys: ['period', 'branchId', 'employeeId', 'key'],
});
const actorIdOf = (req: RequestWithUser) => req.user?.sub ?? null;
const branchOf = (own: string | undefined, current: string | undefined) => {
  const id = own ?? current;
  if (!id) throw new BadRequestException('Hãy chọn chi nhánh');
  return id;
};
function sendXlsx(res: Response, name: string, buffer: Buffer): void {
  res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}

/** Bảng đóng BHXH theo chi nhánh và tháng, nạp và đối soát C12. */
@ApiTags('social_insurance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ queryParam: 'branchId' })
@Controller('api/v2/social-insurance-finance')
export class SocialInsuranceController {
  constructor(
    private readonly insurance: SocialInsuranceService,
    private readonly importer: C12ImportService,
  ) {}

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Tổng hợp đóng BHXH, mỗi chi nhánh một dòng' })
  @Get('overview')
  overview(
    @Query() query: InsurancePeriodDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.insurance.overview(query.period, query.branchId ?? branchId);
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Bảng đóng, tăng giảm và kết quả so C12' })
  @Get('sheet')
  sheet(
    @Query() query: InsurancePeriodDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.insurance.sheet(
      query.period,
      branchOf(query.branchId, branchId),
    );
  }

  @RequirePermissions(can(ErpAction.READ))
  @AuditLog(audit('EXPORT_SHEET'))
  @ApiOperation({ summary: 'Xuất bảng đóng và danh sách tăng giảm' })
  @Get('sheet/export')
  async export(
    @Query() query: InsurancePeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const sheet = await this.insurance.sheet(
      query.period,
      branchOf(query.branchId, branchId),
    );
    sendXlsx(res, `BHXH_${query.period}`, await buildInsuranceWorkbook(sheet));
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'File mẫu C12, điền sẵn số của ERP' })
  @Get('c12/template')
  async template(
    @Query() query: InsurancePeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const sheet = await this.insurance.sheet(
      query.period,
      branchOf(query.branchId, branchId),
    );
    sendXlsx(res, `C12_${query.period}`, await this.importer.template(sheet));
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('IMPORT_C12'))
  @ApiOperation({ summary: 'Nạp C12; dryRun=true chỉ kiểm tra' })
  @ApiConsumes('multipart/form-data')
  @Post('c12/import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))
  import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query() query: ImportC12Dto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    if (!file) throw new BadRequestException('Vui lòng chọn file');
    return this.importer.import(file, query.dryRun ?? false, {
      month: query.period,
      branchId: branchOf(query.branchId, branchId),
      fileName: Buffer.from(file.originalname, 'latin1').toString('utf8'),
      actorId: actorIdOf(req),
    });
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('REMOVE_C12'))
  @ApiOperation({ summary: 'Gỡ C12 nạp nhầm, số liệu cũ vẫn giữ' })
  @Delete('c12')
  remove(
    @Query() query: InsurancePeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.insurance.removeStatement(
      query.period,
      branchOf(query.branchId, branchId),
      actorIdOf(req),
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('SAVE_NOTE'))
  @ApiOperation({ summary: 'Ghi chú xử lý một dòng lệch' })
  @Put('notes')
  note(
    @Body() dto: SaveNoteDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.insurance.saveNote(
      dto.period,
      branchOf(dto.branchId, branchId),
      dto.key,
      dto.note ?? null,
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @AuditLog(audit('SAVE_CODE'))
  @ApiOperation({ summary: 'Khai mã số BHXH của một nhân viên' })
  @Put('codes')
  code(
    @Body() dto: SaveCodeDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.insurance.saveCode(
      {
        month: dto.period,
        branchId: branchOf(dto.branchId, branchId),
        employeeId: dto.employeeId,
        code: dto.code,
      },
      actorIdOf(req),
    );
  }
}
