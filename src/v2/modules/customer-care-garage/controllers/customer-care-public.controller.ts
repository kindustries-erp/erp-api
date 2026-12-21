import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CUSTOMER_CARE_ROUTE } from '../customer-care.constants';
import { CareWebhookService } from '../services/care-webhook.service';

/**
 * Webhook Zalo (công khai, không JWT). Xác thực bằng chữ ký `X-ZEvent-Signature` trên body thô;
 * luôn trả 200 (Zalo chỉ lưu Webhook URL khi nhận 200), sai chữ ký thì bỏ qua. Trả 200 nhanh (việc chậm như tra SĐT chạy nền).
 */
@ApiExcludeController()
@Controller(CUSTOMER_CARE_ROUTE)
export class CustomerCarePublicController {
  constructor(private readonly webhook: CareWebhookService) {}

  @AuditLog({ skip: true })
  @HttpCode(200)
  @Post('zalo/webhook')
  async receive(
    @Req() req: { rawBody?: string },
    @Headers('x-zevent-signature') signature: string | undefined,
  ) {
    // Không trả kết quả xử lý để bên ngoài không dò được chữ ký đúng hay sai
    await this.webhook.handle(req.rawBody ?? '', signature);
    return { ok: true };
  }
}
