import type {
  SinvoiceCredentials,
  SinvoiceInvoicePayload,
  SinvoiceListItem,
  SinvoiceLookupItem,
  SinvoicePdfFile,
} from './sinvoice.types';

/** Tài liệu khuyến nghị 60–90 giây; không gửi lại cùng `transactionUuid` trước khi hết thời gian này. */
export const SINVOICE_TIMEOUT_MS = 90_000;

/** Tra id chỉ để mở link nhanh, không bắt người dùng chờ như khi lập hóa đơn. */
const FIND_ID_TIMEOUT_MS = 15_000;
const FIND_ID_PAGE_SIZE = 1000;

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

/** Lỗi đã dịch sang tiếng Việt; `code` là mã Viettel (nếu có), `timeout` khi không biết Viettel đã nhận chưa. */
export class SinvoiceApiError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly httpStatus: number | null,
    readonly timeout = false,
  ) {
    super(message);
    this.name = 'SinvoiceApiError';
  }
}

const KNOWN: Record<string, string> = {
  TRANSACTION_UUID_INVALID: 'Mã giao dịch đã được dùng để lập hóa đơn.',
  TRANSACTION_UUID_LENGTH_INVALID: 'Mã giao dịch phải dài 10–36 ký tự.',
  NOT_FOUND_DATA: 'SInvoice không tìm thấy dữ liệu.',
  INVOICE_SERIAL_NOT_FOUND:
    'Ký hiệu hóa đơn không tồn tại hoặc không hoạt động trên SInvoice.',
  VAT_AMOUNT_INVALID: 'Tiền thuế không hợp lệ.',
  VAT_PERCENTAGE_INVALID: 'Thuế suất không hợp lệ.',
  JSON_PARSE_ERROR: 'Dữ liệu gửi SInvoice sai định dạng.',
};

type Body = Record<string, unknown>;

/** Viettel trả lỗi theo 2 dạng: `{errorCode, description}` (HTTP 200) và `{code, message, data}` / `{status, message}`. */
export function readSinvoiceError(
  status: number,
  body: Body | null,
): SinvoiceApiError | null {
  const errorCode =
    typeof body?.errorCode === 'string' && body.errorCode ? body.errorCode : '';
  if (status >= 200 && status < 300 && !errorCode) return null;
  const code =
    errorCode ||
    (typeof body?.message === 'string' ? body.message : '') ||
    null;
  if (status === 401)
    return new SinvoiceApiError(
      'SInvoice từ chối xác thực (sai tài khoản/mật khẩu hoặc API key, tài khoản chưa bật quyền API, hoặc Viettel đang yêu cầu captcha khi đăng nhập bằng mật khẩu).',
      code,
      status,
    );
  if (code && KNOWN[code])
    return new SinvoiceApiError(KNOWN[code], code, status);
  if (code === 'GENERAL')
    return new SinvoiceApiError(
      'SInvoice lỗi chung (thường do phiên đăng nhập hết hạn hoặc mẫu/ký hiệu chưa hoạt động).',
      code,
      status,
    );
  const detail = [body?.description, body?.data]
    .filter((v) => typeof v === 'string' && v)
    .join(' ');
  return new SinvoiceApiError(
    `SInvoice báo lỗi${code ? ` ${code}` : ''}${detail ? `: ${detail}` : ` (HTTP ${status}).`}`,
    code,
    status,
  );
}

/**
 * Client Viettel SInvoice (Basic Auth, JSON). Không giữ trạng thái; mỗi lời gọi một request.
 * Lưu ý: hai request cùng `transactionUuid` gửi đồng thời sẽ thành hai hóa đơn, nên bên gọi phải khóa.
 */
export class SinvoiceClient {
  constructor(
    private readonly creds: SinvoiceCredentials,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
    private readonly timeoutMs = SINVOICE_TIMEOUT_MS,
  ) {}

  /** Tạo nháp (không số, không ký). Thành công không trả id; tra lại bằng `transactionUuid`. */
  async createDraft(payload: SinvoiceInvoicePayload): Promise<Body> {
    return this.post(
      `InvoiceAPI/InvoiceWS/createOrUpdateInvoiceDraft/${this.taxCode()}`,
      'json',
      payload,
    );
  }

  /** PDF xem trước, Viettel không lưu dữ liệu. */
  async previewDraft(
    payload: SinvoiceInvoicePayload,
  ): Promise<SinvoicePdfFile> {
    const body = await this.post(
      `InvoiceAPI/InvoiceUtilsWS/createInvoiceDraftPreview/${this.taxCode()}`,
      'json',
      payload,
    );
    const base64 = typeof body.fileToBytes === 'string' ? body.fileToBytes : '';
    if (!base64)
      throw new SinvoiceApiError('SInvoice không trả file PDF.', null, 200);
    return {
      fileName:
        typeof body.fileName === 'string' ? body.fileName : 'hoa-don-nhap.pdf',
      base64,
    };
  }

  /** Tra theo mã giao dịch; tìm được cả nháp (`status` = "Hóa đơn gốc nháp"). Rỗng = không còn trên SInvoice. */
  async searchByTransactionUuid(
    transactionUuid: string,
  ): Promise<SinvoiceLookupItem[]> {
    let body: Body;
    try {
      body = await this.post(
        'InvoiceAPI/InvoiceWS/searchInvoiceByTransactionUuid',
        'form',
        { supplierTaxCode: this.creds.supplierTaxCode, transactionUuid },
      );
    } catch (e) {
      // Không có hóa đơn với mã này: Viettel trả 400 `NOT_FOUND_DATA`, không phải danh sách rỗng.
      if (e instanceof SinvoiceApiError && e.code === 'NOT_FOUND_DATA')
        return [];
      throw e;
    }
    return Array.isArray(body.result)
      ? (body.result as SinvoiceLookupItem[])
      : [];
  }

  /**
   * Id nội bộ của hóa đơn/nháp. `createDraft` và `searchByTransactionUuid` không trả id, còn `getInvoices`
   * có trả nhưng không lọc được theo mã giao dịch, nên lọc theo ngày lập (`yyyy-MM-dd`) và ký hiệu rồi tự khớp.
   */
  async findInvoiceId(q: {
    transactionUuid: string;
    date: string;
    invoiceSeries: string;
  }): Promise<string | null> {
    let body: Body;
    try {
      body = await this.post(
        `InvoiceAPI/InvoiceUtilsWS/getInvoices/${this.taxCode()}`,
        'json',
        {
          startDate: q.date,
          endDate: q.date,
          invoiceSeri: q.invoiceSeries,
          rowPerPage: FIND_ID_PAGE_SIZE,
          pageNum: 1,
        },
        Math.min(this.timeoutMs, FIND_ID_TIMEOUT_MS),
      );
    } catch (e) {
      if (e instanceof SinvoiceApiError && e.code === 'NOT_FOUND_DATA')
        return null;
      throw e;
    }
    const items = Array.isArray(body.invoices)
      ? (body.invoices as SinvoiceListItem[])
      : [];
    const id = items.find(
      (i) => i.transactionUuid === q.transactionUuid,
    )?.invoiceId;
    return id ? String(id) : null;
  }

  private taxCode() {
    return encodeURIComponent(this.creds.supplierTaxCode);
  }

  /** API key nếu có, không thì Basic Auth tài khoản/mật khẩu. */
  private authHeaders(): Record<string, string> {
    const k = this.creds.apiKey;
    if (k?.key)
      return { 'APP-KID': k.appKid, 'X-KID': k.kid, 'X-API-KEY': k.key };
    const basic = Buffer.from(
      `${this.creds.username}:${this.creds.password ?? ''}`,
    ).toString('base64');
    return { Authorization: `Basic ${basic}` };
  }

  private async post(
    path: string,
    kind: 'json' | 'form',
    data: object,
    timeoutMs = this.timeoutMs,
  ): Promise<Body> {
    const base = this.creds.apiUrl.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(`${base}/${path}`, {
        method: 'POST',
        headers: {
          ...this.authHeaders(),
          Accept: 'application/json',
          'Content-Type':
            kind === 'json'
              ? 'application/json'
              : 'application/x-www-form-urlencoded',
        },
        body:
          kind === 'json'
            ? JSON.stringify(data)
            : new URLSearchParams(data as Record<string, string>).toString(),
        signal: controller.signal,
      });
    } catch (e) {
      const aborted = (e as { name?: string })?.name === 'AbortError';
      throw new SinvoiceApiError(
        aborted
          ? 'SInvoice không phản hồi trong thời gian chờ; kiểm tra lại trạng thái trước khi gửi lại.'
          : 'Không kết nối được SInvoice.',
        null,
        null,
        aborted,
      );
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let body: Body | null = null;
    try {
      body = text ? (JSON.parse(text) as Body) : {};
    } catch {
      body = null;
    }
    const err = readSinvoiceError(res.status, body);
    if (err) throw err;
    if (!body)
      throw new SinvoiceApiError(
        'SInvoice trả dữ liệu không đọc được.',
        null,
        res.status,
      );
    return body;
  }
}
