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
import type { Response } from 'express';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  DEFAULT_STORAGE_POLICY,
  ownerAttachmentFileFilter,
} from '@/v2/modules/file-attachments-management';

import { CashflowAttachmentsFacade } from '../cashflow-attachments.facade';
import type { CashflowManagementCaller } from '../cashflow-vouchers-management.facade';
import {
  CashflowManagementAttachmentDownloadQueryDto,
  UploadCashflowManagementAttachmentBodyDto,
} from '../dto/cashflow-management-attachment.dto';
import { CASHFLOW_MANAGEMENT_MAX_FILES } from '../helpers/cashflow-management-file-owner.policy';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của dòng tiền. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];
const audit = (actionType: string) =>
  AuditLog({
    module: 'CASHFLOW_MANAGEMENT',
    actionType,
    entityType: 'CASHFLOW_VOUCHER_MANAGEMENT_ATTACHMENT',
  });
const callerOf = (
  req: RequestWithUser,
  branchId: string | undefined,
): CashflowManagementCaller => ({ userId: req.user?.sub ?? '', branchId });

/** Tệp đính kèm của dòng sao kê / sổ quỹ, tối đa 3 tệp. Xem cần READ; tải lên và xóa cần UPDATE của đúng nguồn. */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: guard kiểm chi nhánh của chứng từ `:id`, facade kiểm lại theo `caller.branchId`.
@BranchScoped({ record: { table: 'cashflow_vouchers_management' } })
@Controller('api/v2/cashflow-vouchers-management/:id/attachments')
export class CashflowManagementAttachmentsController {
  constructor(private readonly facade: CashflowAttachmentsFacade) {}

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách tệp đính kèm của dòng tiền' })
  @Get()
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.list(callerOf(req, branchId), id);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @audit('ATTACHMENT_UPLOAD')
  @ApiOperation({ summary: 'Tải lên tệp đính kèm (tối đa 3 tệp mỗi dòng)' })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(
    FilesInterceptor('files', CASHFLOW_MANAGEMENT_MAX_FILES, {
      limits: { fileSize: DEFAULT_STORAGE_POLICY.maxFileBytes },
      fileFilter: ownerAttachmentFileFilter,
    }),
  )
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: UploadCashflowManagementAttachmentBodyDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.upload(
      callerOf(req, branchId),
      id,
      files,
      body.category,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'URL tải/xem trước tệp đính kèm (pre-signed)' })
  @Get(':attachmentId/download-url')
  downloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Query() query: CashflowManagementAttachmentDownloadQueryDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.downloadUrl(
      callerOf(req, branchId),
      id,
      attachmentId,
      query.inline,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Stream nội dung tệp qua API proxy (tránh CORS)' })
  @Get(':attachmentId/content')
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, fileName, mimeType } = await this.facade.content(
      callerOf(req, branchId),
      id,
      attachmentId,
    );
    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @audit('ATTACHMENT_DELETE')
  @ApiOperation({ summary: 'Xóa mềm tệp đính kèm của dòng tiền' })
  @Delete(':attachmentId')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.remove(callerOf(req, branchId), id, attachmentId);
  }
}
