import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { FilesService } from '@/files/files.service';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CompanyProfileManagementService } from '../company-profile-management.service';
import { UpdateCompanyProfileDto } from '../dto/update-company-profile.dto';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

@ApiTags('company-profile-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/company-profile-management')
export class CompanyProfileController {
  constructor(
    private readonly service: CompanyProfileManagementService,
    private readonly filesService: FilesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lấy thông tin hồ sơ công ty' })
  async getProfile() {
    const data = await this.service.getProfile();
    return {
      message: 'Lấy thông tin hồ sơ công ty thành công',
      data,
    };
  }

  @Patch()
  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.COMPANY_PROFILE,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật thông tin hồ sơ công ty' })
  async updateProfile(@Body() dto: UpdateCompanyProfileDto) {
    const data = await this.service.updateProfile(dto);
    return {
      message: 'Cập nhật thông tin hồ sơ công ty thành công',
      data,
    };
  }

  @Post('logo')
  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.COMPANY_PROFILE,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Upload logo công ty (PNG/JPG/WEBP/SVG <= 5MB)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_LOGO_BYTES },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
          cb(
            new BadRequestException(
              'Chỉ hỗ trợ ảnh định dạng PNG, JPG, WEBP hoặc SVG',
            ),
            false,
          );
          return;
        }
        cb(null, true);
      },
    }),
  )
  async uploadLogo(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) {
      throw new BadRequestException('Không tìm thấy file logo để upload');
    }
    const uploaded = await this.filesService.upload(file);
    return {
      message: 'Upload logo công ty thành công',
      data: {
        fileId: uploaded.id,
        url: `/api/v1/files/${encodeURIComponent(uploaded.id)}`,
      },
    };
  }
}
