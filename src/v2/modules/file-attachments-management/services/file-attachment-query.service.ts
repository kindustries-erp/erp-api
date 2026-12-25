import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  LessThan,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyDateBounds,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseListFilterPayload,
  resolveTableColumn,
  type TableColumnMap,
  type TableOptionsPage,
} from '@/common/utils/table-query';
import { FileOwnerType } from '@/v2/core/platform/file-attachments';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';
import { FileAttachment } from '../entities/file-attachment.entity';
import type { QueryFileAttachmentDto } from '../dto/query-file-attachment.dto';

export const UPLOADER_RAW_SQL =
  "(SELECT COALESCE(NULLIF(TRIM(cu.full_name), ''), cu.email) FROM users_management cu WHERE cu.id = f.created_by)";
export const UPLOADER_DISPLAY_SQL = `COALESCE(${UPLOADER_RAW_SQL}, '__SYSTEM__')`;
export const OWNER_LABEL_SQL = `CASE f.owner_type WHEN 'INVOICE' THEN (SELECT CONCAT_WS('-', NULLIF(TRIM(i.serial_no), ''), NULLIF(TRIM(i.invoice_no), '')) FROM finance_invoices i WHERE i.id = f.owner_id) WHEN 'CALENDAR_EVENT' THEN (SELECT ce.title FROM calendar_events_management ce WHERE ce.id = f.owner_id) ELSE NULL END`;

/** Cột lọc, sắp xếp (whitelist). */
const TABLE_COLUMNS: TableColumnMap = {
  fileName: { sql: 'f.fileName', type: 'text' },
  file_name: { sql: 'f.fileName', type: 'text' },
  ownerType: { sql: 'f.ownerType', type: 'status' },
  owner_type: { sql: 'f.ownerType', type: 'status' },
  ownerLabel: { sql: OWNER_LABEL_SQL, type: 'text' },
  owner_label: { sql: OWNER_LABEL_SQL, type: 'text' },
  category: { sql: 'f.category', type: 'status' },
  origin: { sql: 'f.origin', type: 'status' },
  mimeType: { sql: 'f.mimeType', type: 'text' },
  mime_type: { sql: 'f.mimeType', type: 'text' },
  fileSize: { sql: 'f.fileSize', type: 'number' },
  file_size: { sql: 'f.fileSize', type: 'number' },
  createdBy: { sql: UPLOADER_DISPLAY_SQL, type: 'text' },
  created_by: { sql: UPLOADER_DISPLAY_SQL, type: 'text' },
  createdAt: { sql: 'f.createdAt', type: 'date' },
  created_at: { sql: 'f.createdAt', type: 'date' },
  deletedAt: { sql: 'f.deletedAt', type: 'date' },
  deleted_at: { sql: 'f.deletedAt', type: 'date' },
};

export interface FileAttachmentPage {
  items: FileAttachment[];
  total: number;
  page: number;
  pageSize: number;
}

const isPdf = (row: FileAttachment): boolean =>
  row.mimeType === 'application/pdf' || /\.pdf$/i.test(row.fileName ?? '');

/** Đọc dữ liệu. Mọi truy vấn theo owner luôn khóa `owner_type + owner_id` (chặn IDOR). */
@Injectable()
export class FileAttachmentQueryService {
  constructor(
    @InjectRepository(FileAttachment)
    private readonly repo: Repository<FileAttachment>,
    @Optional()
    @InjectRepository(UsersManagement)
    private readonly usersRepo?: Repository<UsersManagement>,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  /**
   * File chưa xóa của một chứng từ, mới nhất trước. Riêng hóa đơn đưa PDF lên đầu: màn hình V1 và V2
   * mở sẵn file đầu danh sách, mà gói XML (ZIP) thường được ghi cùng lúc với PDF.
   */
  async listByOwner(
    ownerType: FileOwnerType,
    ownerId: string,
  ): Promise<FileAttachment[]> {
    const rows = await this.repo.find({
      where: { ownerType, ownerId, isDeleted: false },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    if (ownerType !== FileOwnerType.INVOICE) return rows;
    return [...rows.filter(isPdf), ...rows.filter((row) => !isPdf(row))];
  }

  async countByOwner(
    ownerType: FileOwnerType,
    ownerId: string,
  ): Promise<number> {
    return this.repo.count({ where: { ownerType, ownerId, isDeleted: false } });
  }

  /** File chưa xóa của đúng chứng từ; sai owner hoặc đã xóa thì 404. */
  async getForOwner(
    ownerType: FileOwnerType,
    ownerId: string,
    attachmentId: string,
  ): Promise<FileAttachment> {
    const row = await this.repo.findOne({
      where: { id: attachmentId, ownerType, ownerId, isDeleted: false },
    });
    if (!row) throw new NotFoundException('Không tìm thấy tài liệu');
    return row;
  }

  /** Theo id, kể cả đã xóa mềm (trang quản lý, đã qua RBAC). */
  async getById(id: string): Promise<FileAttachment> {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy tài liệu');
    return row;
  }

  /** Id file đã xóa mềm trước mốc `cutoff`, cũ nhất trước (cho job tự dọn). */
  async findDueForPurge(cutoff: Date, limit: number): Promise<string[]> {
    const rows = await this.repo.find({
      select: { id: true },
      where: { isDeleted: true, deletedAt: LessThan(cutoff) },
      order: { deletedAt: 'ASC', id: 'ASC' },
      take: limit,
    });
    return rows.map((r) => r.id);
  }

  async findAll(query: QueryFileAttachmentDto): Promise<FileAttachmentPage> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery(query.deleted === 'only');

    if (query.ownerType) {
      qb.andWhere('f.ownerType = :ownerType', { ownerType: query.ownerType });
    }
    if (query.ownerId) {
      qb.andWhere('f.ownerId = :ownerId', { ownerId: query.ownerId });
    }
    if (query.category) {
      qb.andWhere('f.category = :category', { category: query.category });
    }
    if (query.origin) {
      qb.andWhere('f.origin = :origin', { origin: query.origin });
    }
    if (query.createdBy) {
      qb.andWhere('f.createdBy = :createdBy', { createdBy: query.createdBy });
    }
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        [
          'f.fileName',
          "COALESCE(f.mimeType, '')",
          `COALESCE(${UPLOADER_RAW_SQL}, '')`,
          `COALESCE(${OWNER_LABEL_SQL}, '')`,
        ],
        keyword,
        'global_search',
      );
    }

    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      TABLE_COLUMNS,
      'filter',
    );
    applyDateBounds(qb, 'f.createdAt', query.date_from, query.date_to, 'range');
    applyTableSort(
      qb,
      query.sort,
      TABLE_COLUMNS,
      query.deleted === 'only'
        ? { sql: 'f.deletedAt', direction: 'DESC' }
        : { sql: 'f.createdAt', direction: 'DESC' },
      'f.id',
    );

    const [items, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize };
  }

  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    query: {
      deleted?: 'only';
      column_filters?: unknown;
      column_search?: unknown;
      column_operators?: unknown;
      date_ranges?: unknown;
    },
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery(query.deleted === 'only');
    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  async resolveUploaderNames(
    userIds: (string | null | undefined)[],
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
    if (ids.length === 0 || !this.usersRepo) return map;
    const users = await this.usersRepo.find({
      select: { id: true, fullName: true, email: true },
      where: { id: In(ids) },
    });
    for (const u of users) {
      const display = u.fullName?.trim() || u.email;
      if (display) map.set(u.id, display);
    }
    return map;
  }

  async resolveOwnerLabels(
    rows: Pick<FileAttachment, 'ownerType' | 'ownerId'>[],
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (!this.dataSource || rows.length === 0) return map;

    const invoiceIds = [
      ...new Set(
        rows
          .filter((r) => r.ownerType === FileOwnerType.INVOICE)
          .map((r) => r.ownerId),
      ),
    ];
    if (invoiceIds.length > 0) {
      const invoices = (await this.dataSource.query(
        'SELECT id, serial_no, invoice_no FROM finance_invoices WHERE id = ANY($1::uuid[])',
        [invoiceIds],
      )) as {
        id: string;
        serial_no: string | null;
        invoice_no: string | null;
      }[];
      for (const inv of invoices) {
        const label = [inv.serial_no?.trim(), inv.invoice_no?.trim()]
          .filter(Boolean)
          .join('-');
        if (label) map.set(`${FileOwnerType.INVOICE}:${inv.id}`, label);
      }
    }

    const eventIds = [
      ...new Set(
        rows
          .filter((r) => r.ownerType === FileOwnerType.CALENDAR_EVENT)
          .map((r) => r.ownerId),
      ),
    ];
    if (eventIds.length > 0) {
      const events = (await this.dataSource.query(
        'SELECT id, title FROM calendar_events_management WHERE id = ANY($1::uuid[])',
        [eventIds],
      )) as { id: string; title: string | null }[];
      for (const evt of events) {
        const label = evt.title?.trim();
        if (label) map.set(`${FileOwnerType.CALENDAR_EVENT}:${evt.id}`, label);
      }
    }

    return map;
  }

  private baseQuery(deletedOnly: boolean): SelectQueryBuilder<FileAttachment> {
    return this.repo
      .createQueryBuilder('f')
      .where('f.isDeleted = :isDeleted', { isDeleted: deletedOnly });
  }
}
