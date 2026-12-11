import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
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
import type { Express } from 'express';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import { ErpBranchId } from '@/v2/core/branches-core';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';

import type { CashflowManagementCaller } from '../cashflow-vouchers-management.facade';
import { CashflowVouchersManagementWriteFacade } from '../cashflow-vouchers-management-write.facade';
import {
  CreateManualCashflowDto,
  UpdateCashflowManagementDto,
} from '../dto/cashflow-management-command.dto';
import { ImportCashflowStatementDto } from '../dto/cashflow-master-query.dto';
import { PostCashflowManagementDto } from '../dto/cashflow-posting.dto';
import { MAX_IMPORT_FILES } from '../services/cashflow-import.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của dòng tiền. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

/** 10 MB mỗi file sao kê. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Dòng tiền v2, phần ghi: tạo tay, sửa nhãn, hạch toán, import sao kê, rollback lô. Mọi lệnh ghi mirror sang V1
 * trong cùng transaction. Route tĩnh (`manual`, `import`, `batch/...`) khai báo trước route có `:id`.
 */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowManagementCommandController {
  constructor(private readonly facade: CashflowVouchersManagementWriteFacade) {}

  private caller(
    req: RequestWithUser,
    branchId: string | undefined,
  ): CashflowManagementCaller {
    return { userId: req.user?.sub ?? '', branchId };
  }

  @RequireAnyPermissions(...any(ErpAction.CREATE))
  @ApiOperation({ summary: 'Tạo tay một dòng sao kê NH / sổ quỹ' })
  @AuditLog({ actionType: 'CREATE_MANUAL' })
  @Post('manual')
  createManual(
    @Body() dto: CreateManualCashflowDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.createManual(this.caller(req, branchId), dto);
  }

  @RequireAnyPermissions(...any(ErpAction.CREATE))
  @ApiOperation({ summary: 'Import sao kê BIDV/TCB/Cash (tối đa 5 file)' })
  @ApiConsumes('multipart/form-data')
  @AuditLog({ actionType: 'IMPORT_STATEMENT' })
  @Post('import')
  @UseInterceptors(
    FilesInterceptor('files', MAX_IMPORT_FILES, {
      limits: { fileSize: MAX_FILE_BYTES },
    }),
  )
  importFiles(
    @UploadedFiles() files: Express.Multer.File[],
    @Body() dto: ImportCashflowStatementDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.import(this.caller(req, branchId), files ?? [], dto);
  }

  @RequireAnyPermissions(...any(ErpAction.DELETE))
  @ApiOperation({ summary: 'Rollback (xóa mềm) cả lô import' })
  @AuditLog({ actionType: 'ROLLBACK_BATCH' })
  @Delete('batch/:batchId')
  rollbackBatch(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.rollbackBatch(this.caller(req, branchId), batchId);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Sửa ghi chú, đối tác, chi nhánh, danh mục, phân loại/mục đích',
  })
  @AuditLog({ actionType: 'UPDATE_LABELS' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCashflowManagementDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.update(this.caller(req, branchId), id, dto);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Bút toán của dòng tiền' })
  @Get(':id/posting')
  getPosting(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.getPosting(this.caller(req, branchId), id);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Hạch toán tay (chia bút toán theo chi nhánh của dòng)',
  })
  @AuditLog({ actionType: 'POST_JOURNAL' })
  @Post(':id/post')
  post(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostCashflowManagementDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.post(this.caller(req, branchId), id, dto);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Gỡ hạch toán' })
  @AuditLog({ actionType: 'UNPOST_JOURNAL' })
  @Post(':id/unpost')
  unpost(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.unpost(this.caller(req, branchId), id);
  }
}
