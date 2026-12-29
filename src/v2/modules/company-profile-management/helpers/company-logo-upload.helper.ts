import { BadRequestException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;

const DOCUMENT_LOGO_ERROR = 'Logo trên chứng từ chỉ hỗ trợ ảnh PNG hoặc JPG';

function logoUploadOptions(mimeTypes: string[], error: string): MulterOptions {
  return {
    limits: { fileSize: MAX_LOGO_BYTES },
    fileFilter: (_req, file, cb) => {
      if (mimeTypes.includes(file.mimetype)) cb(null, true);
      else cb(new BadRequestException(error), false);
    },
  };
}

/** Logo trên web: trình duyệt đọc được cả WEBP và SVG. */
export const WEB_LOGO_UPLOAD = logoUploadOptions(
  ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'],
  'Chỉ hỗ trợ ảnh định dạng PNG, JPG, WEBP hoặc SVG',
);

/** Logo trên chứng từ: file Excel chỉ nhúng được PNG và JPG. */
export const DOCUMENT_LOGO_UPLOAD = logoUploadOptions(
  ['image/png', 'image/jpeg', 'image/jpg'],
  DOCUMENT_LOGO_ERROR,
);

const SIGNATURES = [
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0xff, 0xd8, 0xff]),
];

/** Kiểm các byte đầu: loại file do trình duyệt gửi suy từ đuôi, nên WEBP đổi đuôi thành .png vẫn lọt qua `fileFilter`. */
export function assertDocumentLogoContent(buffer: Buffer): void {
  const valid = SIGNATURES.some((s) => buffer.subarray(0, s.length).equals(s));
  if (!valid) throw new BadRequestException(DOCUMENT_LOGO_ERROR);
}
