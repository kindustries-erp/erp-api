import { DOMParser } from '@xmldom/xmldom';

import type { DownloadPdfParams } from './provider-adapter.interface';

/** Các trường form `HomVinNoLogin/SearchByFkey` của cổng VinFast (VNPT white-label). */
export interface VinfastLookupFields {
  taxCode: string;
  pattern: string;
  serial: string;
  invoiceNo: string;
  fkey: string;
}

const firstText = (root: any, tag: string): string => {
  const el = root?.getElementsByTagName?.(tag)?.[0];
  return el?.textContent?.trim() ?? '';
};

/** Đọc TTKhac (`TTruong` → `DLieu`), khóa viết thường. */
const readTtKhac = (doc: any): Record<string, string> => {
  const out: Record<string, string> = {};
  const ttins = doc?.getElementsByTagName?.('TTin') ?? [];
  for (let i = 0; i < ttins.length; i += 1) {
    const key = firstText(ttins[i], 'TTruong').toLowerCase();
    const value = firstText(ttins[i], 'DLieu');
    if (key && value && !(key in out)) out[key] = value;
  }
  return out;
};

/**
 * Lấy trường tra cứu từ XML hóa đơn VinFast, thiếu thì dùng dữ liệu hóa đơn.
 * Mẫu số gửi lên cổng có dạng `<KHMSHDon>/001` (ví dụ `1/001`); `strFkey` là TTKhac `key` (Fkey SAP).
 * Trả `null` khi thiếu Fkey hoặc số/ký hiệu hóa đơn.
 */
export function readVinfastLookupFields(
  params: DownloadPdfParams,
): VinfastLookupFields | null {
  let doc: any = null;
  if (params.xmlContent) {
    try {
      doc = new DOMParser().parseFromString(params.xmlContent, 'text/xml');
    } catch {
      doc = null;
    }
  }
  const ttKhac = doc ? readTtKhac(doc) : {};
  const seller = doc?.getElementsByTagName?.('NBan')?.[0];
  const fields: VinfastLookupFields = {
    taxCode: firstText(seller, 'MST') || params.sellerTaxCode?.trim() || '',
    pattern: `${firstText(doc, 'KHMSHDon') || '1'}/001`,
    serial: firstText(doc, 'KHHDon') || params.serialNo?.trim() || '',
    invoiceNo: firstText(doc, 'SHDon') || params.invoiceNo?.trim() || '',
    fkey: ttKhac['key'] || params.extraInfo?.fkey?.trim() || '',
  };
  return fields.fkey && fields.serial && fields.invoiceNo && fields.taxCode
    ? fields
    : null;
}

const decodeHtmlAttr = (value: string) =>
  value.replace(/&amp;/g, '&').replace(/&#x2B;|&#43;/gi, '+');

/** Lấy `checkCode` của link `BaseVin/downloadPDF` trong trang kết quả (giữ nguyên, không encode). */
export function extractVinfastCheckCode(html: string): string | null {
  const match = html.match(/downloadPDF\?checkCode=([^"'&\s<>]+)/i);
  return match ? decodeHtmlAttr(match[1]) : null;
}

export const extractVerificationToken = (html: string): string | null =>
  html.match(
    /name="__RequestVerificationToken"\s+type="hidden"\s+value="([^"]+)"/,
  )?.[1] ?? null;

/** Cổng trả câu này cả khi sai captcha lẫn khi không có hóa đơn. */
export const isVinfastNotFound = (html: string) =>
  html.includes('Không tìm thấy hóa đơn');

/**
 * Trang chặn thật: F5 "Request Rejected" hoặc trang thử thách Cloudflare.
 * Không dùng `__CF$cv$params`/`challenge-platform`: trang bình thường của cổng cũng nhúng script này.
 */
export const isVinfastRejected = (html: string) =>
  html.includes('Request Rejected') ||
  html.includes('<title>Just a moment') ||
  html.includes('cf-chl-');
