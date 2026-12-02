import {
  BadRequestException,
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
import {
  FileCategory,
  FileOwnerType,
  STORAGE_HARD_LIMITS,
  extensionOf,
} from '@/v2/core/file-attachments-core';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';
import {
  DEFAULT_STORAGE_POLICY,
  FileAttachmentsService,
} from '@/v2/modules/file-attachments-management';
import {
  CalendarEventAttachmentDownloadQueryDto,
  UploadCalendarEventAttachmentBodyDto,
} from '../dto/calendar-event-attachment.dto';

interface RequestWithUser {
  user?: { sub?: string };
}

const uploadFileFilter = (
  _req: unknown,
  file: { originalname: string },
  cb: (error: Error | null, accept: boolean) => void,
) => {
  const ext = extensionOf(file.originalname);
  if (DEFAULT_STORAGE_POLICY.allowedExtensions.includes(ext)) {
    cb(null, true);
  } else {
    cb(new BadRequestException(`Không hỗ trợ định dạng .${ext || '?'}`), false);
  }
};

/**
 * Tệp đính kèm của sự kiện lịch (owner `CALENDAR_EVENT`).
 * Mọi user đăng nhập đều xem/tải được; upload & xóa kiểm soát qua `CALENDAR_EVENTS:UPDATE`.
 */
@ApiTags('calendar-events-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/calendar-events-management/:id/attachments')
export class CalendarEventAttachmentsController {
  constructor(private readonly files: FileAttachmentsService) {}

  @ApiOperation({ summary: 'Danh sách tệp đính kèm của sự kiện' })
  @Get()
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.files.listForOwner(FileOwnerType.CALENDAR_EVENT, id);
  }

  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.CALENDAR_EVENTS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Tải lên nhiều tệp đính kèm cho sự kiện' })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(
    FilesInterceptor('files', STORAGE_HARD_LIMITS.maxFilesPerRequest, {
      limits: { fileSize: STORAGE_HARD_LIMITS.maxFileBytes },
      fileFilter: uploadFileFilter,
    }),
  )
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: UploadCalendarEventAttachmentBodyDto,
    @Req() req: RequestWithUser,
  ) {
    return this.files.uploadForOwner({
      ownerType: FileOwnerType.CALENDAR_EVENT,
      ownerId: id,
      files: files ?? [],
      category: body.category ?? FileCategory.KHAC,
      userId: req.user?.sub ?? null,
    });
  }

  @ApiOperation({ summary: 'Tải tất cả tệp đính kèm của sự kiện (zip)' })
  @Get('zip')
  async zip(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.files.zipForOwner(
      FileOwnerType.CALENDAR_EVENT,
      id,
    );
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="calendar_event_${id}.zip"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @ApiOperation({ summary: 'URL tải/xem trước tệp đính kèm (pre-signed)' })
  @Get(':attachmentId/download-url')
  downloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Query() query: CalendarEventAttachmentDownloadQueryDto,
  ) {
    return this.files.downloadUrlForOwner(
      FileOwnerType.CALENDAR_EVENT,
      id,
      attachmentId,
      query.inline ?? false,
    );
  }

  @ApiOperation({ summary: 'Stream nội dung tệp qua API proxy (tránh CORS)' })
  @Get(':attachmentId/content')
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, fileName, mimeType } =
      await this.files.downloadContentForOwner(
        FileOwnerType.CALENDAR_EVENT,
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

  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.CALENDAR_EVENTS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Xóa mềm tệp đính kèm của sự kiện' })
  @Delete(':attachmentId')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.files.deleteForOwner(
      FileOwnerType.CALENDAR_EVENT,
      id,
      attachmentId,
      req.user?.sub ?? null,
    );
  }
}
