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
import {
  assertDocumentLogoContent,
  DOCUMENT_LOGO_UPLOAD,
  WEB_LOGO_UPLOAD,
} from '../helpers/company-logo-upload.helper';

/** Mô tả body multipart một file cho Swagger. */
const FILE_BODY = {
  schema: {
    type: 'object',
    properties: { file: { type: 'string', format: 'binary' } },
  },
};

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
  @ApiOperation({
    summary: 'Upload logo trên web (PNG/JPG/WEBP/SVG <= 5MB)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @UseInterceptors(FileInterceptor('file', WEB_LOGO_UPLOAD))
  async uploadLogo(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.saveLogo(file);
  }

  @Post('document-logo')
  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.COMPANY_PROFILE,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary: 'Upload logo cho bản in, PDF, Excel (PNG/JPG <= 5MB)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @UseInterceptors(FileInterceptor('file', DOCUMENT_LOGO_UPLOAD))
  async uploadDocumentLogo(
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (file) assertDocumentLogoContent(file.buffer);
    return this.saveLogo(file);
  }

  /** Chỉ lưu file và trả URL; hồ sơ đổi logo khi web gọi `PATCH`. */
  private async saveLogo(file: Express.Multer.File | undefined) {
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
