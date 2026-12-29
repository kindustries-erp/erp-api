import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { SinvoiceConfig } from '@/sinvoice/entities/sinvoice-config.entity';
import type {
  SinvoiceApiKey,
  SinvoiceCredentials,
} from '@/v2/core/engines/sinvoice';
import { CompanyProfileManagement } from '@/v2/modules/company-profile-management/entities/company-profile-management.entity';

const DEFAULT_API_URL =
  'https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/';

/** Tài khoản test Viettel cấp cho đối tác. */
const TEST_ACCOUNT_PREFIX = '0100109106-';
const MISSING_COMPANY_TAX_CODE =
  'Chưa có mã số thuế trong Thông tin công ty nên không xuất được hóa đơn.';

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
 * - `SINVOICE_USERNAME` (tài khoản, là `X-KID`) và/hoặc `SINVOICE_SUPPLIER_TAX_CODE`; đặt một trong hai là bật
 *   chế độ env. MST người bán lấy từ Thông tin công ty; `SINVOICE_SUPPLIER_TAX_CODE` ghi đè (dùng cho tài khoản test)
 * - `SINVOICE_PASSWORD` (Basic Auth, ưu tiên); chưa có mật khẩu mới dùng `SINVOICE_APP_KID` + `SINVOICE_API_KEY`
 * - `SINVOICE_TEMPLATE_CODE`, `SINVOICE_INVOICE_SERIES` (bắt buộc), `SINVOICE_INVOICE_TYPE` (mặc định 1),
 *   `SINVOICE_API_URL` (mặc định API Viettel; test và production dùng chung URL, khác tài khoản)
 * Không đặt cả hai thì trả null để đọc DB. Đã bật mà thiếu biến bắt buộc là 400.
 */
export function sinvoiceEnvCredentials(
  env: NodeJS.ProcessEnv = process.env,
  companyTaxCode: string | null = null,
): SinvoiceCredentials | null {
  const override = env.SINVOICE_SUPPLIER_TAX_CODE?.trim();
  const account = env.SINVOICE_USERNAME?.trim();
  const username = account || override;
  if (!username) return null;
  const supplier = override || companyTaxCode;
  if (!supplier) throw new BadRequestException(MISSING_COMPANY_TAX_CODE);
  if (!override && username.startsWith(TEST_ACCOUNT_PREFIX))
    throw new BadRequestException(
      `Tài khoản SInvoice ${username} là tài khoản test, không dùng được với MST công ty ${supplier}. Khi thử nghiệm hãy đặt SINVOICE_SUPPLIER_TAX_CODE=${username}.`,
    );
  const password = env.SINVOICE_PASSWORD || null;
  const apiKey = password
    ? null
    : apiKeyOf(env.SINVOICE_APP_KID, username, env.SINVOICE_API_KEY);
  const templateCode = env.SINVOICE_TEMPLATE_CODE?.trim();
  const invoiceSeries = env.SINVOICE_INVOICE_SERIES?.trim();
  const missing = [
    !apiKey && !password && 'SINVOICE_PASSWORD',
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
 * MST người bán lấy từ Thông tin công ty (`company_profile_management`), không có mới dùng MST ở cấu hình.
 * Có mật khẩu thì dùng tài khoản/mật khẩu (Basic Auth); chưa có mới dùng `app_kid` + `app_key` (`X-KID` = tài khoản).
 */
export async function readSinvoiceCredentials(
  m: EntityManager,
): Promise<SinvoiceCredentials> {
  const company = await m.findOne(CompanyProfileManagement, {
    where: { isDeleted: false },
    order: { createdAt: 'ASC' },
  });
  const companyTaxCode = company?.taxCode?.trim() || null;
  const fromEnv = sinvoiceEnvCredentials(process.env, companyTaxCode);
  if (fromEnv) return fromEnv;
  const c = await m.findOne(SinvoiceConfig, {
    where: { isActive: true },
    order: { updatedAt: 'DESC' },
  });
  const supplier = companyTaxCode ?? c?.supplierTaxCode?.trim();
  const username =
    c?.username?.trim() || c?.supplierTaxCode?.trim() || supplier;
  const apiKey =
    username && !c?.password ? apiKeyOf(c?.appKid, username, c?.appKey) : null;
  if (!c || !supplier || !username || (!apiKey && !c.password))
    throw new BadRequestException(
      'Chưa cấu hình tài khoản SInvoice (env SINVOICE_* hoặc cấu hình SInvoice: tài khoản và mật khẩu).',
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
