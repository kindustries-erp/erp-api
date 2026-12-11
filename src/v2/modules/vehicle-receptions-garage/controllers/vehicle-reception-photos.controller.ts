import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseBoolPipe,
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
import { AuditLog } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import {
  STORAGE_HARD_LIMITS,
  extensionOf,
} from '@/v2/core/file-attachments-core';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';
import { UploadReceptionPhotosBodyDto } from '../dto/vehicle-reception-checks.dto';
import { VehicleReceptionPhotoService } from '../services/vehicle-reception-photo.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Ảnh: chỉ jpg, jpeg, png, webp. Web nén về JPEG trước khi gửi. */
export const PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

/** Chặn sớm file sai đuôi trước khi nạp vào RAM; service kiểm lại mime. */
export const photoFileFilter = (
  _req: unknown,
  file: { originalname: string },
  cb: (error: Error | null, accept: boolean) => void,
) => {
  const ext = extensionOf(file.originalname);
  if (PHOTO_EXTENSIONS.includes(ext)) cb(null, true);
  else
    cb(
      new BadRequestException(`Chỉ nhận ảnh (${PHOTO_EXTENSIONS.join(', ')})`),
      false,
    );
};

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_VEHICLE_RECEPTION',
    actionType,
    entityType: 'VEHICLE_RECEPTION_PHOTO_GARAGE',
  });

/**
 * Ảnh tình trạng xe của phiếu. Danh sách ảnh nằm trong chi tiết phiếu (`GET :id`).
 * Mọi thao tác theo `photoId` lọc theo phiếu ở service (chặn IDOR).
 */
@ApiTags('vehicle-receptions-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/vehicle-receptions-garage/:id/photos')
export class VehicleReceptionPhotosController {
  constructor(private readonly photos: VehicleReceptionPhotoService) {}

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPLOAD_PHOTO')
  @ApiOperation({
    summary: 'Tải ảnh lên theo lần kiểm và góc chụp (nhiều ảnh)',
  })
  @ApiConsumes('multipart/form-data')
  @Post()
  @UseInterceptors(
    FilesInterceptor('files', STORAGE_HARD_LIMITS.maxFilesPerRequest, {
      limits: { fileSize: STORAGE_HARD_LIMITS.maxFileBytes },
      fileFilter: photoFileFilter,
    }),
  )
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: UploadReceptionPhotosBodyDto,
    @Req() req: RequestWithUser,
  ) {
    return this.photos.upload(id, files ?? [], body, req.user?.sub);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'URL ký sẵn để xem hoặc tải ảnh' })
  @Get(':photoId/url')
  downloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Query('inline', new ParseBoolPipe({ optional: true })) inline?: boolean,
  ) {
    return this.photos.downloadUrl(id, photoId, inline ?? true);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Nội dung ảnh qua API (dùng khi in/xuất PDF, tránh CORS)',
  })
  @Get(':photoId/content')
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.photos.content(id, photoId);
    res.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length,
      'Cache-Control': 'private, max-age=300',
    });
    res.send(file.buffer);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('DELETE_PHOTO')
  @ApiOperation({ summary: 'Xóa mềm ảnh (khi lần kiểm còn mở)' })
  @Delete(':photoId')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.photos.remove(id, photoId, req.user?.sub);
  }
}
