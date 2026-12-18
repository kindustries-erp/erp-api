import { Logger } from '@nestjs/common';

import { sleep } from '@/common/utils/delay.util';

import {
  buildDateWindows,
  formatDateWindowLabel,
  splitDateWindow,
  toGdtDate,
} from '../helpers/gdt-date-window.helper';
import {
  fetchWithRetry,
  GdtNonJsonResponseError,
  GdtTokenExpiredError,
  parseGdtJson,
} from '../helpers/invoice-gdt.helper';
import type {
  GdtDirection,
  GdtInvoiceRef,
  GdtListParams,
  GdtListResult,
  GdtRawListItem,
  GdtRelativeInvoice,
  GdtSession,
  GdtSessionPort,
} from './gdt-portal.types';

export const GDT_API_BASE_URL = 'https://hoadondientu.gdt.gov.vn/api';
export const GDT_PROFILE_URL = `${GDT_API_BASE_URL}/security-taxpayer/profile`;
/** Trần trang mỗi đường truy vấn trong một cửa sổ ngày (50 bản ghi/trang). */
export const GDT_MAX_PAGES = 50;

interface QueryConfig {
  basePath: string;
  ttxlyList: number[];
  invoiceType: 'STANDARD' | 'CASH_REGISTER';
}

const listConfigs = (direction: GdtDirection): QueryConfig[] =>
  direction === 'IN'
    ? [
        {
          basePath: `${GDT_API_BASE_URL}/query/invoices/purchase`,
          ttxlyList: [5, 6],
          invoiceType: 'STANDARD',
        },
        {
          basePath: `${GDT_API_BASE_URL}/sco-query/invoices/purchase`,
          ttxlyList: [8],
          invoiceType: 'CASH_REGISTER',
        },
      ]
    : [
        {
          basePath: `${GDT_API_BASE_URL}/query/invoices/sold`,
          ttxlyList: [],
          invoiceType: 'STANDARD',
        },
      ];

/** Máy tính tiền chỉ có ở `sco-query`; hóa đơn thường ở `query`; chưa rõ thì thử cả hai. */
export const detailEndpoints = (
  taxInvoiceType: string | null | undefined,
): string[] => {
  if (taxInvoiceType === 'CASH_REGISTER') return ['sco-query'];
  if (taxInvoiceType === 'STANDARD') return ['query'];
  return ['query', 'sco-query'];
};

const authHeaders = (session: GdtSession): Record<string, string> => ({
  Authorization: `Bearer ${session.token}`,
  ...(session.cookies ? { Cookie: session.cookies } : {}),
});

const shortPath = (url: string) => url.replace(GDT_API_BASE_URL, '');

export interface GdtPortalClientOptions {
  /** Chờ giữa hai lần gọi danh sách để tránh bị chặn (mặc định 4–7 giây). */
  pageDelayMs?: () => number;
  logger?: Logger;
}

/**
 * Client HTTP của Cổng hóa đơn điện tử. Chỉ gọi mạng và trả dữ liệu thô, không ghi DB.
 * Token hết hạn giữa chừng thì gọi `session.relogin()` một lần rồi thử lại.
 */
export class GdtPortalClient {
  private readonly logger: Logger;
  private readonly pageDelayMs: () => number;

  constructor(
    private readonly sessions: GdtSessionPort,
    options: GdtPortalClientOptions = {},
  ) {
    this.logger = options.logger ?? new Logger(GdtPortalClient.name);
    this.pageDelayMs =
      options.pageDelayMs ?? (() => Math.round((4 + Math.random() * 3) * 1000));
  }

  /**
   * Danh sách hóa đơn theo khoảng ngày. Khoảng được chia thành cửa sổ `windowDays`; cổng từ chối (400)
   * hoặc chạm trần trang thì chia đôi cửa sổ và quét lại, không bỏ sót âm thầm.
   */
  async listInvoices(params: GdtListParams): Promise<GdtListResult> {
    let session = params.session;
    const rawItems: GdtRawListItem[] = [];
    const failedSegments: string[] = [];
    let totalFromPortal = 0;
    let pagesFetched = 0;
    let succeededRequests = 0;
    let truncatedWindows = 0;
    let first = true;
    const windows = buildDateWindows(
      params.dateFrom,
      params.dateTo,
      params.windowDays,
    );

    windowLoop: while (windows.length > 0) {
      const win = windows.shift()!;
      const mark = {
        items: rawItems.length,
        pages: pagesFetched,
        total: totalFromPortal,
        ok: succeededRequests,
        failed: failedSegments.length,
      };
      const rollback = () => {
        rawItems.length = mark.items;
        pagesFetched = mark.pages;
        totalFromPortal = mark.total;
        succeededRequests = mark.ok;
        failedSegments.length = mark.failed;
      };
      const label = formatDateWindowLabel(win);

      for (const cfg of listConfigs(params.direction)) {
        const ttxlys = cfg.ttxlyList.length ? cfg.ttxlyList : [null];
        for (const ttxly of ttxlys) {
          let state: string | null = null;
          let pathPages = 0;
          const segment = (page: number, reason: string) =>
            `${shortPath(cfg.basePath)}${ttxly !== null ? ` (ttxly=${ttxly})` : ''} ngày ${label} trang ${page}: ${reason}`;

          do {
            const url = new URL(cfg.basePath);
            url.searchParams.set('sort', 'tdlap:desc');
            url.searchParams.set('size', '50');
            let search = `tdlap=ge=${toGdtDate(win.from)}T00:00:00;tdlap=le=${toGdtDate(win.to)}T23:59:59`;
            if (ttxly !== null) search += `;ttxly==${ttxly}`;
            url.searchParams.set('search', search);
            if (state) url.searchParams.set('state', state);

            params.onProgress?.({ pagesFetched, windowLabel: label });
            if (!first) await sleep(this.pageDelayMs());
            first = false;

            const fetched = await this.fetchList(url, session);
            if (fetched.relogged) session = fetched.relogged;
            if (fetched.abort) {
              failedSegments.push(
                `token GDT hết hạn ngày ${label}: đăng nhập lại thất bại, dừng đồng bộ và giữ dữ liệu đã tải`,
              );
              break windowLoop;
            }
            const response = fetched.response;
            if (!response?.ok) {
              const parts =
                response?.status === 400 ? splitDateWindow(win) : null;
              if (parts) {
                rollback();
                windows.unshift(...parts);
                truncatedWindows++;
                continue windowLoop;
              }
              const reason = fetched.error ?? `HTTP ${response?.status}`;
              this.logger.warn(
                `Portal request failed - ${segment(pathPages + 1, reason)}`,
              );
              failedSegments.push(segment(pathPages + 1, reason));
              break;
            }

            const payload = await this.parsePage(url, response, session);
            if (!payload.data) {
              const reason = payload.error ?? `HTTP ${response.status}`;
              this.logger.warn(
                `Portal request failed - ${segment(pathPages + 1, reason)}`,
              );
              failedSegments.push(segment(pathPages + 1, reason));
              break;
            }
            succeededRequests++;
            if (pathPages === 0) totalFromPortal += payload.data.total ?? 0;
            for (const d of payload.data.datas ?? []) {
              rawItems.push({ ...d, __taxInvoiceType: cfg.invoiceType });
            }
            state = payload.data.state ?? null;
            pathPages++;
            pagesFetched++;
          } while (state && pathPages < GDT_MAX_PAGES);

          if (state) {
            truncatedWindows++;
            const parts = splitDateWindow(win);
            if (parts) {
              rollback();
              windows.unshift(...parts);
              continue windowLoop;
            }
            failedSegments.push(
              `${shortPath(cfg.basePath)}${ttxly !== null ? ` (ttxly=${ttxly})` : ''} ngày ${label}: vượt ${GDT_MAX_PAGES * 50} bản ghi, không chia nhỏ hơn được`,
            );
          }
        }
      }
    }

    return {
      rawItems,
      totalFromPortal,
      pagesFetched,
      succeededRequests,
      failedSegments,
      truncatedWindows,
      session,
    };
  }

  /** JSON chi tiết một hóa đơn (`invoices/detail`). Không lấy được thì trả null. */
  async fetchDetail(
    ref: GdtInvoiceRef,
    session: GdtSession,
  ): Promise<any | null> {
    const res = await this.getByRef('detail', ref, session);
    if (!res) return null;
    try {
      return await parseGdtJson(res);
    } catch (err) {
      if (!(err instanceof GdtNonJsonResponseError)) throw err;
      this.logger.warn(
        `Chi tiết ${ref.invoiceNo} trả non-JSON: ${err.snippet}`,
      );
      return null;
    }
  }

  /** Hóa đơn gốc của hóa đơn thay thế (2) hoặc điều chỉnh (3). Trạng thái khác trả null. */
  async fetchRelative(
    ref: GdtInvoiceRef,
    session: GdtSession,
  ): Promise<GdtRelativeInvoice | null> {
    if (ref.taxInvoiceStatus !== 2 && ref.taxInvoiceStatus !== 3) return null;
    const res = await this.getByRef('relative', ref, session);
    if (!res) return null;
    let json: any;
    try {
      json = await parseGdtJson(res);
    } catch (err) {
      if (!(err instanceof GdtNonJsonResponseError)) throw err;
      this.logger.warn(
        `Relative ${ref.invoiceNo} trả non-JSON: ${err.snippet}`,
      );
      return null;
    }
    if (!json || json.shdgoc == null || String(json.shdgoc).trim() === '') {
      return null;
    }
    return {
      shdgoc: String(json.shdgoc).trim(),
      khhdgoc: json.khhdgoc ? String(json.khhdgoc).trim() : null,
      khmshdgoc: json.khmshdgoc != null ? Number(json.khmshdgoc) : null,
      lhdgoc: json.lhdgoc != null ? Number(json.lhdgoc) : null,
      nbmst: json.nbmst ? String(json.nbmst).trim() : ref.sellerTaxCode,
    };
  }

  /** File XML (hoặc ZIP) gốc của hóa đơn. */
  async downloadXml(
    ref: GdtInvoiceRef,
    session: GdtSession,
  ): Promise<Buffer | null> {
    const res = await this.getByRef('export-xml', ref, session);
    if (!res) return null;
    return Buffer.from(await res.arrayBuffer());
  }

  /** Hồ sơ người nộp thuế của token (để kiểm đúng doanh nghiệp). 401/403 ném `GdtTokenExpiredError`. */
  async fetchTaxpayerProfile(session: GdtSession): Promise<any> {
    const res = await fetchWithRetry(GDT_PROFILE_URL, {
      headers: authHeaders(session),
    });
    if (res.status === 401 || res.status === 403)
      throw new GdtTokenExpiredError();
    if (!res.ok) throw new Error(`GDT_PROFILE_FETCH_FAILED:${res.status}`);
    return res.json();
  }

  /** Token còn dùng được hay không (gọi hồ sơ người nộp thuế). */
  async isTokenValid(session: GdtSession): Promise<boolean> {
    if (!session.token) return false;
    try {
      const res = await fetchWithRetry(GDT_PROFILE_URL, {
        headers: authHeaders(session),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async fetchList(
    url: URL,
    session: GdtSession,
  ): Promise<{
    response: Response | null;
    error?: string;
    relogged?: GdtSession;
    abort?: boolean;
  }> {
    try {
      return {
        response: await fetchWithRetry(url, { headers: authHeaders(session) }),
      };
    } catch (err: any) {
      if (!(err instanceof GdtTokenExpiredError)) {
        return {
          response: null,
          error:
            err?.name === 'AbortError'
              ? 'timeout (cổng thuế không phản hồi)'
              : String(err?.message ?? err),
        };
      }
      this.logger.warn(
        'Token hết hạn khi tải trang. Đang tự động đăng nhập lại...',
      );
      const fresh = await this.sessions.relogin();
      if (!fresh) return { response: null, abort: true };
      try {
        return {
          response: await fetchWithRetry(url, { headers: authHeaders(fresh) }),
          relogged: fresh,
        };
      } catch (retryErr: any) {
        return {
          response: null,
          error: String(retryErr?.message ?? retryErr),
          relogged: fresh,
        };
      }
    }
  }

  /** Cổng đôi khi trả trang HTML: thử lại tối đa 2 lần trước khi coi là lỗi. */
  private async parsePage(
    url: URL,
    first: Response,
    session: GdtSession,
  ): Promise<{
    data: { datas?: any[]; total?: number; state?: string } | null;
    error?: string;
  }> {
    let response: Response = first;
    let error: string | undefined;
    for (let attempt = 0; attempt <= 2; attempt++) {
      if (attempt > 0) {
        await sleep(2000 * attempt);
        try {
          response = await fetchWithRetry(url, {
            headers: authHeaders(session),
          });
        } catch (err: any) {
          return { data: null, error: String(err?.message ?? err) };
        }
        if (!response.ok)
          return { data: null, error: `HTTP ${response.status}` };
      }
      try {
        return { data: await parseGdtJson(response) };
      } catch (err) {
        if (!(err instanceof GdtNonJsonResponseError)) throw err;
        error = err.message;
        this.logger.warn(
          `Cổng thuế trả non-JSON (lần ${attempt + 1}/3) ${shortPath(url.toString())}: ${err.snippet}`,
        );
      }
    }
    return { data: null, error };
  }

  /** GET theo khóa hóa đơn, thử lần lượt các endpoint (`query`, `sco-query`). */
  private async getByRef(
    path: 'detail' | 'relative' | 'export-xml',
    ref: GdtInvoiceRef,
    session: GdtSession,
  ): Promise<Response | null> {
    const endpoints = detailEndpoints(ref.taxInvoiceType);
    let res: Response | null = null;
    for (let i = 0; i < endpoints.length; i++) {
      const url = new URL(
        `${GDT_API_BASE_URL}/${endpoints[i]}/invoices/${path}`,
      );
      url.searchParams.set('nbmst', ref.sellerTaxCode ?? '');
      url.searchParams.set('khhdon', ref.serialNo ?? '');
      url.searchParams.set('shdon', ref.invoiceNo);
      url.searchParams.set('khmshdon', '1');
      try {
        res = await fetchWithRetry(
          url.toString(),
          { headers: authHeaders(session) },
          i === endpoints.length - 1 ? 2 : 0,
        );
      } catch (err) {
        if (err instanceof GdtTokenExpiredError) throw err;
        this.logger.warn(
          `${path} ${ref.invoiceNo} lỗi: ${(err as Error).message}`,
        );
        res = null;
      }
      if (res?.ok) return res;
    }
    this.logger.warn(
      `Không lấy được ${path} cho hóa đơn ${ref.invoiceNo}: HTTP ${res?.status ?? 'Unknown'}`,
    );
    return null;
  }
}
