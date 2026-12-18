import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Request,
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
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  EinvoicePortalConfigDto,
  EinvoicePortalLoginDto,
  EinvoicePortalLoginResponseDto,
  EinvoicePortalSyncDto,
  EinvoiceXmlRefetchDto,
} from '../dto/einvoice-sync-portal.dto';
import { withRunningRunId } from '../helpers/sync-conflict.helper';
import { EinvoiceGdtSyncService } from '../services/einvoice-gdt-sync.service';
import { EinvoiceSyncNotifier } from '../services/einvoice-sync-notifier.service';
import { EinvoiceSyncRunsQuery } from '../services/einvoice-sync-runs.query';
import { GdtSessionService } from '../services/gdt-session.service';
import {
  EINVOICE_SYNC_ROUTE,
  type EinvoiceSyncRequest,
} from './einvoice-sync.route';

const READ = { resource: ErpResource.INVOICES, action: ErpAction.READ };
const UPDATE = { resource: ErpResource.INVOICES, action: ErpAction.UPDATE };
/** Khóa đồng bộ Cổng theo chiều dùng chung cho đồng bộ khoảng ngày và tải lại XML. */
const GDT_KINDS = ['gdt-range', 'xml-refetch'] as const;

const errorCode = (err: unknown): string | undefined => {
  const e = err as { response?: { message?: unknown }; message?: unknown };
  const msg = e?.response?.message ?? e?.message;
  return typeof msg === 'string' ? msg : undefined;
};

/** Cổng Thuế: cấu hình, đăng nhập captcha, đồng bộ theo khoảng ngày, tải lại XML còn thiếu. */
@ApiTags('einvoice-sync-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller(EINVOICE_SYNC_ROUTE)
export class EinvoiceSyncPortalController {
  constructor(
    private readonly sessions: GdtSessionService,
    private readonly sync: EinvoiceGdtSyncService,
    private readonly notifier: EinvoiceSyncNotifier,
    private readonly runs: EinvoiceSyncRunsQuery,
  ) {}

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Trạng thái cấu hình Cổng (không trả token, mật khẩu)',
  })
  @Get('portal/config')
  getConfig() {
    return this.sessions.getPublicConfig();
  }

  @RequirePermissions(UPDATE)
  @Put('portal/config')
  async saveConfig(@Body() dto: EinvoicePortalConfigDto) {
    await this.sessions.saveCredentials(
      dto.token,
      dto.cookies,
      dto.username,
      dto.password,
    );
    return { success: true };
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Captcha Cổng Thuế (SVG); không trả đáp án server tự giải',
  })
  @Get('portal/captcha')
  async getCaptcha(): Promise<{ content: string; key: string }> {
    const { content, key } = await this.sessions.getCaptcha();
    return { content, key };
  }

  @RequirePermissions(UPDATE)
  @ApiOkResponse({ type: EinvoicePortalLoginResponseDto })
  @HttpCode(200)
  @Post('portal/login')
  async login(
    @Body() dto: EinvoicePortalLoginDto,
  ): Promise<EinvoicePortalLoginResponseDto> {
    // Token lưu ở server, không trả ra client
    const result = await this.sessions.loginWithCaptcha(dto);
    return {
      success: result.success,
      hasToken: Boolean(result.token),
      message: result.message,
    };
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary:
      'Đồng bộ khoảng ngày; tải chi tiết chạy nền, theo dõi qua runs/stream',
  })
  @HttpCode(200)
  @Post('portal/sync')
  async syncRange(
    @Body() dto: EinvoicePortalSyncDto,
    @Request() req: EinvoiceSyncRequest,
  ) {
    const actorId = req.user?.sub;
    try {
      return await withRunningRunId(
        () =>
          this.sync.syncRange({
            direction: dto.direction,
            dateFrom: dto.dateFrom,
            dateTo: dto.dateTo,
            actorId,
            runId: dto.runId,
          }),
        this.runs,
        [...GDT_KINDS],
        dto.direction,
      );
    } catch (err) {
      const code = errorCode(err);
      if (code && (await this.notifier.manualSyncFailed(actorId, code)))
        throw new BadRequestException(code);
      throw err;
    }
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Tải lại XML, chi tiết cho hóa đơn Cổng còn thiếu của một chiều',
  })
  @HttpCode(200)
  @Post('portal/xml-refetch')
  xmlRefetch(
    @Body() dto: EinvoiceXmlRefetchDto,
    @Request() req: EinvoiceSyncRequest,
  ) {
    return withRunningRunId(
      () =>
        this.sync.bulkDownloadXml(
          undefined,
          undefined,
          dto.direction,
          dto.runId,
          req.user?.sub,
        ),
      this.runs,
      [...GDT_KINDS],
      dto.direction,
    );
  }
}
