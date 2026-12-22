/**
 * Tải PDF gốc từ cổng tra cứu của nhà cung cấp hóa đơn (MISA, Viettel, VinFast, EasyInvoice, Cyberbill, Hilo, link trong XML).
 * Chỉ gọi mạng và đọc XML, không ghi DB. Ghi `finance_invoices` nằm ở module `einvoice-sync-finance`.
 * Không export từ barrel gốc của core vì lớp provider cần DI của Nest (NineRouter, Config).
 */
export * from './adapters/provider-adapter.interface';
export * from './adapters/provider-adapter.registry';
export * from './adapters/cyberbill-invoice.adapter';
export * from './adapters/easy-invoice.adapter';
export * from './adapters/hilo-invoice.adapter';
export * from './adapters/misa-invoice.adapter';
export * from './adapters/viettel-invoice.adapter';
export * from './adapters/vinfast-invoice.adapter';
export * from './adapters/xml-download-link.adapter';
export * from './captcha-ocr/digit-captcha-ocr.service';
export * from './fetch-with-retry.helper';
export * from './invoice-captcha-solver.service';
export * from './invoice-provider-detector.service';
export * from './invoice-xml-reader.helper';
export * from './pdf-failure.helper';
