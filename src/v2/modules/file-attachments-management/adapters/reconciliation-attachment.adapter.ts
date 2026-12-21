import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import type {
  ReconciliationAttachment,
  ReconciliationAttachmentLookup,
  ReconciliationAttachmentPort,
  ReconciliationAttachmentUpload,
} from '@/v2/core/engines/reconciliation';
import { RECONCILIATION_XLSX_MIME } from '@/v2/core/engines/reconciliation';
import { FileCategory } from '@/v2/core/platform/file-attachments';

import { FileAttachment } from '../entities/file-attachment.entity';
import { FileAttachmentCommandService } from '../services/file-attachment-command.service';
import { FileStorageGateway } from '../services/file-storage.gateway';

const toAttachment = (a: FileAttachment): ReconciliationAttachment => ({
  id: a.id,
  fileName: a.fileName,
  fileKey: a.fileKey,
});

/** Cài `ReconciliationAttachmentPort`: file Excel của lô đối chiếu là file đính kèm loại KHAC. */
@Injectable()
export class ReconciliationAttachmentAdapter implements ReconciliationAttachmentPort {
  constructor(
    @InjectRepository(FileAttachment)
    private readonly attachments: Repository<FileAttachment>,
    private readonly uploader: FileAttachmentCommandService,
    private readonly storage: FileStorageGateway,
  ) {}

  async upload(
    input: ReconciliationAttachmentUpload,
  ): Promise<ReconciliationAttachment> {
    const [attachment] = await this.uploader.upload({
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      category: FileCategory.KHAC,
      userId: input.userId,
      files: [
        {
          originalname: input.fileName,
          mimetype: RECONCILIATION_XLSX_MIME,
          size: input.buffer.length,
          buffer: input.buffer,
        },
      ],
    });
    return toAttachment(attachment);
  }

  async find(
    lookup: ReconciliationAttachmentLookup,
  ): Promise<ReconciliationAttachment | null> {
    if (!lookup.id && !lookup.fileName) return null;
    const where = lookup.id
      ? { id: lookup.id }
      : { fileName: lookup.fileName, isDeleted: false };
    const found = await this.attachments.findOne({
      where: { ownerType: lookup.ownerType, ownerId: lookup.ownerId, ...where },
    });
    return found ? toAttachment(found) : null;
  }

  download(fileKey: string): Promise<Buffer> {
    return this.storage.downloadBuffer(fileKey);
  }
}
