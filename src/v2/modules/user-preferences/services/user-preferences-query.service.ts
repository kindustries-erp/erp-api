import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { CoreUserPreference } from '@/users/entities/core-user-preference.entity';

/** Đọc hoặc khởi tạo bản ghi tùy chọn cá nhân của user hiện tại. */
@Injectable()
export class UserPreferencesQueryService {
  constructor(
    @InjectRepository(CoreUserPreference)
    private readonly repo: Repository<CoreUserPreference>,
  ) {}

  async getOrCreateForUser(userId: string): Promise<CoreUserPreference> {
    const existing = await this.repo.findOne({ where: { userId } });
    if (existing) return existing;

    const draft = this.repo.create({
      userId,
      theme: 'classic',
      language: 'vi',
      tableConfigs: {},
      uiConfigs: {},
    });

    try {
      return await this.repo.save(draft);
    } catch (error) {
      const code = (error as { driverError?: { code?: string } })?.driverError
        ?.code;
      if (error instanceof QueryFailedError && code === '23505') {
        const raced = await this.repo.findOne({ where: { userId } });
        if (raced) return raced;
      }
      throw error;
    }
  }
}
