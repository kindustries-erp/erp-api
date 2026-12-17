import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { FileCategory, FileOwnerType } from '@/v2/core/file-attachments-core';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentCommandService } from '@/v2/modules/file-attachments-management/services/file-attachment-command.service';
import { FileStorageGateway } from '@/v2/modules/file-attachments-management/services/file-storage.gateway';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const OWNER = FileOwnerType.GARAGE_CASE_RECONCILIATION;

/** Lưu và đọc lại file của lô đối chiếu PDV qua module file đính kèm. */
@Injectable()
export class GarageReconFileService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    @InjectRepository(FileAttachment)
    private readonly attachments: Repository<FileAttachment>,
    private readonly uploader: FileAttachmentCommandService,
    private readonly storage: FileStorageGateway,
  ) {}

  async store(
    batch: ReconciliationBatchGarage,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ): Promise<void> {
    const [attachment] = await this.uploader.upload({
      ownerType: OWNER,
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

  /**
   * Lưu file của lô vừa tạo; lỗi (vd. kho lưu trữ) thì xóa lô đó rồi ném lại lỗi gốc.
   * Lô chưa từng trả về người dùng nên xóa là bù trừ, không mất dữ liệu.
   */
  async storeOrDiscard(
    batch: ReconciliationBatchGarage,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ): Promise<void> {
    try {
      await this.store(batch, fileName, buffer, userId);
    } catch (error) {
      await this.batches.delete(batch.id);
      throw error;
    }
  }

  async read(
    batch: ReconciliationBatchGarage,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    const attachment = batch.fileAttachmentId
      ? await this.attachments.findOne({
          where: {
            id: batch.fileAttachmentId,
            ownerType: OWNER,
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
