import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, In, Not, Repository } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import {
  CreateGarageItemGroupDto,
  GarageItemGroupResponseDto,
  QueryGarageItemGroupDto,
  UpdateGarageItemGroupDto,
} from '../dto/garage-item-group.dto';
import { GarageItemGroup } from '../entities/garage-item-group.entity';
import { GarageItem } from '../entities/garage-item.entity';
import {
  GARAGE_ITEM_ACCOUNT_KEYS,
  type GarageItemAccounts,
} from '../helpers/garage-item-account.resolver';

export const toGarageItemGroupResponse = (
  entity: GarageItemGroup,
): GarageItemGroupResponseDto => ({
  id: entity.id,
  groupCode: entity.groupCode,
  groupName: entity.groupName,
  inventoryAccountId: entity.inventoryAccountId ?? null,
  revenueAccountId: entity.revenueAccountId ?? null,
  cogsAccountId: entity.cogsAccountId ?? null,
  isActive: entity.isActive,
  extraData: entity.extraData ?? {},
  createdAt: entity.createdAt,
  updatedAt: entity.updatedAt,
});

const normalizeCode = (code: string): string => code.trim().toUpperCase();

/** Nhóm hàng garage và tài khoản kế toán mặc định của nhóm. */
@Injectable()
export class GarageItemGroupService {
  constructor(
    @InjectRepository(GarageItemGroup)
    private readonly groups: Repository<GarageItemGroup>,
    @InjectRepository(GarageItem)
    private readonly items: Repository<GarageItem>,
  ) {}

  async findAll(query: QueryGarageItemGroupDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const keyword = query.search?.trim();
    const base = {
      isDeleted: false,
      ...(query.isActive === 'true' || query.isActive === 'false'
        ? { isActive: query.isActive === 'true' }
        : {}),
    };
    const [rows, total] = await this.groups.findAndCount({
      where: keyword
        ? [
            { ...base, groupCode: ILike(`%${keyword}%`) },
            { ...base, groupName: ILike(`%${keyword}%`) },
          ]
        : base,
      order: { groupCode: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return toPaginatedResult(
      rows.map(toGarageItemGroupResponse),
      page,
      pageSize,
      total,
    );
  }

  async findOne(id: string) {
    return {
      message: 'Lấy thông tin thành công',
      data: toGarageItemGroupResponse(await this.requireById(id)),
    };
  }

  /** Nhóm đang dùng theo mã, cho việc tính tài khoản hiệu lực của mã hàng. */
  async findByCodes(
    codes: (string | null | undefined)[],
  ): Promise<Map<string, GarageItemGroup>> {
    const unique = [...new Set(codes.filter((c): c is string => !!c))];
    if (!unique.length) return new Map();
    const rows = await this.groups.find({
      where: { groupCode: In(unique), isDeleted: false },
    });
    return new Map(rows.map((g) => [g.groupCode, g]));
  }

  async create(dto: CreateGarageItemGroupDto) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const groupCode = normalizeCode(dto.groupCode);
    await this.assertCodeFree(groupCode);
    await this.assertAccounts(dto);
    const saved = await this.groups.save(
      this.groups.create({
        groupCode,
        groupName: dto.groupName.trim(),
        inventoryAccountId: dto.inventoryAccountId ?? null,
        revenueAccountId: dto.revenueAccountId ?? null,
        cogsAccountId: dto.cogsAccountId ?? null,
        isActive: dto.isActive ?? true,
        extraData: dto.extraData ?? {},
        isDeleted: false,
      }),
    );
    return {
      message: 'Tạo thành công',
      data: toGarageItemGroupResponse(saved),
    };
  }

  async update(id: string, dto: UpdateGarageItemGroupDto) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const entity = await this.requireById(id);
    if (dto.groupCode !== undefined) {
      const groupCode = normalizeCode(dto.groupCode);
      if (groupCode !== entity.groupCode) {
        // Mã hàng trỏ nhóm bằng mã: đổi mã khi còn mã hàng sẽ làm rơi liên kết.
        await this.assertUnused(entity.groupCode, 'đổi mã');
        await this.assertCodeFree(groupCode, id);
        entity.groupCode = groupCode;
      }
    }
    await this.assertAccounts(dto);
    if (dto.groupName !== undefined) entity.groupName = dto.groupName.trim();
    for (const key of GARAGE_ITEM_ACCOUNT_KEYS) {
      if (dto[key] !== undefined) entity[key] = dto[key] ?? null;
    }
    if (dto.isActive != null) entity.isActive = dto.isActive;
    if (dto.extraData !== undefined) {
      entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
    }
    const saved = await this.groups.save(entity);
    return {
      message: 'Cập nhật thành công',
      data: toGarageItemGroupResponse(saved),
    };
  }

  async remove(id: string) {
    const entity = await this.requireById(id);
    await this.assertUnused(entity.groupCode, 'xóa');
    entity.isDeleted = true;
    entity.isActive = false;
    const saved = await this.groups.save(entity);
    return {
      message: 'Xóa thành công',
      data: toGarageItemGroupResponse(saved),
    };
  }

  /**
   * Tài khoản gắn cho nhóm hoặc mã hàng phải tồn tại, còn dùng và là tài khoản gốc:
   * tài khoản con theo chi nhánh và hóa đơn do luồng hạch toán chọn.
   */
  async assertAccounts(accounts: GarageItemAccounts): Promise<void> {
    const ids = [
      ...new Set(
        GARAGE_ITEM_ACCOUNT_KEYS.map((key) => accounts[key]).filter(
          (id): id is string => !!id,
        ),
      ),
    ];
    if (!ids.length) return;
    const found = await this.groups.manager.getRepository(ChartOfAccount).find({
      select: { id: true, baseAccountId: true },
      where: { id: In(ids), isDeleted: false, isActive: true },
    });
    if (found.length !== ids.length) {
      throw new BadRequestException(
        'Có tài khoản kế toán không tồn tại hoặc đã ngừng dùng',
      );
    }
    if (found.some((a) => a.baseAccountId)) {
      throw new BadRequestException(
        'Hãy chọn tài khoản gốc; tài khoản con theo chi nhánh và hóa đơn do hệ thống tự chọn khi hạch toán',
      );
    }
  }

  private async assertCodeFree(groupCode: string, exceptId?: string) {
    const existing = await this.groups.findOne({
      where: {
        groupCode,
        isDeleted: false,
        ...(exceptId ? { id: Not(exceptId) } : {}),
      },
    });
    if (existing) {
      throw new ConflictException(`Mã nhóm hàng ${groupCode} đã tồn tại`);
    }
  }

  private async assertUnused(groupCode: string, action: string) {
    const used = await this.items.count({
      where: { itemGroup: groupCode, isDeleted: false },
    });
    if (used > 0) {
      throw new ConflictException(
        `Nhóm hàng ${groupCode} còn ${used} mã hàng, không thể ${action}`,
      );
    }
  }

  private async requireById(id: string): Promise<GarageItemGroup> {
    const entity = await this.groups.findOne({
      where: { id, isDeleted: false },
    });
    if (!entity) throw new NotFoundException('Không tìm thấy nhóm hàng');
    return entity;
  }
}
