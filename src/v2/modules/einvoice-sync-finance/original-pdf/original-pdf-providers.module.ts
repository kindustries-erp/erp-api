import { Module } from '@nestjs/common';

import { AI_GATEWAY_PORT } from '@/v2/core/engines/ai-hub';
import { AiHubGatewayModule } from '@/v2/modules/ai-hub-gateway/ai-hub-gateway.module';
import { AiGatewayClient } from '@/v2/modules/ai-hub-gateway/services/ai-gateway.client';
import {
  CyberbillInvoiceAdapter,
  DigitCaptchaOcrService,
  EasyInvoiceAdapter,
  HiloInvoiceAdapter,
  InvoiceCaptchaSolverService,
  InvoiceProviderDetectorService,
  MisaInvoiceAdapter,
  ProviderAdapterRegistry,
  VinfastInvoiceAdapter,
  ViettelInvoiceAdapter,
  XmlDownloadLinkAdapter,
} from '@/v2/core/engines/einvoice-gdt/original-pdf';

/**
 * Một bộ adapter NCC dùng chung (một registry duy nhất) cho tải PDF gốc V2 và route V1.
 * Adapter tự đăng ký vào registry lúc khởi động (`onModuleInit`).
 * VinFast đọc captcha bằng `DigitCaptchaOcrService` (model cục bộ); CyberBill/EasyInvoice gọi AI qua gateway V2
 * (`AI_GATEWAY_PORT` → `AiGatewayClient`).
 */
@Module({
  imports: [AiHubGatewayModule],
  providers: [
    { provide: AI_GATEWAY_PORT, useExisting: AiGatewayClient },
    ProviderAdapterRegistry,
    InvoiceCaptchaSolverService,
    DigitCaptchaOcrService,
    InvoiceProviderDetectorService,
    VinfastInvoiceAdapter,
    EasyInvoiceAdapter,
    MisaInvoiceAdapter,
    ViettelInvoiceAdapter,
    HiloInvoiceAdapter,
    CyberbillInvoiceAdapter,
    XmlDownloadLinkAdapter,
  ],
  exports: [
    ProviderAdapterRegistry,
    InvoiceCaptchaSolverService,
    InvoiceProviderDetectorService,
  ],
})
export class OriginalPdfProvidersModule {}
