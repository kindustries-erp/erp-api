import { Module } from '@nestjs/common';

import { AiHubCoreModule } from '@/ai-hub-core/ai-hub-core.module';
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
} from '@/v2/core/einvoice-gdt-core/original-pdf';

/**
 * Một bộ adapter NCC dùng chung (một registry duy nhất) cho tải PDF gốc V2 và route V1.
 * Adapter tự đăng ký vào registry lúc khởi động (`onModuleInit`).
 * VinFast đọc captcha bằng `DigitCaptchaOcrService` (model cục bộ); CyberBill/EasyInvoice vẫn dùng NineRouter.
 */
@Module({
  imports: [AiHubCoreModule],
  providers: [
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
