import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseFilterRecord,
  parseListFilterPayload,
  parseSummaryKeys,
  resolveTableColumn,
} from '@/common/utils/table-query';
import type {
  AssetEventResponseDto,
  FixedAssetDetailResponseDto,
  FixedAssetResponseDto,
} from '../dto/fixed-asset-response.dto';
import type { QueryFixedAssetDto } from '../dto/fixed-asset.dto';
import { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetAllocation } from '../entities/fixed-asset-allocation.entity';
import { FixedAssetCategory } from '../entities/fixed-asset-category.entity';
import {
  ASSET_COLUMNS,
  ASSET_SEARCH,
  ASSET_SUMMARIES,
} from '../helpers/fixed-asset.columns';
import {
  type AssetLabels,
  assetWarnings,
  toFixedAssetResponse,
} from '../helpers/fixed-asset.mapper';

const EXPORT_LIMIT = 20_000;

@Injectable()
export class FixedAssetQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async list(query: QueryFixedAssetDto, branchId?: string) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.filtered(query, branchId);
    const summaries = await applyListSummaries(qb, {
      columns: ASSET_SUMMARIES,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: 'a.id',
    });
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return toPaginatedResult(
      await this.responses(rows),
      page,
      pageSize,
      total,
      summaries,
    );
  }

  /** Toàn bộ dòng khớp bộ lọc, cho file Excel. */
  async listAll(
    query: QueryFixedAssetDto,
    branchId?: string,
  ): Promise<FixedAssetResponseDto[]> {
    return this.responses(
      await this.filtered(query, branchId).take(EXPORT_LIMIT).getMany(),
    );
  }

  async columnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: string | undefined,
    branchId?: string,
  ) {
    const def = resolveTableColumn(ASSET_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.base(branchId);
    applyTableFilters(
      qb,
      { columnFilters: parseFilterRecord<Record<string, string[]>>(filters) },
      ASSET_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  /** Số liệu chip tab theo trạng thái và loại. */
  async stats(branchId?: string) {
    const rows: { key: string; count: number }[] = await this.dataSource.query(
      `SELECT k.key, count(*)::int AS count FROM fixed_assets_finance a
        CROSS JOIN LATERAL (VALUES ('ALL'), (a.status), (a.asset_class)) AS k(key)
        WHERE a.is_deleted = false AND ($1::uuid IS NULL OR a.branch_id = $1::uuid)
        GROUP BY k.key`,
      [branchId ?? null],
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.count]));
  }

  async findOne(id: string): Promise<FixedAssetDetailResponseDto> {
    const m = this.dataSource.manager;
    const asset = await m.findOne(FixedAsset, {
      where: { id, isDeleted: false },
    });
    if (!asset) throw new NotFoundException('Không tìm thấy tài sản');
    const [base] = await this.responses([asset]);
    const [allocations, charges, events, category] = await Promise.all([
      m.find(FixedAssetAllocation, {
        where: { assetId: id },
        order: { sort: 'ASC' },
      }),
      m.query(
        `SELECT to_char(period, 'YYYY-MM-DD') AS period, amount::float8 AS amount,
                accumulated_after::float8 AS "accumulatedAfter"
           FROM fixed_asset_run_lines_finance WHERE asset_id = $1 ORDER BY period`,
        [id],
      ) as Promise<FixedAssetDetailResponseDto['charges']>,
      m.query(
        `SELECT e.id, e.event_type AS "eventType", to_char(e.event_date, 'YYYY-MM-DD') AS "eventDate",
                e.note, u.email AS "actorEmail", e.created_at AS "createdAt"
           FROM fixed_asset_events_finance e
           LEFT JOIN users_management u ON u.id = e.actor_id
          WHERE e.asset_id = $1 ORDER BY e.created_at DESC`,
        [id],
      ) as Promise<AssetEventResponseDto[]>,
      asset.categoryId
        ? m.findOne(FixedAssetCategory, { where: { id: asset.categoryId } })
        : null,
    ]);
    const names = await this.branchNames(allocations.map((a) => a.branchId));
    return {
      ...base,
      allocations: allocations.map((a) => ({
        branchId: a.branchId,
        branchName: names.get(a.branchId) ?? null,
        expenseAccountId: a.expenseAccountId,
        percent: a.percent,
      })),
      charges,
      events,
      warnings: assetWarnings(asset, category),
    };
  }

  private base(branchId?: string): SelectQueryBuilder<FixedAsset> {
    const qb = this.dataSource
      .getRepository(FixedAsset)
      .createQueryBuilder('a')
      .where('a.isDeleted = false');
    if (branchId) qb.andWhere('a.branchId = :branchId', { branchId });
    return qb;
  }

  private filtered(query: QueryFixedAssetDto, branchId?: string) {
    const qb = this.base(branchId);
    const { status, assetClass, orderId } = query;
    if (status) qb.andWhere('a.status = :status', { status });
    if (assetClass) qb.andWhere('a.assetClass = :assetClass', { assetClass });
    if (orderId) qb.andWhere('a.orderId = :orderId', { orderId });
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(qb, ASSET_SEARCH, keyword, 'search');
    }
    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      ASSET_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      query.sort,
      ASSET_COLUMNS,
      { sql: 'a.createdAt', direction: 'DESC' },
      'a.id',
    );
    return qb;
  }

  private async responses(
    rows: FixedAsset[],
  ): Promise<FixedAssetResponseDto[]> {
    if (!rows.length) return [];
    const labels: (AssetLabels & { id: string })[] =
      await this.dataSource.query(
        `SELECT a.id, c.name AS "categoryName", b.name AS "branchName", o.order_no AS "orderNo"
           FROM fixed_assets_finance a
           LEFT JOIN fixed_asset_categories_finance c ON c.id = a.category_id
           LEFT JOIN branches_management b ON b.id = a.branch_id
           LEFT JOIN proc_orders_erp o ON o.id = a.order_id
          WHERE a.id = ANY($1::uuid[])`,
        [rows.map((r) => r.id)],
      );
    const byId = new Map(labels.map((l) => [l.id, l]));
    return rows.map((r) => toFixedAssetResponse(r, byId.get(r.id)));
  }

  private async branchNames(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows: { id: string; name: string }[] = await this.dataSource.query(
      'SELECT id, name FROM branches_management WHERE id = ANY($1::uuid[])',
      [ids],
    );
    return new Map(rows.map((r) => [r.id, r.name]));
  }
}
