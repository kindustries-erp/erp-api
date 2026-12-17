import type { EntityManager, Repository } from 'typeorm';
import type { BaseCompanyProfileEntity } from '../entities/base-company-profile.entity';

/**
 * Logic đọc singleton hồ sơ công ty dùng chung cho các module kế thừa.
 */
export abstract class AbstractCompanyProfileQueryService<
  TEntity extends BaseCompanyProfileEntity,
> {
  protected constructor(protected readonly repository: Repository<TEntity>) {}

  async getOrCreateSingleton(manager?: EntityManager): Promise<TEntity> {
    const repo = manager
      ? manager.getRepository(this.repository.target)
      : this.repository;

    const existing = await repo.findOne({
      where: { isDeleted: false } as never,
      order: { createdAt: 'ASC' } as never,
    });
    if (existing) return existing;

    const created = repo.create({
      companyName: 'Your Company Name',
      shortName: null,
      extraData: {},
      isDeleted: false,
    } as never) as unknown as TEntity;
    return repo.save(created);
  }
}
