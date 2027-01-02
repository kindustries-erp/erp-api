import {
  BadRequestException,
  Body,
  Controller,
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
import { xlsxImportUploadOptions } from '@/v2/core/engines/xlsx';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  ImportPayrollDto,
  PayrollPeriodDto,
  SaveItemsDto,
} from '../dto/payroll.dto';
import { requireBranch } from '../helpers/payroll-period.helper';
import { PayrollItemImportService } from '../import/payroll-item-import.service';
import { PayrollItemService } from '../services/payroll-item.service';
import {
  actorIdOf,
  actorOf,
  auditPayroll,
  canPayroll,
  type RequestWithUser,
  sendXlsx,
} from './controller.helpers';

/** Hoa hồng, khoán, thưởng, phạt, tạm ứng theo tháng. */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ queryParam: 'branchId' })
@Controller('api/v2/payroll-finance/items')
export class PayrollItemsController {
  constructor(
    private readonly items: PayrollItemService,
    private readonly importer: PayrollItemImportService,
  ) {}

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('SAVE_ITEMS'))
  @ApiOperation({ summary: 'Ghi các khoản phát sinh; số tiền 0 là xóa' })
  @Put()
  save(
    @Body() dto: SaveItemsDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.items.save(
      dto.period,
      requireBranch(dto.branchId ?? branchId),
      dto.items,
      actorIdOf(req),
    );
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
    sendXlsx(res, `Khoan_phat_sinh_${query.period}`, buffer);
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(auditPayroll('IMPORT_ITEMS'))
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
