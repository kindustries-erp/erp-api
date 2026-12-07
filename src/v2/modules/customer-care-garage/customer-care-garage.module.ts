import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { NotificationsInboxModule } from '@/v2/modules/notifications-inbox/notifications-inbox.module';
import { ZaloOaModule } from '@/v2/modules/zalo-oa';
import { CustomerCarePublicController } from './controllers/customer-care-public.controller';
import { CustomerCareController } from './controllers/customer-care.controller';
import { CustomerCareGarageService } from './customer-care-garage.service';
import { CustomerCareFeedbackGarage } from './entities/customer-care-feedback-garage.entity';
import { CustomerCareMessageGarage } from './entities/customer-care-message-garage.entity';
import { CustomerCareOptOutGarage } from './entities/customer-care-opt-out-garage.entity';
import { CustomerCareSettingGarage } from './entities/customer-care-setting-garage.entity';
import {
  CareDispatchJob,
  CareEnqueueThanksJob,
  ZaloTokenRefreshJob,
} from './jobs/customer-care.jobs';
import { CareAlertService } from './services/care-alert.service';
import { CareCaseReaderService } from './services/care-case-reader.service';
import { CareDispatchService } from './services/care-dispatch.service';
import { CareEnqueueService } from './services/care-enqueue.service';
import { CareFeedbackService } from './services/care-feedback.service';
import { CareOptOutService } from './services/care-opt-out.service';
import { CareQueryService } from './services/care-query.service';
import { CareReceptionNoticeService } from './services/care-reception-notice.service';
import { CareReceptionReaderService } from './services/care-reception-reader.service';
import { CareReportService } from './services/care-report.service';
import { CareSettingsService } from './services/care-settings.service';
import { CareTestSendService } from './services/care-test-send.service';
import { CareWebhookService } from './services/care-webhook.service';

/**
 * Chăm sóc khách garage qua Zalo ZBS (`/api/v2/customer-care-garage`; plan zalo-customer-care-garage).
 * GĐ1: tin cảm ơn sau dịch vụ, đánh giá, cờ không nhận tin. Job chạy qua `scheduler-jobs` (cổng `ENABLE_CRON`).
 * API chỉ chạy một bản vì token Zalo nằm trong RAM (D10).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CustomerCareSettingGarage,
      CustomerCareMessageGarage,
      CustomerCareFeedbackGarage,
      CustomerCareOptOutGarage,
    ]),
    ZaloOaModule,
    NotificationsInboxModule,
  ],
  controllers: [CustomerCareController, CustomerCarePublicController],
  providers: [
    CareAlertService,
    CareCaseReaderService,
    CareReceptionReaderService,
    CareReceptionNoticeService,
    CareOptOutService,
    CareSettingsService,
    CareEnqueueService,
    CareDispatchService,
    CareFeedbackService,
    CareWebhookService,
    CareQueryService,
    CareReportService,
    CareTestSendService,
    CustomerCareGarageService,
    CareEnqueueThanksJob,
    CareDispatchJob,
    ZaloTokenRefreshJob,
  ],
  exports: [CareReceptionNoticeService],
})
export class CustomerCareGarageModule {}
