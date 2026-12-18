import { BadRequestException } from '@nestjs/common';
import AdmZip from 'adm-zip';

/** File người dùng tải lên (xml, pdf hoặc zip lồng nhau). */
export interface XmlImportFile {
  filename: string;
  buffer: Buffer;
  mimetype?: string;
}

export interface XmlImportEntry {
  filename: string;
  buffer: Buffer;
}

export interface XmlImportErrorItem {
  filename: string;
  reason: string;
}

const ZIP_MIMES = ['application/zip', 'application/x-zip-compressed'];
const XML_MIMES = ['application/xml', 'text/xml'];

const isZip = (name: string, buf: Buffer, mime?: string) =>
  name.endsWith('.zip') ||
  (mime != null && ZIP_MIMES.includes(mime)) ||
  (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b);

/** Giới hạn giải nén để chống ZIP bomb: tổng dung lượng sau giải nén, số file, độ sâu ZIP lồng nhau. */
export const ZIP_LIMITS = {
  maxTotalBytes: 50 * 1024 * 1024,
  maxEntries: 500,
  maxDepth: 2,
};

/**
 * Giải nén đệ quy, tách XML và PDF. File zip hỏng ghi vào `errors`, file khác bỏ qua.
 * Vượt `ZIP_LIMITS` thì dừng cả lượt bằng `BadRequestException` (HTTP 400).
 * Kích thước khai báo trong header được kiểm trước khi giải nén từng entry.
 */
export function extractImportEntries(
  files: XmlImportFile[],
  errors: XmlImportErrorItem[],
  limits = ZIP_LIMITS,
): { xmlEntries: XmlImportEntry[]; pdfEntries: XmlImportEntry[] } {
  const xmlEntries: XmlImportEntry[] = [];
  const pdfEntries: XmlImportEntry[] = [];
  let totalBytes = 0;
  let entryCount = 0;
  const tooLarge = (detail: string) =>
    new BadRequestException(
      `File ZIP vượt giới hạn cho phép (${detail}). Tối đa ${limits.maxEntries} file, ${Math.round(limits.maxTotalBytes / 1024 / 1024)}MB sau giải nén, lồng ${limits.maxDepth} cấp.`,
    );

  const unzip = (name: string, buf: Buffer, depth: number) => {
    if (depth > limits.maxDepth) throw tooLarge(`${name} lồng quá sâu`);
    let entries: AdmZip.IZipEntry[];
    try {
      entries = new AdmZip(buf).getEntries();
    } catch (e) {
      errors.push({
        filename: name,
        reason: `Không thể giải nén file ZIP: ${(e as Error).message}`,
      });
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      entryCount += 1;
      if (entryCount > limits.maxEntries) throw tooLarge('quá nhiều file');
      totalBytes += entry.header.size;
      if (totalBytes > limits.maxTotalBytes) throw tooLarge('quá dung lượng');
      let data: Buffer;
      try {
        data = entry.getData();
      } catch (e) {
        errors.push({
          filename: entry.entryName,
          reason: `Không thể giải nén: ${(e as Error).message}`,
        });
        continue;
      }
      // Header có thể khai sai: cộng phần chênh của dữ liệu thật.
      totalBytes += Math.max(0, data.length - entry.header.size);
      if (totalBytes > limits.maxTotalBytes) throw tooLarge('quá dung lượng');
      visit(entry.entryName, data, undefined, depth);
    }
  };

  const visit = (
    name: string,
    buf: Buffer,
    mime: string | undefined,
    depth: number,
  ) => {
    const lower = name.toLowerCase();
    if (isZip(lower, buf, mime)) {
      unzip(name, buf, depth + 1);
    } else if (lower.endsWith('.xml') || (mime && XML_MIMES.includes(mime))) {
      xmlEntries.push({ filename: name, buffer: buf });
    } else if (lower.endsWith('.pdf') || mime === 'application/pdf') {
      pdfEntries.push({ filename: name, buffer: buf });
    }
  };

  for (const file of files) visit(file.filename, file.buffer, file.mimetype, 0);
  return { xmlEntries, pdfEntries };
}

/** Tên file bỏ thư mục và phần mở rộng, chữ thường: dùng ghép XML với PDF cùng tên. */
export function cleanBaseName(filepath: string): string {
  const base = filepath.split('/').pop()?.split('\\').pop() ?? filepath;
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.substring(0, dot) : base).toLowerCase();
}

/** Key R2 của PDF nhập kèm (cùng mẫu bản V1); `tag` là `0` (ghép cặp) hoặc `orphan`. */
export function buildImportPdfKey(input: {
  direction: string;
  invoiceNo: string;
  filename: string;
  tag: '0' | 'orphan';
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const safeNo = input.invoiceNo.replace(/[^\w-]/g, '_');
  const safeName = input.filename.replace(/[^\w.-]/g, '_');
  return `invoices/${input.direction}/${yyyy}/${mm}/${safeNo}_${now.getTime()}_${input.tag}_${safeName}`;
}

/** Số và ký hiệu đọc được từ tên PDF lẻ (không có XML đi kèm). */
export interface OrphanPdfHints {
  candidateNumbers: string[];
  serialTokens: string[];
}

export function parseOrphanPdfName(filename: string): OrphanPdfHints {
  const base =
    filename
      .split('/')
      .pop()
      ?.replace(/\.[^.]+$/, '') ?? filename;
  const candidateNumbers = [...new Set(base.match(/\d+/g) ?? [])];
  const serialTokens = base
    .split(/[^a-zA-Z0-9]+/)
    .map((token) => token.trim().toLowerCase())
    .filter((t) => t.length >= 5 && t.length <= 8 && /[a-z]/.test(t));
  return { candidateNumbers, serialTokens };
}

export interface OrphanCandidate {
  serialNo: string | null;
  direction: string;
  sellerTaxCode: string | null;
  buyerTaxCode: string | null;
}

/** Chọn ứng viên khớp nhất: trùng ký hiệu +5, MST đối tác có trong tên file +10. */
export function pickOrphanCandidate<T extends OrphanCandidate>(
  candidates: T[],
  hints: OrphanPdfHints,
): T | null {
  let best: T | null = null;
  let bestScore = -1;
  for (const candidate of candidates) {
    let score = 0;
    const serial = candidate.serialNo?.toLowerCase();
    if (serial && hints.serialTokens.includes(serial)) score += 5;
    const taxCode =
      candidate.direction === 'IN'
        ? candidate.sellerTaxCode
        : candidate.buyerTaxCode;
    if (taxCode && hints.candidateNumbers.includes(taxCode)) score += 10;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

export const escapeLikeValue = (value: string): string =>
  value.replace(/[\\%_]/g, '\\$&');
