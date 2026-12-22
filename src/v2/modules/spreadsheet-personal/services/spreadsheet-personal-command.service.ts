import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { assertValidExtraData, mergeExtraData } from '@/v2/core/platform/base';
import { SpreadsheetPersonalEntity } from '../entities';
import type {
  CreateSpreadsheetPersonalDto,
  SpreadsheetPersonalResponseDto,
  UpdateSpreadsheetPersonalDto,
} from '../dto';
import {
  assertSpreadsheetOwnership,
  requirePersonalUserId,
} from '../helpers/spreadsheet-personal-ownership.helper';
import {
  toSpreadsheetEntityFields,
  toSpreadsheetResponseDto,
} from '../helpers/spreadsheet-personal.mapper';

/** Mã lỗi 409 khi bản client cũ hơn bản trên server. */
export const SPREADSHEET_STALE_CODE = 'SPREADSHEET_STALE';

function assertNotStale(current: Date | undefined, expected?: string): void {
  if (!expected || !current) return;
  if (new Date(current).getTime() === Date.parse(expected)) return;
  throw new ConflictException({
    code: SPREADSHEET_STALE_CODE,
    message: 'Bảng tính đã được lưu ở nơi khác sau khi bạn mở',
    updatedAt: new Date(current).toISOString(),
  });
}

@Injectable()
export class SpreadsheetPersonalCommandService {
  constructor(
    @InjectRepository(SpreadsheetPersonalEntity)
    private readonly repo: Repository<SpreadsheetPersonalEntity>,
  ) {}

  async create(
    dto: CreateSpreadsheetPersonalDto,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    const ownerId = requirePersonalUserId(userId);
    if (dto.extraData !== undefined) {
      assertValidExtraData(dto.extraData);
    }
    const extraData = dto.extraData ?? {};

    const entity = this.repo.create({
      ...toSpreadsheetEntityFields(dto),
      createdBy: ownerId,
      extraData,
      isDeleted: false,
    });
    const saved = await this.repo.save(entity);
    return toSpreadsheetResponseDto(saved);
  }

  async update(
    id: string,
    dto: UpdateSpreadsheetPersonalDto,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    const ownerId = requirePersonalUserId(userId);
    const entity = await this.repo.findOne({
      where: { id, isDeleted: false },
    });
    if (!entity) {
      throw new NotFoundException('Không tìm thấy bảng tính cá nhân');
    }
    assertSpreadsheetOwnership(entity, ownerId);
    assertNotStale(entity.updatedAt, dto.expectedUpdatedAt);

    Object.assign(entity, toSpreadsheetEntityFields(dto));
    if (dto.extraData !== undefined) {
      entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
    }

    const saved = await this.repo.save(entity);
    return toSpreadsheetResponseDto(saved);
  }

  async duplicate(
    id: string,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    const ownerId = requirePersonalUserId(userId);
    const source = await this.repo.findOne({
      where: { id, isDeleted: false },
    });
    if (!source) {
      throw new NotFoundException('Không tìm thấy bảng tính cá nhân');
    }
    assertSpreadsheetOwnership(source, ownerId);

    const cloned = this.repo.create({
      title: `${source.title} (Bản sao)`,
      description: source.description,
      activeSheetId: source.activeSheetId,
      sheets: structuredClone(source.sheets ?? []),
      createdBy: ownerId,
      extraData: structuredClone(source.extraData ?? {}),
      isDeleted: false,
    });
    const saved = await this.repo.save(cloned);
    return toSpreadsheetResponseDto(saved);
  }

  async remove(id: string, userId?: string): Promise<void> {
    const ownerId = requirePersonalUserId(userId);
    const entity = await this.repo.findOne({
      where: { id, isDeleted: false },
    });
    if (!entity) {
      throw new NotFoundException('Không tìm thấy bảng tính cá nhân');
    }
    assertSpreadsheetOwnership(entity, ownerId);

    entity.isDeleted = true;
    await this.repo.save(entity);
  }

  async restore(
    id: string,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    const ownerId = requirePersonalUserId(userId);
    const entity = await this.repo.findOne({
      where: { id, isDeleted: true },
    });
    if (!entity) {
      throw new NotFoundException('Không tìm thấy bảng tính đã xóa');
    }
    assertSpreadsheetOwnership(entity, ownerId);

    entity.isDeleted = false;
    const saved = await this.repo.save(entity);
    return toSpreadsheetResponseDto(saved);
  }

  async hardDelete(id: string, userId?: string): Promise<{ id: string }> {
    const ownerId = requirePersonalUserId(userId);
    const entity = await this.repo.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Không tìm thấy bảng tính cá nhân');
    }
    assertSpreadsheetOwnership(entity, ownerId);

    if (!entity.isDeleted) {
      throw new ConflictException(
        'Chỉ được xóa vĩnh viễn bảng tính đã xóa mềm',
      );
    }

    await this.repo.delete({ id });
    return { id };
  }
}
