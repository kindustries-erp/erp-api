import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';

import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseFilterRecord,
  parseListFilterPayload,
  resolveTableColumn,
  TableFilterPayload,
  TableOptionsPage,
} from '@/common/utils/table-query';
import { QueryVehicleReceptionDto } from '../dto/vehicle-reception.dto';
import { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import { VehicleReceptionPhotoGarage } from '../entities/vehicle-reception-photo.entity';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  RECEPTION_SEARCH_COLUMNS,
  RECEPTION_TABLE_COLUMNS,
} from '../helpers/vehicle-reception.columns';
import type { FileMeta } from '../helpers/vehicle-reception.mapper';
import type { LinkedCaseRef } from '../helpers/vehicle-reception.mapper';

export interface ReceptionPageResult {
  items: VehicleReceptionGarage[];
  total: number;
  page: number;
  pageSize: number;
}

/** Đọc phiếu tiếp nhận xe: danh sách, gợi ý cột, chi tiết kèm checklist, ảnh, Số RO. Bỏ dòng xóa mềm. */
@Injectable()
export class VehicleReceptionQueryService {
  constructor(
    @InjectRepository(VehicleReceptionGarage)
    private readonly repo: Repository<VehicleReceptionGarage>,
    @InjectRepository(VehicleReceptionCheckGarage)
    private readonly checks: Repository<VehicleReceptionCheckGarage>,
    @InjectRepository(VehicleReceptionPhotoGarage)
    private readonly photos: Repository<VehicleReceptionPhotoGarage>,
  ) {}

  async findAll(query: QueryVehicleReceptionDto): Promise<ReceptionPageResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery();
    this.applyScope(qb, query);

    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        RECEPTION_SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }
    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      RECEPTION_TABLE_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      query.sort,
      RECEPTION_TABLE_COLUMNS,
      { sql: 'r.createdAt', direction: 'DESC' },
      'r.id',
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
    filters: unknown,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(RECEPTION_TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery();
    applyTableFilters(
      qb,
      toPayload(filters),
      RECEPTION_TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  findById(id: string): Promise<VehicleReceptionGarage | null> {
    return this.repo.findOne({ where: { id, isDeleted: false } });
  }

  findChecks(receptionId: string): Promise<VehicleReceptionCheckGarage[]> {
    return this.checks.find({
      where: { receptionId },
      order: { stage: 'ASC', sortOrder: 'ASC' },
    });
  }

  findPhotos(receptionId: string): Promise<VehicleReceptionPhotoGarage[]> {
    return this.photos.find({
      where: { receptionId, isDeleted: false },
      order: { sortOrder: 'ASC', takenAt: 'ASC' },
    });
  }

  /** Số và trạng thái RO (`cases_garage`) theo `caseId`, một query cho cả trang. */
  async findLinkedCases(
    caseIds: Array<string | null>,
  ): Promise<Map<string, LinkedCaseRef>> {
    const ids = [...new Set(caseIds.filter((id): id is string => !!id))];
    if (!ids.length) return new Map();
    const rows = (await this.repo.manager.query(
      'SELECT id, case_code, status FROM cases_garage WHERE id = ANY($1::uuid[])',
      [ids],
    )) as Array<{ id: string; case_code: string; status: string }>;
    return new Map(
      rows.map((r) => [r.id, { caseCode: r.case_code, caseStatus: r.status }]),
    );
  }

  /** Tên file và mime của ảnh (bảng `file_attachments`). */
  async findFileMeta(fileIds: string[]): Promise<Map<string, FileMeta>> {
    if (!fileIds.length) return new Map();
    const rows = (await this.repo.manager.query(
      'SELECT id, file_name, mime_type FROM file_attachments WHERE id = ANY($1::uuid[])',
      [fileIds],
    )) as Array<{ id: string; file_name: string; mime_type: string | null }>;
    return new Map(
      rows.map((r) => [r.id, { fileName: r.file_name, mimeType: r.mime_type }]),
    );
  }

  private baseQuery(): SelectQueryBuilder<VehicleReceptionGarage> {
    return this.repo
      .createQueryBuilder('r')
      .where('r.isDeleted = :isDeleted', { isDeleted: false });
  }

  private applyScope(
    qb: SelectQueryBuilder<VehicleReceptionGarage>,
    query: Pick<QueryVehicleReceptionDto, 'status' | 'caseId' | 'customerId'>,
  ): void {
    if (query.status)
      qb.andWhere('r.status = :status', { status: query.status });
    if (query.caseId)
      qb.andWhere('r.caseId = :caseId', { caseId: query.caseId });
    if (query.customerId)
      qb.andWhere('r.customerId = :customerId', {
        customerId: query.customerId,
      });
  }
}

/** Nhận cả payload đầy đủ lẫn dạng rút gọn `{ cột: [giá trị] }` từ bảng V2. */
function toPayload(raw: unknown): TableFilterPayload {
  const parsed = parseFilterRecord<
    TableFilterPayload & Record<string, unknown>
  >(raw);
  if (!parsed) return {};
  const hasEnvelope = [
    'columnFilters',
    'columnSearch',
    'columnOperators',
    'dateRanges',
  ].some((key) => key in parsed);
  return hasEnvelope
    ? parsed
    : { columnFilters: parsed as Record<string, string[]> };
}
