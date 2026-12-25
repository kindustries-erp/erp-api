import type { DataSource, EntityManager, Repository } from 'typeorm';
import {
  assertValidExtraData,
  mergeExtraData,
} from '../../../platform/base/helpers/extra-data.util';
import type { BaseUpdateCompanyProfileDto } from '../dto/base-update-company-profile.dto';
import type { BaseCompanyProfileEntity } from '../entities/base-company-profile.entity';
import { toCompanyProfileUpdateFields } from '../helpers/company-profile-mapper.helper';
import type { AbstractCompanyProfileQueryService } from './abstract-company-profile-query.service';

/**
 * Logic cập nhật singleton hồ sơ công ty trong transaction, chuẩn hóa `extraData`.
 */
export abstract class AbstractCompanyProfileCommandService<
  TEntity extends BaseCompanyProfileEntity,
> {
  protected constructor(
    protected readonly dataSource: DataSource,
    protected readonly repository: Repository<TEntity>,
    protected readonly queryService: AbstractCompanyProfileQueryService<TEntity>,
  ) {}

  async updateSingleton(dto: BaseUpdateCompanyProfileDto): Promise<TEntity> {
    if (dto.extraData !== undefined) {
      assertValidExtraData(dto.extraData);
    }

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(this.repository.target);
      const profile = await this.queryService.getOrCreateSingleton(manager);

      await this.beforeUpdate(manager, profile, dto);
      const updates = toCompanyProfileUpdateFields(dto);
      Object.assign(profile, updates);
      this.applyUpdates(profile, dto);

      if (dto.extraData !== undefined) {
        profile.extraData = mergeExtraData(profile.extraData, dto.extraData);
      }

      const saved = await repo.save(profile);
      await this.afterSave(manager, saved);
      return saved;
    });
  }

  /** Hook cho module con kiểm tra dữ liệu gửi lên so với bản đang lưu; ném lỗi thì không lưu gì. */
  protected async beforeUpdate(
    _manager: EntityManager,
    _current: TEntity,
    _dto: BaseUpdateCompanyProfileDto,
  ): Promise<void> {}

  /** Hook cho module con gán thêm các trường riêng của nó trước khi lưu. */
  protected applyUpdates(
    _profile: TEntity,
    _dto: BaseUpdateCompanyProfileDto,
  ): void {}

  /** Hook cho module con đồng bộ bổ sung trong cùng transaction (vd mirror legacy). */
  protected async afterSave(
    _manager: EntityManager,
    _saved: TEntity,
  ): Promise<void> {}
}
