import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { UpdateUserPreferencesDto } from '../dto/update-user-preferences.dto';
import { UserPreferencesService } from '../user-preferences.service';

@ApiTags('user_preferences_v2')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/user-preferences')
export class UserPreferencesController {
  constructor(private readonly service: UserPreferencesService) {}

  @Get()
  @ApiOperation({
    summary: 'Lấy cấu hình giao diện cá nhân của user đang đăng nhập',
  })
  async getPreferences(@Req() req: Request & { user: { sub: string } }) {
    const data = await this.service.getForUser(req.user.sub);
    return {
      message: 'Lấy cấu hình người dùng thành công',
      data,
    };
  }

  @Patch()
  @ApiOperation({
    summary:
      'Cập nhật cấu hình giao diện cá nhân (theme, language, fontSize, loadingVariant, topProgressBarEnabled)',
  })
  async updatePreferences(
    @Req() req: Request & { user: { sub: string } },
    @Body() dto: UpdateUserPreferencesDto,
  ) {
    const data = await this.service.updateForUser(req.user.sub, dto);
    return {
      message: 'Cập nhật cấu hình người dùng thành công',
      data,
    };
  }
}
