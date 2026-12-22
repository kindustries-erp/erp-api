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
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  DEFAULT_STORAGE_POLICY,
  FileAttachmentsService,
  ownerAttachmentFileFilter,
} from '@/v2/modules/file-attachments-management';
import {
  ProcurementRequestAttachmentDownloadQueryDto,
  UploadProcurementRequestAttachmentBodyDto,
} from '../dto/procurement-request-attachment.dto';
import { GARAGE_PR_MAX_FILES } from '../helpers/procurement-request-file-owner.policy';

interface RequestWithUser {
  user?: { sub?: string };
}

const OWNER = FileOwnerType.GARAGE_PROCUREMENT_REQUEST;
const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_PROCUREMENT_REQUESTS,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_PROCUREMENT_REQUESTS',
    actionType,
    entityType: 'PROCUREMENT_REQUEST_GARAGE_ATTACHMENT',
  });

/**
 * Tệp đính kèm của đề nghị mua garage (owner `GARAGE_PROCUREMENT_REQUEST`), tối đa 5 tệp mỗi đề nghị.
 * Xem/tải cần `GARAGE_PROCUREMENT_REQUESTS:READ`; tải lên và xóa cần `UPDATE`.
 * Giới hạn số tệp và trạng thái đề nghị kiểm ở policy.
 */
@ApiTags('procurement_requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/procurement-requests-garage/:id/attachments')
export class GarageProcurementRequestAttachmentsController {
  constructor(private readonly files: FileAttachmentsService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách tệp đính kèm của đề nghị' })
  @Get()
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.files.listForOwner(OWNER, id);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('ATTACHMENT_UPLOAD')
  @ApiOperation({ summary: 'Tải lên tệp đính kèm (tối đa 5 tệp mỗi đề nghị)' })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(
    FilesInterceptor('files', GARAGE_PR_MAX_FILES, {
      limits: { fileSize: DEFAULT_STORAGE_POLICY.maxFileBytes },
      fileFilter: ownerAttachmentFileFilter,
    }),
  )
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: UploadProcurementRequestAttachmentBodyDto,
    @Req() req: RequestWithUser,
  ) {
    return this.files.uploadForOwner({
      ownerType: OWNER,
      ownerId: id,
      files: files ?? [],
      category: body.category ?? FileCategory.KHAC,
      userId: req.user?.sub ?? null,
    });
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'URL tải/xem trước tệp đính kèm (pre-signed)' })
  @Get(':attachmentId/download-url')
  downloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Query() query: ProcurementRequestAttachmentDownloadQueryDto,
  ) {
    return this.files.downloadUrlForOwner(
      OWNER,
      id,
      attachmentId,
      query.inline ?? false,
    );
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Stream nội dung tệp qua API proxy (tránh CORS)' })
  @Get(':attachmentId/content')
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, fileName, mimeType } =
      await this.files.downloadContentForOwner(OWNER, id, attachmentId);
    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('ATTACHMENT_DELETE')
  @ApiOperation({ summary: 'Xóa mềm tệp đính kèm của đề nghị' })
  @Delete(':attachmentId')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.files.deleteForOwner(
      OWNER,
      id,
      attachmentId,
      req.user?.sub ?? null,
    );
  }
}
