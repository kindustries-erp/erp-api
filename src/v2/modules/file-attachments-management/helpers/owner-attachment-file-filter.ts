import { BadRequestException } from '@nestjs/common';

import { extensionOf } from '@/v2/core/platform/file-attachments';

import { DEFAULT_STORAGE_POLICY } from '../services/code-storage-policy.provider';

/**
 * `fileFilter` của Multer cho controller tệp đính kèm theo owner:
 * chỉ nhận đuôi tệp trong `DEFAULT_STORAGE_POLICY.allowedExtensions`, còn lại 400.
 */
export const ownerAttachmentFileFilter = (
  _req: unknown,
  file: { originalname: string },
  cb: (error: Error | null, accept: boolean) => void,
) => {
  const ext = extensionOf(file.originalname);
  if (DEFAULT_STORAGE_POLICY.allowedExtensions.includes(ext)) {
    cb(null, true);
  } else {
    cb(new BadRequestException(`Không hỗ trợ định dạng .${ext || '?'}`), false);
  }
};
