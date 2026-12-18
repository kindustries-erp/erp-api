import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentCommandService } from '@/v2/modules/file-attachments-management/services/file-attachment-command.service';
import { FileStorageGateway } from '@/v2/modules/file-attachments-management/services/file-storage.gateway';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { parseGarageReconFile } from '../helpers/garage-recon-parse.helper';
import {
  buildGarageReconResultWorkbook,
  garageReconResultFileName,
  type GarageReconResultChange,
} from '../helpers/garage-recon-result.helper';
import { buildGarageReconReview } from '../helpers/garage-recon-review.helper';
import type {
  GarageReconRowError,
  GarageReconUploadedRow,
} from '../helpers/garage-recon-rows.helper';
import type { GarageReconExportSnapshot } from '../helpers/garage-recon.types';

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

  private upload(
    batch: ReconciliationBatchGarage,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ) {
    return this.uploader.upload({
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
  }

  async store(
    batch: ReconciliationBatchGarage,
    fileName: string,
    buffer: Buffer,
    userId: string | null,
  ): Promise<void> {
    const [attachment] = await this.upload(batch, fileName, buffer, userId);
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

  /**
   * File kết quả của lô upload đã áp: file upload + cột "Kết quả" từng dòng (dựng lại từ lô và lô xuất),
   * lưu thành attachment thứ hai và ghi `snapshot.resultFile`.
   */
  async storeResult(
    batch: ReconciliationBatchGarage,
    userId: string | null,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    const exported = batch.parentId
      ? await this.batches.findOne({ where: { id: batch.parentId } })
      : null;
    if (!exported) throw new NotFoundException('Không tìm thấy lô tải file');
    const original = await this.read(batch);
    const parsed = await parseGarageReconFile(original.buffer);
    const saved = batch.snapshot as {
      rows?: GarageReconUploadedRow[];
      errors?: GarageReconRowError[];
    };
    const changes = batch.changes as GarageReconResultChange[];
    const review = buildGarageReconReview({
      snapshot: exported.snapshot as unknown as GarageReconExportSnapshot,
      parsedRows: parsed.rows,
      invoiceRows: parsed.invoiceRows,
      uploaded: saved.rows ?? [],
      current: { vouchers: new Map(), groups: new Map() },
      changes,
      errors: saved.errors ?? [],
    });
    const buffer = await buildGarageReconResultWorkbook(
      original.buffer,
      review,
      changes,
    );
    const fileName = garageReconResultFileName(batch.fileName);
    // Đã upload mà chưa kịp ghi vào lô (lần trước lỗi giữa chừng): dùng lại, không vượt giới hạn tệp.
    const existing = await this.attachments.findOne({
      where: {
        ownerType: OWNER,
        ownerId: batch.id,
        fileName,
        isDeleted: false,
      },
    });
    const attachment =
      existing ?? (await this.upload(batch, fileName, buffer, userId))[0];
    const resultFile = { attachmentId: attachment.id, fileName };
    batch.snapshot = { ...batch.snapshot, resultFile };
    await this.batches.update(batch.id, { snapshot: batch.snapshot as never });
    return { fileName, buffer };
  }

  /** File kết quả: đã lưu thì đọc, chưa có (lưu lỗi lúc áp) thì dựng và lưu. */
  async readResult(
    batch: ReconciliationBatchGarage,
    userId: string | null,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    if (
      batch.kind !== 'UPLOAD' ||
      (batch.status !== 'APPLIED' && batch.status !== 'REVERTED')
    ) {
      throw new BadRequestException('Lô chưa áp dụng, chưa có file kết quả');
    }
    const saved = (
      batch.snapshot as { resultFile?: { attachmentId: string } } | null
    )?.resultFile;
    if (!saved) return this.storeResult(batch, userId);
    return this.readAttachment(batch, saved.attachmentId);
  }

  async read(
    batch: ReconciliationBatchGarage,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    return this.readAttachment(batch, batch.fileAttachmentId);
  }

  private async readAttachment(
    batch: ReconciliationBatchGarage,
    attachmentId: string | null,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    const attachment = attachmentId
      ? await this.attachments.findOne({
          where: {
            id: attachmentId,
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
