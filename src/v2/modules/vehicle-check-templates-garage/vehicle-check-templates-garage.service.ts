import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  EntityManager,
  In,
  IsNull,
  QueryFailedError,
  Repository,
} from 'typeorm';

import {
  CreateVehicleCheckTemplateDto,
  QueryVehicleCheckTemplatesDto,
  ReorderVehicleCheckTemplatesDto,
  UpdateVehicleCheckTemplateDto,
  VehicleCheckTemplateTreeDto,
} from './dto/vehicle-check-template.dto';
import { VehicleCheckTemplateGarage } from './entities/vehicle-check-template.entity';
import {
  CheckTemplateKind,
  VehicleBodyType,
} from './entities/vehicle-check-template.enums';
import {
  assertDefaultResult,
  assertTemplateShape,
  buildTemplateTree,
  toTemplateResponse,
} from './helpers/vehicle-check-template.rules';

const PG_UNIQUE_VIOLATION = '23505';

/**
 * Setting phiếu tiếp nhận xe: cây khối → hạng mục và danh sách góc chụp.
 * Đổi cấu hình chỉ ảnh hưởng phiếu tạo sau (phiếu lưu lại tên lúc lập). Dòng hệ thống không xóa được.
 */
@Injectable()
export class VehicleCheckTemplatesGarageService {
  constructor(
    @InjectRepository(VehicleCheckTemplateGarage)
    private readonly repo: Repository<VehicleCheckTemplateGarage>,
  ) {}

  async findTree(
    query: QueryVehicleCheckTemplatesDto,
  ): Promise<VehicleCheckTemplateTreeDto> {
    const rows = await this.repo.find({
      where: {
        isDeleted: false,
        ...(query.includeInactive ? {} : { isActive: true }),
      },
    });
    return buildTemplateTree(rows, query.bodyType);
  }

  /** Cấu hình đang bật cho một kiểu xe, đọc trong transaction của người gọi (lập phiếu). */
  async findActiveTree(
    bodyType: VehicleBodyType,
    manager?: EntityManager,
  ): Promise<VehicleCheckTemplateTreeDto> {
    const repo =
      manager?.getRepository(VehicleCheckTemplateGarage) ?? this.repo;
    const rows = await repo.find({
      where: { isDeleted: false, isActive: true },
    });
    return buildTemplateTree(rows, bodyType);
  }

  async create(dto: CreateVehicleCheckTemplateDto, actorId?: string) {
    const row = this.repo.create({
      ...dto,
      parentId: dto.parentId ?? null,
      resultType: dto.resultType ?? null,
      icon: dto.icon ?? null,
      defaultResult: dto.defaultResult ?? null,
      bodyTypes: dto.bodyTypes ?? [],
      sortOrder: dto.sortOrder ?? (await this.nextSortOrder(dto)),
      isSystem: false,
      createdBy: actorId ?? null,
      updatedBy: actorId ?? null,
    });
    assertTemplateShape(row);
    if (row.kind === CheckTemplateKind.ITEM) {
      const section = await this.requireSection(row.parentId as string);
      assertDefaultResult(row.defaultResult, section.resultType);
    }
    const saved = await this.saveUnique(row);
    return { message: 'Đã thêm', data: toTemplateResponse(saved) };
  }

  async update(
    id: string,
    dto: UpdateVehicleCheckTemplateDto,
    actorId?: string,
  ) {
    const row = await this.requireById(id);
    Object.assign(row, stripUndefined(dto), { updatedBy: actorId ?? null });
    assertTemplateShape(row);
    if (row.kind === CheckTemplateKind.ITEM) {
      const section = await this.requireSection(row.parentId as string);
      assertDefaultResult(row.defaultResult, section.resultType);
    }
    const saved = await this.saveUnique(row);
    return { message: 'Đã cập nhật', data: toTemplateResponse(saved) };
  }

  /** Gán lại `sortOrder` theo thứ tự `ids`; mọi id phải cùng loại và cùng khối cha. */
  async reorder(dto: ReorderVehicleCheckTemplatesDto, actorId?: string) {
    const rows = await this.repo.find({
      where: {
        id: In(dto.ids),
        kind: dto.kind,
        parentId: dto.parentId ?? IsNull(),
        isDeleted: false,
      },
    });
    if (rows.length !== dto.ids.length) {
      throw new BadRequestException(
        'Danh sách sắp xếp có dòng không cùng cấp hoặc không tồn tại',
      );
    }
    await this.repo.manager.transaction(async (m) => {
      for (const [index, id] of dto.ids.entries()) {
        await m.update(
          VehicleCheckTemplateGarage,
          { id },
          { sortOrder: (index + 1) * 10, updatedBy: actorId ?? null },
        );
      }
    });
    return { message: 'Đã sắp xếp lại' };
  }

  /** Xóa mềm. Dòng hệ thống: 409 (chỉ cho tắt). Khối còn hạng mục: 409. */
  async remove(id: string, actorId?: string) {
    const row = await this.requireById(id);
    if (row.isSystem) {
      throw new ConflictException(
        'Dòng mặc định của hệ thống không xóa được, hãy tắt thay vì xóa',
      );
    }
    if (row.kind === CheckTemplateKind.SECTION) {
      const children = await this.repo.count({
        where: { parentId: row.id, isDeleted: false },
      });
      if (children > 0) {
        throw new ConflictException(
          'Khối còn hạng mục, hãy xóa hạng mục trước',
        );
      }
    }
    await this.repo.update(
      { id: row.id },
      { isDeleted: true, updatedBy: actorId ?? null },
    );
    return { message: 'Đã xóa' };
  }

  private async requireById(id: string) {
    const row = await this.repo.findOne({ where: { id, isDeleted: false } });
    if (!row) throw new NotFoundException('Không tìm thấy dòng cấu hình');
    return row;
  }

  private async requireSection(id: string) {
    const section = await this.repo.findOne({
      where: { id, kind: CheckTemplateKind.SECTION, isDeleted: false },
    });
    if (!section) throw new BadRequestException('Khối cha không tồn tại');
    return section;
  }

  /** Thêm vào cuối nhóm cùng cấp. */
  private async nextSortOrder(dto: CreateVehicleCheckTemplateDto) {
    const raw = await this.repo
      .createQueryBuilder('t')
      .select('COALESCE(MAX(t.sortOrder), 0)', 'max')
      .where('t.kind = :kind', { kind: dto.kind })
      .andWhere(
        dto.parentId ? 't.parentId = :parentId' : 't.parentId IS NULL',
        { parentId: dto.parentId },
      )
      .andWhere('t.isDeleted = false')
      .getRawOne<{ max: string | number }>();
    return Number(raw?.max ?? 0) + 10;
  }

  private async saveUnique(row: VehicleCheckTemplateGarage) {
    try {
      return await this.repo.save(row);
    } catch (error) {
      const code = (error as QueryFailedError & { code?: string }).code;
      if (error instanceof QueryFailedError && code === PG_UNIQUE_VIOLATION) {
        throw new ConflictException(`Mã ${row.code} đã tồn tại ở cùng cấp`);
      }
      throw error;
    }
  }
}

function stripUndefined<T extends object>(dto: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(dto).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}
