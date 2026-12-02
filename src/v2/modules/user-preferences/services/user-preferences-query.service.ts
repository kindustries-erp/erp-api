import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { UserPreference } from '@/v2/modules/user-preferences/entities/user-preference.entity';

/** Đọc hoặc khởi tạo bản ghi tùy chọn cá nhân của user hiện tại. */
@Injectable()
export class UserPreferencesQueryService {
  constructor(
    @InjectRepository(UserPreference)
    private readonly repo: Repository<UserPreference>,
  ) {}

  async getOrCreateForUser(userId: string): Promise<UserPreference> {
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
