import { Injectable, Logger } from '@nestjs/common';

import {
  InvoiceProviderDetectorService,
  ProviderAdapterRegistry,
  readXmlFromBuffer,
} from '@/v2/core/einvoice-gdt-core/original-pdf';
import { R2Service } from '@/r2/r2.service';
import type { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';

import { SinvoiceOriginalPdfClient } from './sinvoice-original-pdf.client';

/** Thông tin tra cứu dò được từ XML; chỉ ghi khi hóa đơn còn thiếu. */
export interface FetchedLookup {
  providerCode: string | null;
  lookupCode: string | null;
  lookupUrl: string | null;
}

export interface FetchOutcome {
  pdf?: Buffer;
  error?: string;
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
    if (!invoice.xmlFileKey) return '';
    try {
      const buf = await this.r2.downloadBuffer(invoice.xmlFileKey);
      return readXmlFromBuffer(buf, invoice.xmlFileKey) || '';
    } catch (err) {
      this.logger.warn(
        `Không đọc được XML của hóa đơn ${invoice.id}: ${(err as Error).message}`,
      );
      return '';
    }
  }

  async fetch(invoice: FetchInput): Promise<FetchOutcome> {
    const xml = await this.readXml(invoice);
    const lookup: FetchedLookup = {
      providerCode: invoice.providerCode,
      lookupCode: invoice.lookupCode,
      lookupUrl: invoice.lookupUrl,
    };
    if (xml && (!lookup.providerCode || !lookup.lookupCode)) {
      const detected = this.detector.detectFromXml(xml, invoice.sellerTaxCode);
      lookup.providerCode = lookup.providerCode || detected.providerCode;
      lookup.lookupCode = lookup.lookupCode || detected.lookupCode;
      lookup.lookupUrl = lookup.lookupUrl || detected.lookupUrl;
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
          : { error: own.error, via: 'S-Invoice', lookup };
      }
    }

    const providerCode = lookup.providerCode || 'OTHER';
    const adapter =
      this.adapters.getAdapter(providerCode) ??
      this.adapters.getAdapter('XML_LINK');
    if (!adapter) {
      return {
        error: `Chưa có adapter tự động cho nhà cung cấp ${providerCode}. Mở cổng tra cứu để tải tay.`,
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
    return {
      error: result.error || 'Tải PDF gốc từ nhà cung cấp thất bại',
      via: adapter.providerCode,
      lookup,
    };
  }
}
