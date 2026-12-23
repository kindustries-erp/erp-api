import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository, type EntityManager } from 'typeorm';
import { GarageItem } from '../entities/garage-item.entity';
import { CreateGarageItemDto } from '../dto/create-garage-item.dto';
import { UpdateGarageItemDto } from '../dto/update-garage-item.dto';
import {
  GARAGE_SERVICE_ITEM_TYPE,
  type GarageItemType,
} from '../helpers/garage-item-code.helper';
import { toGarageItemEntityFields } from '../helpers/garage-item.mapper';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import { GarageItemGroupService } from './garage-item-group.service';
import { GarageItemMatchService } from './garage-item-match.service';

const isOutsourcedService = (
  item: Pick<Partial<GarageItem>, 'isOutsourced' | 'itemType'>,
) => item.isOutsourced === true && item.itemType === GARAGE_SERVICE_ITEM_TYPE;

/** Ghi dữ liệu: tạo, cập nhật, xóa mềm. Việc kiểm tra tồn tại do Facade đảm nhiệm. */
@Injectable()
export class GarageItemCommandService {
  constructor(
    @InjectRepository(GarageItem)
    private readonly repo: Repository<GarageItem>,
    private readonly groups: GarageItemGroupService,
    private readonly codes: GarageItemMatchService,
  ) {}

  /** Không gửi mã thì tự sinh theo loại hàng, cùng khóa với luồng tạo mã từ chứng từ nên không trùng. */
  async create(dto: CreateGarageItemDto): Promise<GarageItem> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const { itemCode, ...fields } = toGarageItemEntityFields(dto);
    const autoCode = !dto.itemCode?.trim();
    if (autoCode && !dto.itemType)
      throw new BadRequestException('Chọn loại hàng để hệ thống tự đặt mã.');
    if (!autoCode) await this.assertCodeAvailable(itemCode);
    await this.groups.assertAccounts(fields);
    if (!autoCode) return this.repo.save(this.toNewItem(dto, fields, itemCode));
    return this.repo.manager.transaction(async (m: EntityManager) => {
      const code = await this.codes.allocateCode(
        m,
        dto.itemType as GarageItemType,
      );
      return m.save(GarageItem, this.toNewItem(dto, fields, code));
    });
  }

  private toNewItem(
    dto: CreateGarageItemDto,
    fields: Partial<GarageItem>,
    itemCode: string | undefined,
  ): GarageItem {
    return this.repo.create({
      ...fields,
      itemCode,
      isOutsourced: isOutsourcedService(fields),
      source: 'MANUAL',
      isActive: dto.isActive ?? true,
      isDeleted: false,
      extraData: dto.extraData ?? {},
    });
  }

  async update(
    entity: GarageItem,
    dto: UpdateGarageItemDto,
  ): Promise<GarageItem> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const fields = toGarageItemEntityFields(dto);
    if (fields.itemCode !== undefined && fields.itemCode !== entity.itemCode) {
      await this.assertCodeAvailable(fields.itemCode, entity.id);
    }
    await this.groups.assertAccounts(fields);
    Object.assign(entity, fields);
    // Đổi loại khỏi dịch vụ thì bỏ dấu gia công ngoài.
    if (entity.isOutsourced) entity.isOutsourced = isOutsourcedService(entity);
    if (dto.extraData !== undefined) {
      entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
    }
    return this.repo.save(entity);
  }

  softDelete(entity: GarageItem): Promise<GarageItem> {
    entity.isDeleted = true;
    return this.repo.save(entity);
  }

  /** Mã phải có ký tự hợp lệ và chưa dùng ở dòng chưa xóa nào khác. */
  private async assertCodeAvailable(
    code: string | undefined,
    exceptId?: string,
  ) {
    if (!code) throw new BadRequestException('Mã hàng không hợp lệ');
    const existing = await this.repo.findOne({
      where: {
        itemCode: code,
        isDeleted: false,
        ...(exceptId ? { id: Not(exceptId) } : {}),
      },
    });
    if (existing) throw new ConflictException(`Mã hàng ${code} đã tồn tại`);
  }
}
