import { normalizeVietnamese } from '@/v2/core/platform/base/helpers/text-normalize.util';

/** Khóa so khớp tên đối tượng: bỏ dấu, chữ thường, gộp khoảng trắng ("Nguyễn  Văn A" -> "nguyen van a"). */
export function partnerNameKey(name: string | null | undefined): string {
  return normalizeVietnamese(name).slice(0, 255);
}

export interface VoucherPartnerRow {
  partner_name: string;
  payer_type: string | null;
  voucher_type: string;
  qr_bank_bin: string | null;
  qr_bank_code: string | null;
  qr_account_number: string | null;
  qr_account_name: string | null;
  last_used_at: Date;
  use_count: number;
}

export interface PartnerSeed {
  name: string;
  nameKey: string;
  payerType: string | null;
  bankBin: string | null;
  bankCode: string | null;
  accountNumber: string;
  accountName: string | null;
  useCount: number;
  lastUsedAt: Date;
}

export const cleanPartnerText = (
  value: string | null | undefined,
  max: number,
): string | null => {
  const text = value?.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
};

/**
 * Gom các dòng (tên đối tượng × thông tin chuyển khoản) của phiếu V2 thành danh bạ: một đối tượng
 * theo `(name_key, account_number)`. Phiếu thu chỉ ghi tên (tài khoản QR của phiếu thu là của công ty).
 * Dòng mới nhất quyết định cách viết tên và thông tin ngân hàng.
 */
export function buildPartnerSeeds(rows: VoucherPartnerRow[]): PartnerSeed[] {
  const byKey = new Map<string, PartnerSeed>();
  const sorted = [...rows].sort(
    (a, b) =>
      new Date(a.last_used_at).getTime() - new Date(b.last_used_at).getTime(),
  );
  for (const row of sorted) {
    const name = cleanPartnerText(row.partner_name, 255);
    const nameKey = partnerNameKey(name);
    if (!name || !nameKey) continue;
    const isPayment = row.voucher_type === 'PAYMENT';
    const accountNumber =
      (isPayment && cleanPartnerText(row.qr_account_number, 50)) || '';
    const key = `${nameKey}|${accountNumber}`;
    const prev = byKey.get(key);
    byKey.set(key, {
      name,
      nameKey,
      payerType:
        cleanPartnerText(row.payer_type, 10) ?? prev?.payerType ?? null,
      bankBin: accountNumber ? cleanPartnerText(row.qr_bank_bin, 10) : null,
      bankCode: accountNumber ? cleanPartnerText(row.qr_bank_code, 50) : null,
      accountNumber,
      accountName: accountNumber
        ? cleanPartnerText(row.qr_account_name, 255)
        : null,
      useCount: (prev?.useCount ?? 0) + Number(row.use_count),
      lastUsedAt: new Date(row.last_used_at),
    });
  }
  return [...byKey.values()];
}
