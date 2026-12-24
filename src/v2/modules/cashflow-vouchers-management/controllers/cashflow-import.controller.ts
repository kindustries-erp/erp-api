import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Express, Response } from 'express';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  XLSX_CONTENT_TYPE,
  xlsxImportUploadOptions,
} from '@/v2/core/engines/xlsx';

import { CashflowImportFacade } from '../cashflow-import.facade';
import type { CashflowManagementCaller } from '../cashflow-vouchers-management.facade';
import {
  CashflowImportTargetDto,
  ImportCashflowStatementDto,
  MAX_SKIP_KEYS_BYTES,
  PreviewCashflowStatementDto,
  QueryCashflowImportBatchesDto,
} from '../dto/cashflow-import.dto';
import { MAX_IMPORT_FILES } from '../services/cashflow-import-reader.service';
import {
  BranchScoped,
  StrictBranchId,
} from '@/auth/decorators/branch-scoped.decorator';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật (NH hay sổ quỹ). */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

const UPLOAD = xlsxImportUploadOptions({ maxFiles: MAX_IMPORT_FILES });

/** Tối đa 5 file, 10 MB mỗi file, chỉ .xlsx hoặc .csv. `skipKeys` có thể dài hơn mức 1 MB mặc định của multer. */
export const STATEMENT_UPLOAD_OPTIONS = {
  ...UPLOAD,
  limits: { ...UPLOAD.limits, fieldSize: MAX_SKIP_KEYS_BYTES },
};

const StatementUpload = () =>
  UseInterceptors(
    FilesInterceptor('files', MAX_IMPORT_FILES, STATEMENT_UPLOAD_OPTIONS),
  );

const callerOf = (
  req: RequestWithUser,
  branchId: string | undefined,
  strictBranchId?: string,
): CashflowManagementCaller => ({
  userId: req.user?.sub ?? '',
  branchId,
  strictBranchId,
});

function asDownload(
  res: Response,
  file: { fileName: string; mimeType?: string; buffer: Buffer },
) {
  res.set({
    'Content-Type': file.mimeType ?? XLSX_CONTENT_TYPE,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    'Access-Control-Expose-Headers': 'Content-Disposition',
    'X-Content-Type-Options': 'nosniff',
  });
  return new StreamableFile(file.buffer);
}

/** Import sao kê NH / sổ quỹ: file mẫu, kiểm tra trước, ghi, lịch sử, hoàn tác. */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowImportController {
  constructor(private readonly facade: CashflowImportFacade) {}

  @RequireAnyPermissions(...any(ErpAction.CREATE))
  @ApiOperation({ summary: 'Tải file mẫu import (dùng cho mọi ngân hàng)' })
  @Get('import/template')
  async template(
    @Query() dto: CashflowImportTargetDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return asDownload(
      res,
      await this.facade.template(callerOf(req, branchId, strict), dto),
    );
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({
    summary: 'Khoảng thiếu sao kê của một tài khoản hoặc sổ quỹ',
  })
  @Get('import/gaps')
  findGaps(
    @Query() dto: CashflowImportTargetDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
  ) {
    return this.facade.findGaps(callerOf(req, branchId, strict), dto);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử import của một tài khoản hoặc sổ quỹ' })
  @Get('import/batches')
  listBatches(
    @Query() dto: QueryCashflowImportBatchesDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
  ) {
    return this.facade.listBatches(callerOf(req, branchId, strict), dto);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Tải file sao kê gốc của một lần import' })
  @BranchScoped({
    record: { table: 'finance_import_batches', idParam: 'batchId' },
  })
  @Get('import/batches/:batchId/files/:fileId')
  async downloadFile(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return asDownload(
      res,
      await this.facade.readFile(
        callerOf(req, branchId, strict),
        batchId,
        fileId,
      ),
    );
  }

  @RequireAnyPermissions(...any(ErpAction.CREATE))
  @ApiOperation({ summary: 'Kiểm tra file trước khi import, không ghi DB' })
  @ApiConsumes('multipart/form-data')
  @AuditLog({ skip: true })
  @Post('import/preview')
  @StatementUpload()
  preview(
    @UploadedFiles() files: Express.Multer.File[],
    @Body() dto: PreviewCashflowStatementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
  ) {
    return this.facade.preview(
      callerOf(req, branchId, strict),
      files ?? [],
      dto,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.CREATE))
  @ApiOperation({
    summary: 'Import sao kê BIDV/TCB/Cash hoặc file mẫu (tối đa 5 file)',
  })
  @ApiConsumes('multipart/form-data')
  @AuditLog({ actionType: 'IMPORT_STATEMENT' })
  @Post('import')
  @StatementUpload()
  importFiles(
    @UploadedFiles() files: Express.Multer.File[],
    @Body() dto: ImportCashflowStatementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
  ) {
    return this.facade.import(
      callerOf(req, branchId, strict),
      files ?? [],
      dto,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.DELETE))
  @ApiOperation({ summary: 'Rollback (xóa mềm) cả lô import' })
  @AuditLog({ actionType: 'ROLLBACK_BATCH' })
  @BranchScoped({
    record: { table: 'finance_import_batches', idParam: 'batchId' },
  })
  @Delete('batch/:batchId')
  rollbackBatch(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
  ) {
    return this.facade.rollbackBatch(callerOf(req, branchId, strict), batchId);
  }
}
