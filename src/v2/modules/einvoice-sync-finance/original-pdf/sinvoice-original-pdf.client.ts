import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { SinvoiceConfig } from '@/sinvoice/entities/sinvoice-config.entity';

import {
  isPdfBuffer,
  sinvoiceInvoiceNo,
  sinvoiceTemplateCode,
} from './original-pdf.helper';

const FILE_PATH = '/InvoiceAPI/InvoiceUtilsWS/getInvoiceRepresentationFile';
const TIMEOUT_MS = 30_000;

export interface SinvoicePdfRequest {
  sellerTaxCode: string | null;
  serialNo: string | null;
  invoiceNo: string;
  xml?: string | null;
}

/** `handled = false`: không phải hóa đơn do công ty phát hành qua S-Invoice, để luồng adapter xử lý. */
export type SinvoicePdfResult =
  | { handled: false }
  | { handled: true; pdf: Buffer }
  | { handled: true; error: string };

/**
 * PDF gốc của hóa đơn bán ra do chính công ty phát hành qua Viettel S-Invoice.
 * Gọi API đọc file `getInvoiceRepresentationFile` bằng tài khoản `sinvoice_configs` đang bật;
 * chỉ đọc, không phát hành hay hủy hóa đơn. XML đầu ra từ Cổng không có mã tra cứu nên cần đường này.
 */
@Injectable()
export class SinvoiceOriginalPdfClient {
  private readonly logger = new Logger(SinvoiceOriginalPdfClient.name);

  constructor(
    @InjectRepository(SinvoiceConfig)
    private readonly configRepo: Repository<SinvoiceConfig>,
  ) {}

  private activeConfig(): Promise<SinvoiceConfig | null> {
    return this.configRepo.findOne({
      where: { isActive: true },
      order: { updatedAt: 'DESC' },
    });
  }

  async fetchPdf(req: SinvoicePdfRequest): Promise<SinvoicePdfResult> {
    const config = await this.activeConfig();
    const supplier = config?.supplierTaxCode?.trim();
    if (
      !config ||
      !supplier ||
      !config.username ||
      !config.password ||
      !config.apiUrl ||
      supplier !== req.sellerTaxCode?.trim()
    ) {
      return { handled: false };
    }

    const body = {
      supplierTaxCode: supplier,
      invoiceNo: sinvoiceInvoiceNo(req.serialNo, req.invoiceNo),
      templateCode: sinvoiceTemplateCode(
        req.xml,
        process.env.SINVOICE_TEMPLATE_CODE,
      ),
      fileType: 'PDF',
    };
    const auth = Buffer.from(`${config.username}:${config.password}`).toString(
      'base64',
    );
    try {
      const res = await fetch(
        `${config.apiUrl.replace(/\/$/, '')}${FILE_PATH}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      const pdf = json?.fileToBytes
        ? Buffer.from(String(json.fileToBytes), 'base64')
        : null;
      if (res.ok && isPdfBuffer(pdf)) return { handled: true, pdf };
      const reason =
        json?.data ||
        json?.description ||
        json?.message ||
        `HTTP ${res.status}`;
      return {
        handled: true,
        error: `S-Invoice không trả PDF cho ${body.invoiceNo} (mẫu ${body.templateCode}): ${String(reason).slice(0, 200)}`,
      };
    } catch (err) {
      this.logger.warn(
        `S-Invoice ${body.invoiceNo} lỗi: ${(err as Error).message}`,
      );
      return {
        handled: true,
        error: `Không gọi được S-Invoice: ${(err as Error).message}`,
      };
    }
  }
}
