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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateVatRateSettingDto,
  UpdateVatRateSettingDto,
} from '../dto/vat-rate-setting.dto';
import { VatRateSettingsService } from '../vat-rate-settings.service';

interface ActorRequest {
  user?: { sub?: string };
}

/** Sửa thuế suất dùng chung quyền cập nhật Hồ sơ công ty. */
const WRITE = {
  resource: ErpResource.COMPANY_PROFILE,
  action: ErpAction.UPDATE,
};

@ApiTags('vat-rate-settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/vat-rate-settings')
export class VatRateSettingsController {
  constructor(private readonly service: VatRateSettingsService) {}

  /** Mọi tài khoản đăng nhập đều đọc được vì các form cần mức mặc định. */
  @Get()
  @ApiOperation({ summary: 'Các mức thuế suất VAT mặc định theo ngày' })
  async list() {
    return {
      message: 'Lấy thuế suất VAT thành công',
      data: await this.service.list(),
    };
  }

  @Post()
  @UseGuards(CoreRbacGuard)
  @RequirePermissions(WRITE)
  @ApiOperation({ summary: 'Thêm mức thuế suất' })
  async create(@Body() dto: CreateVatRateSettingDto, @Req() req: ActorRequest) {
    return {
      message: 'Đã thêm mức thuế suất',
      data: await this.service.create(dto, req.user?.sub ?? null),
    };
  }

  @Patch(':id')
  @UseGuards(CoreRbacGuard)
  @RequirePermissions(WRITE)
  @ApiOperation({ summary: 'Sửa mức thuế suất' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVatRateSettingDto,
    @Req() req: ActorRequest,
  ) {
    return {
      message: 'Đã cập nhật mức thuế suất',
      data: await this.service.update(id, dto, req.user?.sub ?? null),
    };
  }

  @Delete(':id')
  @UseGuards(CoreRbacGuard)
  @RequirePermissions(WRITE)
  @ApiOperation({ summary: 'Xóa mức thuế suất (xóa mềm)' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return {
      message: 'Đã xóa mức thuế suất',
      data: await this.service.remove(id, req.user?.sub ?? null),
    };
  }
}
