import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CustomerCareGarageService } from '../customer-care-garage.service';
import { CUSTOMER_CARE_ROUTE } from '../customer-care.constants';
import {
  CreateCareOptOutDto,
  QueryCareFeedbacksDto,
  QueryCareMessagesDto,
  QueryCareMonthlyReportDto,
  QueryCareOptOutsDto,
  RevokeCareOptOutDto,
  UpdateFeedbackHandlingDto,
} from '../dto/customer-care-query.dto';
import {
  CareFeedbackDataResponseDto,
  CareFeedbackListResponseDto,
  CareMessageListResponseDto,
  CareMonthlyReportResponseDto,
  CareNotifyRecipientListResponseDto,
  CareOptOutDataResponseDto,
  CareOptOutListResponseDto,
  CareSendNowResponseDto,
  CareSettingDataResponseDto,
  CareSettingListResponseDto,
  CareSettingUpdateResponseDto,
  CareTestSendResponseDto,
  ZaloConnectionResponseDto,
} from '../dto/customer-care-response.dto';
import {
  TestSendCareDto,
  UpdateCareSettingDto,
} from '../dto/customer-care-settings.dto';

interface ActorRequest {
  user?: { sub?: string };
  beforeSnapshot?: unknown;
}

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_CUSTOMER_CARE,
  action,
});
const audit = (actionType: string, entityType: string) =>
  AuditLog({ module: 'GARAGE_CUSTOMER_CARE', actionType, entityType });
const actorOf = (req: ActorRequest) => req.user?.sub ?? undefined;

/** Quản trị chăm sóc khách garage qua Zalo. Không endpoint nào trả token. */
@ApiTags('customer-care-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller(CUSTOMER_CARE_ROUTE)
export class CustomerCareController {
  constructor(private readonly service: CustomerCareGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách chiến dịch và cài đặt' })
  @ApiOkResponse({ type: CareSettingListResponseDto })
  @Get('settings')
  listSettings() {
    return this.service.listSettings();
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Cài đặt một chiến dịch' })
  @ApiOkResponse({ type: CareSettingDataResponseDto })
  @Get('settings/:campaign')
  getSetting(@Param('campaign') campaign: string) {
    return this.service.getSetting(campaign);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE', 'CUSTOMER_CARE_SETTING')
  @ApiOperation({
    summary: 'Sửa cài đặt chiến dịch (bật/tắt, số ngày, khung giờ, template)',
  })
  @ApiOkResponse({ type: CareSettingUpdateResponseDto })
  @Patch('settings/:campaign')
  async updateSetting(
    @Param('campaign') campaign: string,
    @Body() dto: UpdateCareSettingDto,
    @Req() req: ActorRequest,
  ) {
    const { before, response } = await this.service.updateSetting(
      campaign,
      dto,
      actorOf(req),
    );
    req.beforeSnapshot = before;
    return response;
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('TEST_SEND', 'CUSTOMER_CARE_SETTING')
  @ApiOperation({
    summary: 'Gửi thử template tới SĐT trong ZALO_DEV_ALLOWED_PHONES',
  })
  @ApiOkResponse({ type: CareTestSendResponseDto })
  @Post('settings/:campaign/test-send')
  testSend(
    @Param('campaign') campaign: string,
    @Body() dto: TestSendCareDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.testSend(campaign, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Nhật ký tin chăm sóc khách' })
  @ApiOkResponse({ type: CareMessageListResponseDto })
  @Get('messages')
  listMessages(@Query() query: QueryCareMessagesDto) {
    return this.service.listMessages(query);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('SEND', 'CUSTOMER_CARE_MESSAGE')
  @ApiOperation({
    summary: 'Gửi ngay một tin đang chờ (chặn ngoài khung giờ gửi)',
  })
  @ApiOkResponse({ type: CareSendNowResponseDto })
  @Post('messages/:id/send-now')
  sendMessageNow(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.sendMessageNow(id);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Đánh giá của khách' })
  @ApiOkResponse({ type: CareFeedbackListResponseDto })
  @Get('feedbacks')
  listFeedbacks(@Query() query: QueryCareFeedbacksDto) {
    return this.service.listFeedbacks(query);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE', 'CUSTOMER_CARE_FEEDBACK')
  @ApiOperation({ summary: 'Cập nhật trạng thái xử lý đánh giá' })
  @ApiOkResponse({ type: CareFeedbackDataResponseDto })
  @Patch('feedbacks/:id/handling')
  async updateFeedbackHandling(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFeedbackHandlingDto,
    @Req() req: ActorRequest,
  ) {
    const { before, response } = await this.service.updateFeedbackHandling(
      id,
      dto,
      actorOf(req),
    );
    req.beforeSnapshot = before;
    return response;
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách cờ không nhận tin' })
  @ApiOkResponse({ type: CareOptOutListResponseDto })
  @Get('opt-outs')
  listOptOuts(@Query() query: QueryCareOptOutsDto) {
    return this.service.listOptOuts(query);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('CREATE', 'CUSTOMER_CARE_OPT_OUT')
  @ApiOperation({ summary: 'Bật cờ không nhận tin cho SĐT' })
  @ApiOkResponse({ type: CareOptOutDataResponseDto })
  @Post('opt-outs')
  createOptOut(@Body() dto: CreateCareOptOutDto, @Req() req: ActorRequest) {
    return this.service.createOptOut(dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @audit('REVOKE', 'CUSTOMER_CARE_OPT_OUT')
  @ApiOperation({
    summary: 'Gỡ cờ không nhận tin (giữ lịch sử, ghi người gỡ)',
  })
  @ApiOkResponse({ type: CareOptOutDataResponseDto })
  @Delete('opt-outs/:id')
  revokeOptOut(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RevokeCareOptOutDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.revokeOptOut(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Báo cáo tháng' })
  @ApiOkResponse({ type: CareMonthlyReportResponseDto })
  @Get('reports/monthly')
  monthlyReport(@Query() query: QueryCareMonthlyReportDto) {
    return this.service.monthlyReport(query.month);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Trạng thái kết nối Zalo (không trả token)',
  })
  @ApiOkResponse({ type: ZaloConnectionResponseDto })
  @Get('zalo/connection')
  zaloConnection() {
    return this.service.zaloConnection();
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Tài khoản đang hoạt động để chọn người nhận báo đánh giá',
  })
  @ApiOkResponse({ type: CareNotifyRecipientListResponseDto })
  @Get('notify-recipients')
  notifyRecipients() {
    return this.service.listNotifyRecipients();
  }
}
