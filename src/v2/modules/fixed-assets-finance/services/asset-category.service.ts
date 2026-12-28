import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { AssetCategoryResponseDto } from '../dto/fixed-asset-response.dto';
import type {
  CreateAssetCategoryDto,
  UpdateAssetCategoryDto,
} from '../dto/fixed-asset.dto';
import { FixedAssetCategory } from '../entities/fixed-asset-category.entity';
import { type AssetClass, TOOL_MAX_MONTHS } from '../fixed-assets.constants';
import {
  assertUsableAccounts,
  defaultAssetAccounts,
} from '../helpers/asset-accounts.helper';
import { toAssetCategoryResponse } from '../helpers/fixed-asset.mapper';

/** Nhóm tài sản dùng chung toàn công ty. Đổi nhóm không sửa thẻ đã đưa vào dùng. */
@Injectable()
export class AssetCategoryService {
  constructor(private readonly dataSource: DataSource) {}

  async findAll(assetClass?: AssetClass): Promise<AssetCategoryResponseDto[]> {
    const rows = await this.dataSource.getRepository(FixedAssetCategory).find({
      where: { isDeleted: false, ...(assetClass && { assetClass }) },
      order: { assetClass: 'ASC', code: 'ASC' },
    });
    return rows.map(toAssetCategoryResponse);
  }

  create(
    dto: CreateAssetCategoryDto,
    actorId: string | null,
  ): Promise<AssetCategoryResponseDto> {
    return this.dataSource.transaction(async (m) => {
      const defaults = await defaultAssetAccounts(m, dto.assetClass);
      const row = m.create(FixedAssetCategory, {
        ...dto,
        code: dto.code.trim().toUpperCase(),
        name: dto.name.trim(),
        thresholdAmount: dto.thresholdAmount ?? 30_000_000,
        isActive: dto.isActive ?? true,
        isDeleted: false,
        createdBy: actorId,
        extraData: {},
      });
      return this.save(m, row, defaults);
    });
  }

  update(
    id: string,
    dto: UpdateAssetCategoryDto,
  ): Promise<AssetCategoryResponseDto> {
    return this.dataSource.transaction(async (m) => {
      const row = await this.require(m, id);
      if (dto.assetClass && dto.assetClass !== row.assetClass) {
        await this.assertUnused(m, id, 'đổi loại');
      }
      Object.assign(row, dto);
      row.code = row.code.trim().toUpperCase();
      row.name = row.name.trim();
      return this.save(m, row, await defaultAssetAccounts(m, row.assetClass));
    });
  }

  remove(id: string): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const row = await this.require(m, id);
      await this.assertUnused(m, id, 'xóa');
      await m.save(Object.assign(row, { isDeleted: true, isActive: false }));
      return { id };
    });
  }

  private async save(
    m: EntityManager,
    row: FixedAssetCategory,
    defaults: Awaited<ReturnType<typeof defaultAssetAccounts>>,
  ): Promise<AssetCategoryResponseDto> {
    if (row.assetClass === 'TOOL' && row.defaultMonths > TOOL_MAX_MONTHS) {
      throw new BadRequestException(
        `Công cụ dụng cụ phân bổ tối đa ${TOOL_MAX_MONTHS} tháng`,
      );
    }
    await assertUsableAccounts(m, [
      row.accumulatedAccountId,
      row.expenseAccountId,
    ]);
    // TK giá gốc cố định theo loại để khớp bút toán ghi tăng; CCDC giảm thẳng TK 242.
    row.assetAccountId = defaults.assetAccountId;
    row.accumulatedAccountId =
      row.assetClass === 'TOOL'
        ? defaults.assetAccountId
        : (row.accumulatedAccountId ?? defaults.accumulatedAccountId);
    row.expenseAccountId ??= defaults.expenseAccountId;
    const [used] = (await m.query(
      `SELECT id FROM fixed_asset_categories_finance
        WHERE upper(code) = $1 AND is_deleted = false AND id IS DISTINCT FROM $2::uuid LIMIT 1`,
      [row.code, row.id ?? null],
    )) as { id: string }[];
    if (used) throw new ConflictException(`Mã nhóm ${row.code} đã có`);
    return toAssetCategoryResponse(await m.save(row));
  }

  private async require(m: EntityManager, id: string) {
    const row = await m.findOne(FixedAssetCategory, {
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!row) throw new NotFoundException('Không tìm thấy nhóm tài sản');
    return row;
  }

  private async assertUnused(m: EntityManager, id: string, action: string) {
    const [row] = (await m.query(
      `SELECT (SELECT count(*)::int FROM fixed_assets_finance WHERE category_id = $1 AND is_deleted = false)
            + (SELECT count(*)::int FROM proc_order_lines_erp WHERE asset_category_id = $1) AS count`,
      [id],
    )) as { count: number }[];
    if (row?.count) {
      throw new ConflictException(
        `Nhóm đang được dùng ở ${row.count} tài sản hoặc dòng đơn mua, không ${action} được. Hãy ngừng dùng nhóm`,
      );
    }
  }
}
