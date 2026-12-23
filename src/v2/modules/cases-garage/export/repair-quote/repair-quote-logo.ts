import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPAIR_QUOTE_COLUMN_WIDTHS } from './repair-quote-sheet.builder';

export interface QuoteLogoImage {
  buffer: Buffer;
  extension: 'png' | 'jpeg';
  width: number;
  height: number;
}

const LOGO_HEIGHT_PX = 56;
/** Logo nằm trong vùng từ cột H (chỉ số 7). */
const LOGO_FIRST_COL = 7;
/** Quy đổi gần đúng độ rộng cột Excel (ký tự) sang px. */
const PX_PER_CHAR = 7.5;

/** Nhận diện PNG/JPEG theo byte đầu và đọc kích thước gốc; định dạng khác (WEBP, SVG…) trả về null. */
export function readQuoteLogo(buffer: Buffer): QuoteLogoImage | null {
  if (buffer.length > 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return {
      buffer,
      extension: 'png',
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  if (buffer.length > 4 && buffer.readUInt16BE(0) === 0xffd8) {
    for (let i = 2; i + 9 < buffer.length; ) {
      if (buffer[i] !== 0xff) return null;
      const marker = buffer[i + 1];
      if (marker >= 0xc0 && marker <= 0xc3) {
        return {
          buffer,
          extension: 'jpeg',
          width: buffer.readUInt16BE(i + 7),
          height: buffer.readUInt16BE(i + 5),
        };
      }
      i += 2 + buffer.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Ảnh `data:image/...;base64,...` trong hồ sơ công ty (dữ liệu cũ) thành Buffer; chuỗi khác trả về null. */
export function decodeDataUriLogo(logo: string): Buffer | null {
  const match = /^data:image\/[\w+.-]+;base64,(.+)$/s.exec(logo.trim());
  return match ? Buffer.from(match[1], 'base64') : null;
}

/** Mã file của logo dạng `/api/v1/files/<id>` (đường dẫn upload logo của Hồ sơ công ty). */
export function logoFileId(logo: string): string | null {
  const match = /\/files\/([^/?#]+)/.exec(logo.trim());
  return match ? decodeURIComponent(match[1]) : null;
}

let fallback: QuoteLogoImage | null | undefined;

/** Logo dự phòng đóng gói cùng API (`assets/fallback-logo.png`) khi hồ sơ công ty không có logo đọc được. */
export function fallbackQuoteLogo(): QuoteLogoImage | null {
  if (fallback === undefined) {
    try {
      fallback = readQuoteLogo(
        readFileSync(join(__dirname, 'assets', 'fallback-logo.png')),
      );
    } catch {
      fallback = null;
    }
  }
  return fallback;
}

/** Vị trí logo: cao `heightPx` (mặc định 56px), giữ tỉ lệ, canh phải trong vùng từ cột H tới cột cuối của mẫu. */
export function placeQuoteLogo(
  logo: Pick<QuoteLogoImage, 'width' | 'height'>,
  columnWidths: readonly number[] = REPAIR_QUOTE_COLUMN_WIDTHS,
  heightPx = LOGO_HEIGHT_PX,
) {
  const widths = columnWidths
    .slice(LOGO_FIRST_COL)
    .map((chars) => chars * PX_PER_CHAR);
  const area = widths.reduce((a, b) => a + b, 0);
  const ratio = logo.height ? logo.width / logo.height : 2;
  const width = Math.min(area, Math.round(heightPx * ratio));
  const height = Math.round(width / ratio);
  // Đổi độ lệch px thành chỉ số cột thập phân mà ExcelJS dùng cho `tl`.
  let offset = area - width;
  let col = LOGO_FIRST_COL;
  for (const w of widths) {
    if (offset < w) break;
    offset -= w;
    col += 1;
  }
  return {
    tl: { col: col + offset / widths[col - LOGO_FIRST_COL], row: 0.2 },
    ext: { width, height },
  };
}
