import { Injectable } from '@nestjs/common';

import { toPagedList } from '@/common/utils/paginated-result';
import { ZaloTokenService } from '@/v2/modules/zalo-oa';
import type {
  CreateCareOptOutDto,
  QueryCareFeedbacksDto,
  QueryCareMessagesDto,
  QueryCareOptOutsDto,
  RevokeCareOptOutDto,
  UpdateFeedbackHandlingDto,
} from './dto/customer-care-query.dto';
import type {
  TestSendCareDto,
  UpdateCareSettingDto,
} from './dto/customer-care-settings.dto';
import {
  toCareFeedbackResponse,
  toCareOptOutResponse,
  toCareSettingResponse,
} from './helpers/customer-care.mapper';
import { CareDispatchService } from './services/care-dispatch.service';
import { CareFeedbackService } from './services/care-feedback.service';
import { CareOptOutService } from './services/care-opt-out.service';
import { CareQueryService } from './services/care-query.service';
import { CareReportService } from './services/care-report.service';
import { CareSettingsService } from './services/care-settings.service';
import { CareTestSendService } from './services/care-test-send.service';

/**
 * Facade của controller quản trị. Danh sách trả `{ items, pagination }`, bản ghi đơn trả `{ data }`.
 * Đổi cài đặt / xử lý đánh giá trả kèm `before` để controller ghi audit (trước và sau).
 */
@Injectable()
export class CustomerCareGarageService {
  constructor(
    private readonly settings: CareSettingsService,
    private readonly testSender: CareTestSendService,
    private readonly query: CareQueryService,
    private readonly reports: CareReportService,
    private readonly feedbacks: CareFeedbackService,
    private readonly optOuts: CareOptOutService,
    private readonly tokens: ZaloTokenService,
    private readonly dispatcher: CareDispatchService,
  ) {}

  async listSettings() {
    const rows = await this.settings.list();
    return { data: rows.map(toCareSettingResponse) };
  }

  async getSetting(key: string) {
    return { data: toCareSettingResponse(await this.settings.get(key)) };
  }

  async updateSetting(
    key: string,
    dto: UpdateCareSettingDto,
    actorId?: string,
  ) {
    const { before, after, cancelledPending } = await this.settings.update(
      key,
      dto,
      actorId,
    );
    return {
      before: toCareSettingResponse(before),
      response: {
        data: toCareSettingResponse(after),
        extraData: { cancelledPending },
      },
    };
  }

  async testSend(key: string, dto: TestSendCareDto, actorId?: string) {
    return { data: await this.testSender.testSend(key, dto, actorId) };
  }

  /** Gửi ngay một tin đang chờ (chặn ngoài khung giờ; xem `CareDispatchService.sendNow`). */
  async sendMessageNow(id: string) {
    return { data: await this.dispatcher.sendNow(id) };
  }

  async listMessages(dto: QueryCareMessagesDto) {
    const page = await this.query.listMessages(dto);
    return toPagedList(page.items, page.page, page.pageSize, page.total);
  }

  async listFeedbacks(dto: QueryCareFeedbacksDto) {
    const page = await this.query.listFeedbacks(dto);
    return toPagedList(page.items, page.page, page.pageSize, page.total);
  }

  async updateFeedbackHandling(
    id: string,
    dto: UpdateFeedbackHandlingDto,
    actorId?: string,
  ) {
    const { before, after } = await this.feedbacks.updateHandling(
      id,
      dto,
      actorId,
    );
    return {
      before: toCareFeedbackResponse(before),
      response: { data: toCareFeedbackResponse(after) },
    };
  }

  async listOptOuts(dto: QueryCareOptOutsDto) {
    const page = await this.optOuts.list(dto);
    return toPagedList(
      page.items.map(toCareOptOutResponse),
      page.page,
      page.pageSize,
      page.total,
    );
  }

  async createOptOut(dto: CreateCareOptOutDto, actorId?: string) {
    return {
      data: toCareOptOutResponse(
        await this.optOuts.createByStaff(dto, actorId),
      ),
    };
  }

  async revokeOptOut(id: string, dto: RevokeCareOptOutDto, actorId?: string) {
    return {
      data: toCareOptOutResponse(await this.optOuts.revoke(id, dto, actorId)),
    };
  }

  async monthlyReport(month: string) {
    return { data: await this.reports.monthly(month) };
  }

  async listNotifyRecipients() {
    return { data: await this.query.listNotifyRecipients() };
  }

  /** Trạng thái kết nối Zalo; không bao giờ trả token. */
  zaloConnection() {
    return { data: this.tokens.getConnectionInfo() };
  }
}
