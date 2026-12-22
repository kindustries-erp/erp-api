import { Injectable, Logger } from '@nestjs/common';

import {
  classifyPdfFailure,
  InvoiceProviderDetectorService,
  type PdfFailKind,
  ProviderAdapterRegistry,
  readXmlFromBuffer,
} from '@/v2/core/engines/einvoice-gdt/original-pdf';
import { R2Service } from '@/r2/r2.service';
import type { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';

import {
  mergeDetectedLookup,
  needsLookupDetection,
} from './original-pdf.helper';
import { SinvoiceOriginalPdfClient } from './sinvoice-original-pdf.client';

/** Thông tin tra cứu sau khi gộp giá trị đã lưu với kết quả dò từ XML (`mergeDetectedLookup`). */
export interface FetchedLookup {
  providerCode: string | null;
  lookupCode: string | null;
  lookupUrl: string | null;
}

export interface FetchOutcome {
  pdf?: Buffer;
  error?: string;
  /** Loại lỗi khi `error` có giá trị. */
  failKind?: PdfFailKind;
  /** Đường lấy PDF, để hiện trên terminal: `S-Invoice`, mã adapter. */
  via: string;
  lookup: FetchedLookup;
}

type FetchInput = Pick<
  FinanceInvoice,
  | 'id'
  | 'direction'
  | 'invoiceNo'
  | 'serialNo'
  | 'invoiceDate'
  | 'sellerTaxCode'
  | 'buyerTaxCode'
  | 'xmlFileKey'
  | 'providerCode'
  | 'lookupCode'
  | 'lookupUrl'
>;

/**
 * Chọn đường tải PDF gốc cho một hóa đơn, không ghi DB.
 * - Bán ra do chính công ty phát hành qua S-Invoice: gọi API file của Viettel (XML đầu ra không có mã tra cứu).
 * - Còn lại (mua vào, hoặc bán ra qua NCC khác): dò NCC từ XML rồi dùng adapter, không có adapter thì dùng link trong XML.
 */
@Injectable()
export class OriginalPdfFetcher {
  private readonly logger = new Logger(OriginalPdfFetcher.name);

  constructor(
    private readonly r2: R2Service,
    private readonly detector: InvoiceProviderDetectorService,
    private readonly adapters: ProviderAdapterRegistry,
    private readonly sinvoice: SinvoiceOriginalPdfClient,
  ) {}

  async readXml(invoice: Pick<FinanceInvoice, 'id' | 'xmlFileKey'>) {
    return (await this.loadXml(invoice)).xml;
  }

  /** `unreadable`: hóa đơn có `xml_file_key` nhưng không đọc được tệp trên kho lưu trữ. */
  private async loadXml(
    invoice: Pick<FinanceInvoice, 'id' | 'xmlFileKey'>,
  ): Promise<{ xml: string; unreadable: boolean }> {
    if (!invoice.xmlFileKey) return { xml: '', unreadable: false };
    try {
      const buf = await this.r2.downloadBuffer(invoice.xmlFileKey);
      return {
        xml: readXmlFromBuffer(buf, invoice.xmlFileKey) || '',
        unreadable: false,
      };
    } catch (err) {
      this.logger.warn(
        `Không đọc được XML của hóa đơn ${invoice.id}: ${(err as Error).message}`,
      );
      return { xml: '', unreadable: true };
    }
  }

  async fetch(invoice: FetchInput): Promise<FetchOutcome> {
    const { xml, unreadable } = await this.loadXml(invoice);
    let lookup: FetchedLookup = {
      providerCode: invoice.providerCode,
      lookupCode: invoice.lookupCode,
      lookupUrl: invoice.lookupUrl,
    };
    if (needsLookupDetection(lookup)) {
      // Không có XML thì dò theo MST người bán (ví dụ VinFast) để chọn đúng adapter.
      const detected = xml
        ? this.detector.detectFromXml(xml, invoice.sellerTaxCode)
        : this.detector.detectFromMetadata(
            null,
            invoice.sellerTaxCode,
            invoice.lookupCode,
            invoice.lookupUrl,
          );
      lookup = mergeDetectedLookup(lookup, detected);
    }

    if (invoice.direction === 'OUT') {
      const own = await this.sinvoice.fetchPdf({
        sellerTaxCode: invoice.sellerTaxCode,
        serialNo: invoice.serialNo,
        invoiceNo: invoice.invoiceNo,
        xml,
      });
      if (own.handled) {
        return 'pdf' in own
          ? { pdf: own.pdf, via: 'S-Invoice', lookup }
          : {
              error: own.error,
              failKind: classifyPdfFailure({ error: own.error }),
              via: 'S-Invoice',
              lookup,
            };
      }
    }

    const providerCode = lookup.providerCode || 'OTHER';
    const adapter =
      this.adapters.getAdapter(providerCode) ??
      this.adapters.getAdapter('XML_LINK');
    if (!adapter) {
      return {
        error: `Chưa có adapter tự động cho nhà cung cấp ${providerCode}. Mở cổng tra cứu để tải tay.`,
        failKind: 'manual',
        via: providerCode,
        lookup,
      };
    }
    const result = await adapter.downloadOriginalPdf({
      invoiceId: invoice.id,
      invoiceNo: invoice.invoiceNo,
      serialNo: invoice.serialNo,
      invoiceDate: invoice.invoiceDate,
      sellerTaxCode: invoice.sellerTaxCode,
      buyerTaxCode: invoice.buyerTaxCode,
      lookupCode: lookup.lookupCode,
      lookupUrl: lookup.lookupUrl,
      xmlContent: xml,
    });
    if (result.success && result.pdfBuffer) {
      return { pdf: result.pdfBuffer, via: adapter.providerCode, lookup };
    }
    const error = result.error || 'Tải PDF gốc từ nhà cung cấp thất bại';
    return {
      error: unreadable
        ? `${error} (không đọc được tệp XML trên kho lưu trữ)`
        : error,
      failKind: classifyPdfFailure(result),
      via: adapter.providerCode,
      lookup,
    };
  }
}
