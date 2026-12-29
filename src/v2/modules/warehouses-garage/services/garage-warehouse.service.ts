import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, ILike, Not } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import { resolveGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import {
  CreateGarageWarehouseDto,
  GarageWarehouseResponseDto,
  QueryGarageWarehouseDto,
  UpdateGarageWarehouseDto,
} from '../dto/garage-warehouse.dto';
import { GarageWarehouse } from '../entities/garage-warehouse.entity';
import { ensureGarageWarehouses } from '../helpers/garage-warehouse-lookup.helper';

interface WarehouseExtras {
  branchName: string | null;
  itemCount: number;
  qtyOnHand: number;
}

const normalizeCode = (code: string): string => code.trim().toUpperCase();

/** Danh mục kho của garage. Tồn từng kho do sổ kho ghi; ở đây chỉ đọc để hiển thị và để chặn ngừng dùng kho còn hàng. */
@Injectable()
export class GarageWarehouseService {
  constructor(private readonly dataSource: DataSource) {}

  async findAll(query: QueryGarageWarehouseDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 50));
    await ensureGarageWarehouses(this.dataSource.manager, query.branchId);
    const base = {
      isDeleted: false,
      ...(query.branchId && { branchId: query.branchId }),
      ...(query.purpose && { purpose: query.purpose }),
      ...(query.isActive && { isActive: query.isActive === 'true' }),
    };
    const keyword = query.search?.trim();
    const [rows, total] = await this.dataSource
      .getRepository(GarageWarehouse)
      .findAndCount({
        where: keyword
          ? [
              { ...base, code: ILike(`%${keyword}%`) },
              { ...base, name: ILike(`%${keyword}%`) },
            ]
          : base,
        order: { branchId: 'ASC', isDefault: 'DESC', code: 'ASC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
    return toPaginatedResult(
      await this.toResponses(rows),
      page,
      pageSize,
      total,
    );
  }

  async findOne(id: string) {
    const row = await this.require(this.dataSource.manager, id);
    return {
      message: 'Lấy thông tin thành công',
      data: (await this.toResponses([row]))[0],
    };
  }

  async create(dto: CreateGarageWarehouseDto, actorId: string | null) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const id = await this.dataSource.transaction(async (m) => {
      await resolveGarageBranch(m, dto.branchId);
      await ensureGarageWarehouses(m, dto.branchId);
      const code = normalizeCode(dto.code);
      await this.assertCodeFree(m, dto.branchId, code);
      const isActive = dto.isActive ?? true;
      const isDefault = dto.isDefault ?? false;
      assertDefaultAllowed(dto.purpose, isDefault, isActive);
      if (isDefault) await this.clearDefault(m, dto.branchId);
      const saved = await m.save(
        m.create(GarageWarehouse, {
          branchId: dto.branchId,
          code,
          name: dto.name.trim(),
          purpose: dto.purpose,
          isDefault,
          isActive,
          note: dto.note?.trim() || null,
          extraData: dto.extraData ?? {},
          createdBy: actorId,
          isDeleted: false,
        }),
      );
      return saved.id;
    });
    return { ...(await this.findOne(id)), message: 'Tạo kho thành công' };
  }

  async update(id: string, dto: UpdateGarageWarehouseDto) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    await this.dataSource.transaction(async (m) => {
      const entity = await this.require(m, id, true);
      const purpose = dto.purpose ?? entity.purpose;
      const isActive = dto.isActive ?? entity.isActive;
      const isDefault = dto.isDefault ?? entity.isDefault;
      if (entity.purpose === 'TRANSIT' && (dto.purpose || !isActive)) {
        throw new BadRequestException(
          'Kho hàng đang chuyển do hệ thống quản, chỉ đổi được tên và ghi chú.',
        );
      }
      if (entity.isDefault && (!isDefault || !isActive || purpose !== 'MAIN')) {
        throw new BadRequestException(
          'Đây là kho chính mặc định của chi nhánh. Hãy đặt kho khác làm mặc định trước.',
        );
      }
      assertDefaultAllowed(purpose, isDefault, isActive);
      if (entity.isActive && !isActive) {
        await this.assertUnused(m, entity, 'ngừng dùng');
      }
      if (dto.code !== undefined) {
        const code = normalizeCode(dto.code);
        if (code !== entity.code) {
          await this.assertCodeFree(m, entity.branchId, code, id);
          entity.code = code;
        }
      }
      if (isDefault && !entity.isDefault) {
        await this.clearDefault(m, entity.branchId);
      }
      if (dto.name !== undefined) entity.name = dto.name.trim();
      if (dto.note !== undefined) entity.note = dto.note?.trim() || null;
      if (dto.extraData !== undefined) {
        entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
      }
      Object.assign(entity, { purpose, isActive, isDefault });
      await m.save(entity);
    });
    return { ...(await this.findOne(id)), message: 'Cập nhật kho thành công' };
  }

  async remove(id: string) {
    await this.dataSource.transaction(async (m) => {
      const entity = await this.require(m, id, true);
      if (entity.isDefault || entity.purpose === 'TRANSIT') {
        throw new BadRequestException(
          'Không xóa được kho chính mặc định và kho hàng đang chuyển.',
        );
      }
      await this.assertUnused(m, entity, 'xóa');
      entity.isDeleted = true;
      entity.isActive = false;
      await m.save(entity);
    });
    return { message: 'Xóa kho thành công' };
  }

  private async require(
    m: EntityManager,
    id: string,
    lock = false,
  ): Promise<GarageWarehouse> {
    const entity = await m.findOne(GarageWarehouse, {
      where: { id, isDeleted: false },
      ...(lock && { lock: { mode: 'pessimistic_write' as const } }),
    });
    if (!entity) throw new NotFoundException('Không tìm thấy kho');
    return entity;
  }

  private async assertCodeFree(
    m: EntityManager,
    branchId: string,
    code: string,
    exceptId?: string,
  ): Promise<void> {
    const used = await m.count(GarageWarehouse, {
      where: {
        branchId,
        code,
        isDeleted: false,
        ...(exceptId && { id: Not(exceptId) }),
      },
    });
    if (used > 0) {
      throw new ConflictException(
        `Mã kho ${code} đã có trong chi nhánh, hãy dùng mã khác`,
      );
    }
  }

  private async clearDefault(m: EntityManager, branchId: string) {
    await m.update(
      GarageWarehouse,
      { branchId, isDefault: true },
      { isDefault: false },
    );
  }

  /** Kho còn hàng, hoặc còn phiếu điều chuyển đang trên đường tới, thì chưa ngừng dùng hay xóa được. */
  private async assertUnused(
    m: EntityManager,
    warehouse: GarageWarehouse,
    action: string,
  ): Promise<void> {
    const [row] = (await m.query(
      `SELECT (SELECT count(*)::int FROM "garage_stock_warehouse_balances"
                WHERE "warehouse_id" = $1 AND "qty_on_hand" > 0) AS "items",
              (SELECT count(*)::int FROM "garage_stock_transfers"
                WHERE "to_warehouse_id" = $1 AND "status" = 'SENT' AND "is_deleted" = false) AS "incoming"`,
      [warehouse.id],
    )) as { items: number; incoming: number }[];
    if (row?.items > 0) {
      throw new ConflictException(
        `Kho ${warehouse.name} còn ${row.items} mã hàng. Hãy điều chuyển hết hàng trước khi ${action}.`,
      );
    }
    if (row?.incoming > 0) {
      throw new ConflictException(
        `Kho ${warehouse.name} còn ${row.incoming} phiếu điều chuyển chưa nhận. Hãy nhận hoặc hủy phiếu trước khi ${action}.`,
      );
    }
  }

  private async toResponses(
    rows: GarageWarehouse[],
  ): Promise<GarageWarehouseResponseDto[]> {
    if (rows.length === 0) return [];
    const extras = (await this.dataSource.query(
      `SELECT w."id", b."name" AS "branchName",
              count(DISTINCT s."item_code") FILTER (WHERE s."qty_on_hand" > 0)::int AS "itemCount",
              COALESCE(SUM(s."qty_on_hand"), 0)::float8 AS "qtyOnHand"
         FROM "garage_warehouses" w
         LEFT JOIN "branches_management" b ON b."id" = w."branch_id"
         LEFT JOIN "garage_stock_warehouse_balances" s ON s."warehouse_id" = w."id"
        WHERE w."id" = ANY($1::uuid[])
        GROUP BY w."id", b."name"`,
      [rows.map((row) => row.id)],
    )) as (WarehouseExtras & { id: string })[];
    const byId = new Map(extras.map((row) => [row.id, row]));
    return rows.map((row) => toResponse(row, byId.get(row.id)));
  }
}

function assertDefaultAllowed(
  purpose: string,
  isDefault: boolean,
  isActive: boolean,
): void {
  if (isDefault && (purpose !== 'MAIN' || !isActive)) {
    throw new BadRequestException(
      'Chỉ kho chính đang dùng mới đặt làm mặc định được.',
    );
  }
}

function toResponse(
  entity: GarageWarehouse,
  extras?: WarehouseExtras,
): GarageWarehouseResponseDto {
  return {
    id: entity.id,
    branchId: entity.branchId,
    branchName: extras?.branchName ?? null,
    code: entity.code,
    name: entity.name,
    purpose: entity.purpose,
    isDefault: entity.isDefault,
    isActive: entity.isActive,
    note: entity.note ?? null,
    itemCount: Number(extras?.itemCount ?? 0),
    qtyOnHand: Number(extras?.qtyOnHand ?? 0),
    extraData: entity.extraData ?? {},
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}
