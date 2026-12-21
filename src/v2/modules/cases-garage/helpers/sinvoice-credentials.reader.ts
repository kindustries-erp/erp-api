import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { SinvoiceConfig } from '@/sinvoice/entities/sinvoice-config.entity';
import type {
  SinvoiceApiKey,
  SinvoiceCredentials,
} from '@/v2/core/engines/sinvoice';

const DEFAULT_API_URL =
  'https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/';

const apiKeyOf = (
  appKid: string | null | undefined,
  kid: string,
  key: string | null | undefined,
): SinvoiceApiKey | null =>
  appKid?.trim() && key?.trim()
    ? { appKid: appKid.trim(), kid, key: key.trim() }
    : null;

/**
 * Cấu hình SInvoice từ env của tiến trình API (ưu tiên hơn DB), theo file `.env.<tenant>-<stage>`:
 * - `SINVOICE_USERNAME` (tài khoản, là `X-KID`) và/hoặc `SINVOICE_SUPPLIER_TAX_CODE` (mặc định = tài khoản, vì Viettel
 *   dùng tài khoản làm MST trên URL); đặt một trong hai là bật chế độ env
 * - `SINVOICE_APP_KID` + `SINVOICE_API_KEY` (khuyến nghị) hoặc `SINVOICE_PASSWORD`
 * - `SINVOICE_TEMPLATE_CODE`, `SINVOICE_INVOICE_SERIES` (bắt buộc), `SINVOICE_INVOICE_TYPE` (mặc định 1),
 *   `SINVOICE_API_URL` (mặc định API Viettel; test và production dùng chung URL, khác tài khoản)
 * Không đặt cả hai thì trả null để đọc DB. Đã bật mà thiếu biến bắt buộc là 400.
 */
export function sinvoiceEnvCredentials(
  env: NodeJS.ProcessEnv = process.env,
): SinvoiceCredentials | null {
  const supplier =
    env.SINVOICE_SUPPLIER_TAX_CODE?.trim() || env.SINVOICE_USERNAME?.trim();
  if (!supplier) return null;
  const username = env.SINVOICE_USERNAME?.trim() || supplier;
  const apiKey = apiKeyOf(env.SINVOICE_APP_KID, username, env.SINVOICE_API_KEY);
  const password = env.SINVOICE_PASSWORD || null;
  const templateCode = env.SINVOICE_TEMPLATE_CODE?.trim();
  const invoiceSeries = env.SINVOICE_INVOICE_SERIES?.trim();
  const missing = [
    !apiKey && !password && 'SINVOICE_APP_KID + SINVOICE_API_KEY',
    !templateCode && 'SINVOICE_TEMPLATE_CODE',
    !invoiceSeries && 'SINVOICE_INVOICE_SERIES',
  ].filter(Boolean);
  if (missing.length || !templateCode || !invoiceSeries)
    throw new BadRequestException(
      `Cấu hình SInvoice trong env còn thiếu: ${missing.join(', ')}.`,
    );
  return {
    apiUrl: env.SINVOICE_API_URL?.trim() || DEFAULT_API_URL,
    username,
    password,
    apiKey,
    supplierTaxCode: supplier,
    templateCode,
    invoiceSeries,
    invoiceType: env.SINVOICE_INVOICE_TYPE?.trim() || '1',
  };
}

/**
 * Tài khoản SInvoice: env trước (`sinvoiceEnvCredentials`), không có thì `sinvoice_configs` đang bật.
 * Có `app_kid` + `app_key` thì dùng API key (`X-KID` = tài khoản), không thì mật khẩu.
 */
export async function readSinvoiceCredentials(
  m: EntityManager,
): Promise<SinvoiceCredentials> {
  const fromEnv = sinvoiceEnvCredentials();
  if (fromEnv) return fromEnv;
  const c = await m.findOne(SinvoiceConfig, {
    where: { isActive: true },
    order: { updatedAt: 'DESC' },
  });
  const supplier = c?.supplierTaxCode?.trim();
  const username = c?.username?.trim() || supplier;
  const apiKey = username ? apiKeyOf(c?.appKid, username, c?.appKey) : null;
  if (!c || !supplier || !username || (!apiKey && !c.password))
    throw new BadRequestException(
      'Chưa cấu hình tài khoản SInvoice (env SINVOICE_* hoặc cấu hình SInvoice: MST, API key hoặc mật khẩu).',
    );
  if (!c.templateCode?.trim() || !c.invoiceSeries?.trim())
    throw new BadRequestException(
      'Chưa cấu hình mẫu số và ký hiệu hóa đơn trong cấu hình SInvoice.',
    );
  return {
    apiUrl: c.apiUrl?.trim() || DEFAULT_API_URL,
    username,
    password: c.password,
    apiKey,
    supplierTaxCode: supplier,
    templateCode: c.templateCode.trim(),
    invoiceSeries: c.invoiceSeries.trim(),
    invoiceType: c.invoiceType?.trim() || '1',
  };
}
