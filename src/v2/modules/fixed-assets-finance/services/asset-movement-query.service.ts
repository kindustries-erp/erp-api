import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyTableFilters,
  applyTableSort,
  parseListFilterPayload,
  type TableColumnMap,
} from '@/common/utils/table-query';
import type {
  AssetMovementResponseDto,
  QueryAssetMovementDto,
} from '../dto/asset-movement.dto';
import { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetMovement } from '../entities/fixed-asset-movement.entity';

const ASSET = (column: string) =>
  `(SELECT a.${column} FROM fixed_assets_finance a WHERE a.id = v.assetId)`;

const COLUMNS: TableColumnMap = {
  movementNo: { sql: 'v.movementNo', type: 'text' },
  movementType: { sql: 'v.movementType', type: 'status' },
  movementDate: { sql: 'v.movementDate', type: 'date' },
  assetCode: { sql: ASSET('asset_code'), type: 'text' },
  assetName: { sql: ASSET('name'), type: 'text' },
  originalCost: { sql: 'v.originalCost', type: 'number' },
  delta: { sql: 'v.delta', type: 'number' },
  status: { sql: 'v.status', type: 'status' },
  reason: { sql: 'v.reason', type: 'text' },
};

@Injectable()
export class AssetMovementQueryService {
  constructor(private readonly dataSource: DataSource) {}

  /** Chi nhánh gửi và chi nhánh nhận đều thấy phiếu điều chuyển. */
  async list(query: QueryAssetMovementDto, branchId?: string) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.dataSource
      .getRepository(FixedAssetMovement)
      .createQueryBuilder('v')
      .where('v.isDeleted = false');
    if (branchId) {
      qb.andWhere('(v.branchId = :branchId OR v.toBranchId = :branchId)', {
        branchId,
      });
    }
    if (query.movementType) {
      qb.andWhere('v.movementType = :type', { type: query.movementType });
    }
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        ['v.movementNo', 'v.reason', ASSET('asset_code'), ASSET('name')],
        keyword,
        'search',
      );
    }
    applyTableFilters(qb, parseListFilterPayload(query), COLUMNS, 'filter');
    applyTableSort(
      qb,
      query.sort,
      COLUMNS,
      { sql: 'v.createdAt', direction: 'DESC' },
      'v.id',
    );
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return toPaginatedResult(await this.responses(rows), page, pageSize, total);
  }

  private async responses(
    rows: FixedAssetMovement[],
  ): Promise<AssetMovementResponseDto[]> {
    if (!rows.length) return [];
    const assets = await this.dataSource.getRepository(FixedAsset).find({
      where: { id: In(rows.map((r) => r.assetId)) },
      select: { id: true, assetCode: true, name: true },
    });
    const branches: { id: string; name: string }[] =
      await this.dataSource.query('SELECT id, name FROM branches_management');
    const assetOf = new Map(assets.map((a) => [a.id, a]));
    const nameOf = new Map(branches.map((b) => [b.id, b.name]));
    return rows.map((r) => ({
      id: r.id,
      movementNo: r.movementNo,
      movementType: r.movementType,
      movementDate: r.movementDate,
      assetId: r.assetId,
      assetCode: assetOf.get(r.assetId)?.assetCode ?? '',
      assetName: assetOf.get(r.assetId)?.name ?? '',
      branchId: r.branchId,
      branchName: nameOf.get(r.branchId) ?? null,
      toBranchId: r.toBranchId,
      toBranchName: nameOf.get(r.toBranchId ?? '') ?? null,
      originalCost: r.originalCost,
      accumulated: r.accumulated,
      delta: r.delta,
      reason: r.reason,
      status: r.status,
      cancelReason: r.cancelReason,
      createdAt: r.createdAt,
    }));
  }
}
