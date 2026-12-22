import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { fetchWithRetry } from '../fetch-with-retry.helper';
import {
  DownloadPdfParams,
  DownloadPdfResult,
  IProviderAdapter,
} from './provider-adapter.interface';
import { ProviderAdapterRegistry } from './provider-adapter.registry';

@Injectable()
export class HiloInvoiceAdapter implements IProviderAdapter, OnModuleInit {
  readonly providerCode = 'HILO';
  private readonly logger = new Logger(HiloInvoiceAdapter.name);
  private readonly defaultBaseUrl = 'https://gsm-einvoice.hilo.com.vn';

  constructor(private readonly registry: ProviderAdapterRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  canHandle(providerCode: string): boolean {
    const code = providerCode.toUpperCase();
    return code === this.providerCode || code === 'GSM';
  }

  async downloadOriginalPdf(
    params: DownloadPdfParams,
  ): Promise<DownloadPdfResult> {
    const searchKey = params.lookupCode?.trim();
    if (!searchKey) {
      return {
        success: false,
        source: 'failed',
        error: 'Thiếu mã tra cứu SearchKey của hóa đơn HILO / GSM',
      };
    }

    // lookup_url lưu từ XML thường có `/` cuối; ghép thành `…vn//` thì cổng trả 404.
    const baseUrl = (params.lookupUrl?.trim() || this.defaultBaseUrl).replace(
      /\/+$/,
      '',
    );

    try {
      const browserHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi,en-US;q=0.9,en;q=0.8',
      };

      // 1. Lấy token & cookies
      const homeRes = await fetchWithRetry(baseUrl, {
        headers: browserHeaders,
      });
      const homeHtml = await homeRes.text();
      const cookieHeader = this.cookieHeader(homeRes);

      const tokenMatch = homeHtml.match(
        /name="__RequestVerificationToken"\s+type="hidden"\s+value="([^"]+)"/,
      );
      const token = tokenMatch ? tokenMatch[1] : '';

      // 2. Tra cứu theo searchKey
      const postBody = new URLSearchParams({
        'Filter.SearchKey': searchKey,
      });
      if (token) postBody.append('__RequestVerificationToken', token);

      const searchRes = await fetchWithRetry(`${baseUrl}/`, {
        method: 'POST',
        headers: {
          ...browserHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: baseUrl,
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
        body: postBody.toString(),
      });
      if (!searchRes.ok) {
        return {
          success: false,
          source: 'failed',
          error: `Tra cứu trên cổng HILO thất bại (HTTP ${searchRes.status})`,
          failKind: 'retryable',
        };
      }

      const searchHtml = await searchRes.text();

      // 3. Trích xuất ID nội bộ của hóa đơn
      const templateMatch = searchHtml.match(/ShowInvTemplate\('([^']+)'/);
      if (!templateMatch) {
        return {
          success: false,
          source: 'failed',
          error: `Không tìm thấy hóa đơn trên cổng HILO với mã tra cứu: ${searchKey}`,
          failKind: 'not_found',
        };
      }
      const hiloInvId = templateMatch[1];

      // 4. Tải file PDF gốc
      const pdfUrl = `${baseUrl}/Inv/GetPdf?ID=${encodeURIComponent(hiloInvId)}`;
      const pdfRes = await fetchWithRetry(pdfUrl, {
        headers: {
          ...browserHeaders,
          Accept: 'application/pdf,application/octet-stream,*/*',
          Referer: baseUrl,
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
      });

      if (!pdfRes.ok) {
        return {
          success: false,
          source: 'failed',
          error: `Tải PDF từ cổng HILO thất bại (HTTP ${pdfRes.status})`,
        };
      }

      const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
      if (!this.isValidPdf(pdfBuffer)) {
        return {
          success: false,
          source: 'failed',
          error:
            'Dữ liệu nhận về từ cổng HILO không phải định dạng PDF hợp lệ.',
        };
      }

      this.logger.log(
        `Successfully downloaded HILO/GSM PDF for ${searchKey} (size: ${pdfBuffer.length} bytes)`,
      );

      return {
        success: true,
        source: 'provider_original',
        pdfBuffer,
        contentType: 'application/pdf',
      };
    } catch (err: any) {
      this.logger.error(`Hilo adapter error: ${err.message}`);
      return {
        success: false,
        source: 'failed',
        error: `Lỗi kết nối cổng HILO: ${err.message}`,
      };
    }
  }

  /** Gửi lại mọi cookie cổng cấp (antiforgery + temp data), không chỉ cookie đầu tiên. */
  private cookieHeader(res: Response): string {
    const list =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (res.headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,=\s]+=)/);
    return list
      .map((c) => c.split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  }

  private isValidPdf(buffer: Buffer): boolean {
    if (!buffer || buffer.length < 500) return false;
    return buffer.slice(0, 4).toString() === '%PDF';
  }
}
