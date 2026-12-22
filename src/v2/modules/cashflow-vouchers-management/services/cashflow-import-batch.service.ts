import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { Repository } from 'typeorm';

import { type PagedList, toPagedList } from '@/common/utils/paginated-result';
import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import { XLSX_CONTENT_TYPE } from '@/v2/core/engines/xlsx';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentCommandService } from '@/v2/modules/file-attachments-management/services/file-attachment-command.service';
import { FileStorageGateway } from '@/v2/modules/file-attachments-management/services/file-storage.gateway';

import type { CashflowImportBatchRow } from '../dto/cashflow-import.dto';
import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import { MASTER_TABLES } from '../helpers/cashflow-master.sql';
import type { StatementFile } from '../helpers/statement-parsers';

const OWNER = FileOwnerType.CASHFLOW_IMPORT_BATCH;

/** Lô thuộc chi nhánh: lô gán chi nhánh đó, hoặc có dòng (kể cả đã hoàn tác) thuộc chi nhánh đó. */
const inBranch = (
  param: string,
) => `(${param}::uuid IS NULL OR b.branch_id = ${param}::uuid
  OR EXISTS (SELECT 1 FROM cashflow_vouchers_management v
              WHERE v.import_batch_id = b.id::text
                AND (v.branch_id = ${param}::uuid OR ${param}::uuid = ANY(v.branch_ids))))`;

const USER_NAME = (column: string) => `(
  SELECT COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) FROM users_management u WHERE u.id::text = ${column})`;

export interface ImportBatchQuery {
  sourceType: CashflowManagementSourceType;
  accountId: string;
  branchId?: string;
  page?: number;
  pageSize?: number;
}

const mimeOf = (name: string) =>
  name.toLowerCase().endsWith('.csv') ? 'text/csv' : XLSX_CONTENT_TYPE;

/** Lịch sử các lần import sao kê và file gốc của từng lần. */
@Injectable()
export class CashflowImportBatchService {
  private readonly logger = new Logger(CashflowImportBatchService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(FileAttachment)
    private readonly attachments: Repository<FileAttachment>,
    private readonly uploader: FileAttachmentCommandService,
    private readonly storage: FileStorageGateway,
  ) {}

  async list(
    query: ImportBatchQuery,
  ): Promise<PagedList<CashflowImportBatchRow>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = `b.${MASTER_TABLES[query.sourceType].fk} = $1 AND ${inBranch('$2')}`;
    const params = [query.accountId, query.branchId ?? null];
    const [items, [{ total }]] = await Promise.all([
      this.dataSource.query(
        `SELECT b.id, b.source_type AS "sourceType",
                b.created_count AS "createdCount", b.updated_count AS "updatedCount",
                b.skipped_count AS "skippedCount",
                to_char(b.date_from, 'YYYY-MM-DD') AS "dateFrom",
                to_char(b.date_to, 'YYYY-MM-DD') AS "dateTo",
                b.created_at AS "createdAt", ${USER_NAME('b.created_by')} AS "createdByName",
                b.rolled_back_at AS "rolledBackAt",
                ${USER_NAME('b.rolled_back_by')} AS "rolledBackByName",
                COALESCE((SELECT json_agg(json_build_object('id', f.id, 'fileName', f.file_name)
                                          ORDER BY f.created_at, f.file_name)
                            FROM file_attachments f
                           WHERE f.owner_type = $3 AND f.owner_id = b.id AND f.is_deleted = false),
                         '[]'::json) AS files
           FROM finance_import_batches b
          WHERE ${where}
          ORDER BY b.created_at DESC, b.id
          LIMIT $4 OFFSET $5`,
        [...params, OWNER, pageSize, (page - 1) * pageSize],
      ) as Promise<CashflowImportBatchRow[]>,
      this.dataSource.query(
        `SELECT count(*)::int AS total FROM finance_import_batches b WHERE ${where}`,
        params,
      ) as Promise<{ total: number }[]>,
    ]);
    return toPagedList(items, page, pageSize, total);
  }

  /** Nguồn của lô trong phạm vi chi nhánh, để kiểm quyền trước khi đọc file. */
  async sourceTypeOf(
    batchId: string,
    branchId?: string,
  ): Promise<CashflowManagementSourceType> {
    const [found] = (await this.dataSource.query(
      `SELECT b.source_type AS "sourceType" FROM finance_import_batches b
        WHERE b.id = $1 AND ${inBranch('$2')}`,
      [batchId, branchId ?? null],
    )) as { sourceType: CashflowManagementSourceType }[];
    if (!found) throw new NotFoundException('Không tìm thấy lần import');
    return found.sourceType;
  }

  /** Lưu file gốc sau khi import đã ghi xong. Kho lưu trữ lỗi thì import vẫn thành công: trả `false` và ghi log. */
  async storeFiles(
    batchId: string,
    files: StatementFile[],
    userId: string | null,
  ): Promise<boolean> {
    try {
      await this.uploader.upload({
        ownerType: OWNER,
        ownerId: batchId,
        category: FileCategory.KHAC,
        isOriginal: true,
        userId,
        files: files.map((f) => ({
          originalname: f.originalname,
          mimetype: mimeOf(f.originalname),
          size: f.buffer.length,
          buffer: f.buffer,
        })),
      });
      return true;
    } catch (error) {
      this.logger.error(
        `Không lưu được file gốc của lô ${batchId}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  async readFile(
    batchId: string,
    fileId: string,
  ): Promise<{ fileName: string; mimeType: string; buffer: Buffer }> {
    const file = await this.attachments.findOne({
      where: {
        id: fileId,
        ownerType: OWNER,
        ownerId: batchId,
        isDeleted: false,
      },
    });
    if (!file)
      throw new NotFoundException('Không tìm thấy file của lần import');
    return {
      fileName: file.fileName,
      mimeType: file.mimeType ?? mimeOf(file.fileName),
      buffer: await this.storage.downloadBuffer(file.fileKey),
    };
  }
}
