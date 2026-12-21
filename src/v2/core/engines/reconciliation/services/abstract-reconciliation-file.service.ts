import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import type { FileOwnerType } from '../../../platform/file-attachments';
import type { ReconciliationAttachmentPort } from '../contracts/reconciliation-attachment.port';
import type { ReconciliationResultFile } from '../contracts/reconciliation-batch.contract';
import type { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';
import { reconciliationResultFileName } from '../helpers/reconciliation-workbook.helper';

export interface ReconciliationFile {
  fileName: string;
  buffer: Buffer;
}

/**
 * Lưu và đọc file của lô đối chiếu qua `ReconciliationAttachmentPort`.
 * Một lô có tối đa hai file: file gốc (`fileAttachmentId`) và file kết quả (`snapshot.resultFile`).
 */
export abstract class AbstractReconciliationFileService<
  T extends BaseReconciliationBatchEntity,
> {
  protected constructor(
    protected readonly batches: Repository<T>,
    protected readonly attachments: ReconciliationAttachmentPort,
    protected readonly ownerType: FileOwnerType,
  ) {}

  /** Dựng buffer file kết quả từ file upload gốc (module biết cách ghi nhãn từng dòng). */
  protected abstract buildResult(
    batch: T,
    original: ReconciliationFile,
  ): Promise<Buffer>;

  private upload(
    batch: T,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ) {
    return this.attachments.upload({
      ownerType: this.ownerType,
      ownerId: batch.id,
      fileName,
      buffer,
      userId,
    });
  }

  async store(
    batch: T,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ): Promise<void> {
    const attachment = await this.upload(batch, fileName, buffer, userId);
    batch.fileName = attachment.fileName;
    batch.fileAttachmentId = attachment.id;
    await this.batches.update(batch.id, {
      fileName: batch.fileName,
      fileAttachmentId: batch.fileAttachmentId,
    } as never);
  }

  /**
   * Lưu file của lô vừa tạo; lỗi (vd. kho lưu trữ) thì xóa lô đó rồi ném lại lỗi gốc.
   * Lô chưa từng trả về người dùng nên xóa là bù trừ, không mất dữ liệu.
   */
  async storeOrDiscard(
    batch: T,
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

  read(batch: T): Promise<ReconciliationFile> {
    return this.readAttachment(batch, batch.fileAttachmentId);
  }

  /** Dựng và lưu file kết quả, ghi `snapshot.resultFile`. */
  async storeResult(
    batch: T,
    userId: string | null,
  ): Promise<ReconciliationFile> {
    const buffer = await this.buildResult(batch, await this.read(batch));
    const fileName = reconciliationResultFileName(batch.fileName);
    // Đã upload mà chưa kịp ghi vào lô (lần trước lỗi giữa chừng): dùng lại, không vượt giới hạn tệp.
    const existing = await this.attachments.find({
      ownerType: this.ownerType,
      ownerId: batch.id,
      fileName,
    });
    const attachment =
      existing ?? (await this.upload(batch, fileName, buffer, userId));
    const resultFile: ReconciliationResultFile = {
      attachmentId: attachment.id,
      fileName,
    };
    batch.snapshot = { ...batch.snapshot, resultFile };
    await this.batches.update(batch.id, { snapshot: batch.snapshot } as never);
    return { fileName, buffer };
  }

  /** File kết quả: đã lưu thì đọc, chưa có (lưu lỗi lúc áp) thì dựng và lưu. */
  async readResult(
    batch: T,
    userId: string | null,
  ): Promise<ReconciliationFile> {
    if (
      batch.kind !== 'UPLOAD' ||
      (batch.status !== 'APPLIED' && batch.status !== 'REVERTED')
    ) {
      throw new BadRequestException('Lô chưa áp dụng, chưa có file kết quả');
    }
    const saved = (batch.snapshot as { resultFile?: ReconciliationResultFile })
      ?.resultFile;
    if (!saved) return this.storeResult(batch, userId);
    return this.readAttachment(batch, saved.attachmentId);
  }

  private async readAttachment(
    batch: T,
    id: string | null,
  ): Promise<ReconciliationFile> {
    const attachment = id
      ? await this.attachments.find({
          ownerType: this.ownerType,
          ownerId: batch.id,
          id,
        })
      : null;
    if (!attachment) throw new NotFoundException('Lô này không còn file');
    return {
      fileName: attachment.fileName,
      buffer: await this.attachments.download(attachment.fileKey),
    };
  }
}
