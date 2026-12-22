import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BusinessPartner } from '../entities/business-partner.entity';
import { CreateBusinessPartnerDto } from '../dto/create-business-partner.dto';
import { UpdateBusinessPartnerDto } from '../dto/update-business-partner.dto';
import { toBusinessPartnerEntityFields } from '../helpers/business-partner.mapper';
import {
  assertValidExtraData,
  mergeExtraData,
} from '../../../platform/base/helpers/extra-data.util';

/** Ghi dữ liệu: kiểm tra trùng mã, tạo, cập nhật, xóa mềm. Việc kiểm tra tồn tại theo id do Facade đảm nhiệm. */
@Injectable()
export class BusinessPartnerCommandService {
  constructor(
    @InjectRepository(BusinessPartner)
    private readonly repo: Repository<BusinessPartner>,
  ) {}

  /** Mã so khớp không phân biệt hoa thường, bỏ qua bản ghi đã xóa mềm và bản ghi `excludeId` (khi sửa). */
  async assertCodeAvailable(code: string, excludeId?: string): Promise<void> {
    const qb = this.repo
      .createQueryBuilder('e')
      .where('LOWER(e.code) = LOWER(:code)', { code })
      .andWhere('e.isDeleted = :isDeleted', { isDeleted: false });
    if (excludeId) qb.andWhere('e.id != :excludeId', { excludeId });

    if (await qb.getOne()) {
      throw new BadRequestException(
        `Mã đối tác "${code}" đã tồn tại trên hệ thống`,
      );
    }
  }

  /** MST là khóa gom đối tác từ hóa đơn: một MST chỉ thuộc một đối tác chưa xóa mềm. */
  async assertTaxCodeAvailable(
    taxCode: string,
    excludeId?: string,
  ): Promise<void> {
    const qb = this.repo
      .createQueryBuilder('e')
      .where('e.taxCode = :taxCode', { taxCode })
      .andWhere('e.isDeleted = :isDeleted', { isDeleted: false });
    if (excludeId) qb.andWhere('e.id != :excludeId', { excludeId });

    const owner = await qb.getOne();
    if (owner) {
      throw new BadRequestException(
        `MST "${taxCode}" đã thuộc đối tác "${owner.code}"`,
      );
    }
  }

  async create(dto: CreateBusinessPartnerDto): Promise<BusinessPartner> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const entity = this.repo.create({
      ...toBusinessPartnerEntityFields(dto),
      isDeleted: false,
      extraData: dto.extraData ?? {},
    });
    return this.repo.save(entity);
  }

  async update(
    entity: BusinessPartner,
    dto: UpdateBusinessPartnerDto,
  ): Promise<BusinessPartner> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    Object.assign(entity, toBusinessPartnerEntityFields(dto));
    if (dto.extraData !== undefined) {
      entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
    }
    return this.repo.save(entity);
  }

  softDelete(entity: BusinessPartner): Promise<BusinessPartner> {
    entity.isDeleted = true;
    return this.repo.save(entity);
  }
}
