import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentCommandService } from '@/v2/modules/file-attachments-management/services/file-attachment-command.service';
import { FileStorageGateway } from '@/v2/modules/file-attachments-management/services/file-storage.gateway';

import { ReconciliationBatch } from '../entities/reconciliation-batch.entity';

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Lưu và đọc lại file của lô đối chiếu qua module file đính kèm. */
@Injectable()
export class ReconciliationFileService {
  constructor(
    @InjectRepository(ReconciliationBatch)
    private readonly batches: Repository<ReconciliationBatch>,
    @InjectRepository(FileAttachment)
    private readonly attachments: Repository<FileAttachment>,
    private readonly uploader: FileAttachmentCommandService,
    private readonly storage: FileStorageGateway,
  ) {}

  async store(
    batch: ReconciliationBatch,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ): Promise<void> {
    const [attachment] = await this.uploader.upload({
      ownerType: FileOwnerType.NETOFF_RECONCILIATION,
      ownerId: batch.id,
      category: FileCategory.KHAC,
      userId,
      files: [
        {
          originalname: fileName,
          mimetype: XLSX_MIME,
          size: buffer.length,
          buffer,
        },
      ],
    });
    batch.fileName = attachment.fileName;
    batch.fileAttachmentId = attachment.id;
    await this.batches.update(batch.id, {
      fileName: batch.fileName,
      fileAttachmentId: batch.fileAttachmentId,
    });
  }

  async read(
    batch: ReconciliationBatch,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    const attachment = batch.fileAttachmentId
      ? await this.attachments.findOne({
          where: {
            id: batch.fileAttachmentId,
            ownerType: FileOwnerType.NETOFF_RECONCILIATION,
            ownerId: batch.id,
          },
        })
      : null;
    if (!attachment) throw new NotFoundException('Lô này không còn file');
    return {
      fileName: attachment.fileName,
      buffer: await this.storage.downloadBuffer(attachment.fileKey),
    };
  }
}
