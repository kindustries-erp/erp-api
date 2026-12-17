import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { toPagedList } from '@/common/utils/paginated-result';
import { SpreadsheetPersonalEntity } from '../entities';
import { SpreadsheetPersonalDeletedFilter } from '../enums/spreadsheet-personal-deleted-filter.enum';
import type {
  SpreadsheetPersonalListResponseDto,
  SpreadsheetPersonalResponseDto,
  QuerySpreadsheetPersonalDto,
} from '../dto';
import {
  assertSpreadsheetOwnership,
  requirePersonalUserId,
} from '../helpers/spreadsheet-personal-ownership.helper';
import {
  toSpreadsheetResponseDto,
  toSpreadsheetSummaryDto,
} from '../helpers/spreadsheet-personal.mapper';

@Injectable()
export class SpreadsheetPersonalQueryService {
  constructor(
    @InjectRepository(SpreadsheetPersonalEntity)
    private readonly repo: Repository<SpreadsheetPersonalEntity>,
  ) {}

  async findAll(
    query: QuerySpreadsheetPersonalDto,
    userId?: string,
  ): Promise<SpreadsheetPersonalListResponseDto> {
    const ownerId = requirePersonalUserId(userId);
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 50));
    const isDeleted = query.deleted === SpreadsheetPersonalDeletedFilter.ONLY;

    const qb = this.repo
      .createQueryBuilder('s')
      .where('s.createdBy = :ownerId', { ownerId })
      .andWhere('s.isDeleted = :isDeleted', { isDeleted });

    if (query.search?.trim()) {
      const kw = `%${query.search.trim()}%`;
      qb.andWhere(
        "(s.title ILIKE :kw OR COALESCE(s.description, '') ILIKE :kw)",
        {
          kw,
        },
      );
    }

    qb.orderBy('s.updatedAt', 'DESC').addOrderBy('s.id', 'ASC');
    const [entities, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return toPagedList(
      entities.map(toSpreadsheetSummaryDto),
      page,
      pageSize,
      total,
    );
  }

  async findOne(
    id: string,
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
    return toSpreadsheetResponseDto(entity);
  }
}
