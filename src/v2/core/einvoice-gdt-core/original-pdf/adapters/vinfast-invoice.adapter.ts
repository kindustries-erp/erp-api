import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { DigitCaptchaOcrService } from '../captcha-ocr/digit-captcha-ocr.service';
import { fetchWithRetry } from '../fetch-with-retry.helper';
import {
  DownloadPdfParams,
  DownloadPdfResult,
  IProviderAdapter,
} from './provider-adapter.interface';
import { ProviderAdapterRegistry } from './provider-adapter.registry';
import {
  extractVerificationToken,
  extractVinfastCheckCode,
  isVinfastNotFound,
  isVinfastRejected,
  readVinfastLookupFields,
  VinfastLookupFields,
} from './vinfast-lookup.helper';

export const VINFAST_PORTAL_URL = 'https://e-invoice-tt78.vingroup.net';
export const VINFAST_SEARCH_PATH = '/HomVinNoLogin/SearchByFkey/';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
/** Số lần gửi form (mỗi lần một captcha mới). Sai captcha và không có HĐ trả cùng một câu. */
const MAX_SUBMITS = 3;
/** Số ảnh captcha tối đa mỗi lần gửi khi OCR đọc thiếu số. */
const MAX_CAPTCHA_READS = 3;
/** Số lần cổng báo không thấy HĐ để kết luận `not_found` (một lần có thể do đọc sai captcha). */
const MIN_NOT_FOUND = 2;

type Outcome =
  | { kind: 'pdf'; pdf: Buffer }
  | { kind: 'not_found' | 'unreadable' | 'rejected' | 'no_link' };

/**
 * Tải PDF gốc hóa đơn VinFast (cổng VNPT white-label) bằng form tra cứu theo Fkey.
 * Captcha 4 chữ số đọc bằng `DigitCaptchaOcrService` chạy cục bộ.
 * Các lượt tra cứu VinFast chạy lần lượt, cách nhau `minGapMs`, để không dồn cổng.
 */
@Injectable()
export class VinfastInvoiceAdapter implements IProviderAdapter, OnModuleInit {
  readonly providerCode = 'VINFAST';
  private readonly logger = new Logger(VinfastInvoiceAdapter.name);
  protected minGapMs = 1000;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly ocr: DigitCaptchaOcrService,
    private readonly registry: ProviderAdapterRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  canHandle(providerCode: string): boolean {
    return providerCode.toUpperCase() === this.providerCode;
  }

  downloadOriginalPdf(params: DownloadPdfParams): Promise<DownloadPdfResult> {
    const fields = readVinfastLookupFields(params);
    if (!fields) {
      return Promise.resolve({
        success: false,
        source: 'failed',
        error:
          'XML hóa đơn VinFast thiếu Fkey (TTKhac "key") hoặc số/ký hiệu hóa đơn, không tra cứu tự động được',
        failKind: 'manual',
      });
    }
    const run = this.queue.then(() => this.lookup(fields));
    this.queue = run
      .catch(() => undefined)
      .then(() => new Promise((r) => setTimeout(r, this.minGapMs)));
    return run;
  }

  private async lookup(
    fields: VinfastLookupFields,
  ): Promise<DownloadPdfResult> {
    const ref = `${fields.serial}/${fields.invoiceNo}`;
    try {
      let notFound = 0;
      for (let submit = 1; submit <= MAX_SUBMITS; submit += 1) {
        const outcome = await this.submitOnce(fields);
        if (outcome.kind === 'pdf') {
          return {
            success: true,
            source: 'provider_original',
            pdfBuffer: outcome.pdf,
            contentType: 'application/pdf',
          };
        }
        if (outcome.kind === 'rejected') {
          return this.fail(
            'Cổng VinFast chặn yêu cầu (Request Rejected), cần tra cứu tay',
            'manual',
          );
        }
        if (outcome.kind === 'no_link') {
          return this.fail(
            'Cổng VinFast tìm thấy hóa đơn nhưng không có link tải PDF',
            'retryable',
          );
        }
        if (outcome.kind === 'not_found') notFound += 1;
      }
      if (notFound >= MIN_NOT_FOUND) {
        return this.fail(
          `Cổng VinFast không tìm thấy hóa đơn ${ref} (${notFound}/${MAX_SUBMITS} lần tra theo Fkey, mẫu ${fields.pattern})`,
          'not_found',
        );
      }
      return this.fail(
        `Không đọc được captcha cổng VinFast cho hóa đơn ${ref}`,
        'retryable',
      );
    } catch (err: any) {
      this.logger.warn(`VinFast ${ref}: ${err?.message ?? err}`);
      return this.fail(
        `Lỗi kết nối cổng VinFast: ${err?.message ?? err}`,
        'retryable',
      );
    }
  }

  /** Một phiên: mở trang, đọc captcha, gửi form, tải PDF nếu có link. */
  private async submitOnce(fields: VinfastLookupFields): Promise<Outcome> {
    const jar = new Map<string, string>();
    const page = await this.get(VINFAST_SEARCH_PATH, jar);
    const pageHtml = await page.text();
    if (isVinfastRejected(pageHtml)) return { kind: 'rejected' };
    const token = extractVerificationToken(pageHtml) ?? '';

    const captcha = await this.readCaptcha(jar);
    if (!captcha) return { kind: 'unreadable' };

    const body = new URLSearchParams({
      __RequestVerificationToken: token,
      strTaxCode: fields.taxCode,
      strInvPattern: fields.pattern,
      strInvSerial: fields.serial,
      strInvNo: fields.invoiceNo,
      strFkey: fields.fkey,
      captch: captcha,
    });
    const res = await fetchWithRetry(
      `${VINFAST_PORTAL_URL}${VINFAST_SEARCH_PATH.replace(/\/$/, '')}`,
      {
        method: 'POST',
        headers: this.headers(jar, {
          'Content-Type': 'application/x-www-form-urlencoded',
        }),
        body: body.toString(),
        redirect: 'manual',
      },
    );
    this.keepCookies(res, jar);
    const html = await res.text();
    if (isVinfastRejected(html)) return { kind: 'rejected' };
    const checkCode = extractVinfastCheckCode(html);
    if (!checkCode) {
      return isVinfastNotFound(html)
        ? { kind: 'not_found' }
        : { kind: 'no_link' };
    }
    const pdfRes = await this.get(
      `/BaseVin/downloadPDF?checkCode=${checkCode}`,
      jar,
    );
    const pdf = Buffer.from(await pdfRes.arrayBuffer());
    if (!pdfRes.ok || pdf.subarray(0, 4).toString() !== '%PDF') {
      throw new Error(`Tải PDF VinFast không hợp lệ (HTTP ${pdfRes.status})`);
    }
    return { kind: 'pdf', pdf };
  }

  /** Lấy captcha mới tới khi OCR đọc đủ 4 chữ số; hết lượt thì trả rỗng. */
  private async readCaptcha(jar: Map<string, string>): Promise<string> {
    for (let i = 0; i < MAX_CAPTCHA_READS; i += 1) {
      const res = await this.get(`/CaptchaVin/Show?t=${Date.now()}`, jar);
      if (!res.ok) continue;
      const text = await this.ocr.recognize(
        Buffer.from(await res.arrayBuffer()),
      );
      if (/^\d{4}$/.test(text)) return text;
    }
    return '';
  }

  private async get(path: string, jar: Map<string, string>): Promise<Response> {
    const res = await fetchWithRetry(`${VINFAST_PORTAL_URL}${path}`, {
      headers: this.headers(jar),
    });
    this.keepCookies(res, jar);
    return res;
  }

  private headers(
    jar: Map<string, string>,
    extra: Record<string, string> = {},
  ): Record<string, string> {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    return {
      'User-Agent': USER_AGENT,
      'Accept-Language': 'vi-VN,vi;q=0.9',
      Referer: `${VINFAST_PORTAL_URL}${VINFAST_SEARCH_PATH}`,
      ...(cookie ? { Cookie: cookie } : {}),
      ...extra,
    };
  }

  private keepCookies(res: Response, jar: Map<string, string>): void {
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private fail(
    error: string,
    failKind: DownloadPdfResult['failKind'],
  ): DownloadPdfResult {
    return { success: false, source: 'failed', error, failKind };
  }
}
