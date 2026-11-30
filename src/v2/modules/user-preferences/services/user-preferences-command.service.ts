import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CoreUserPreference } from '@/users/entities/core-user-preference.entity';
import type { UpdateUserPreferencesDto } from '../dto/update-user-preferences.dto';
import { mergeUiConfigs } from '../helpers/user-preferences.mapper';
import { UserPreferencesQueryService } from './user-preferences-query.service';

/** Cập nhật tùy chọn cá nhân (theme, language, uiConfigs) của user hiện tại. */
@Injectable()
export class UserPreferencesCommandService {
  constructor(
    @InjectRepository(CoreUserPreference)
    private readonly repo: Repository<CoreUserPreference>,
    private readonly query: UserPreferencesQueryService,
  ) {}

  async updateForUser(
    userId: string,
    dto: UpdateUserPreferencesDto,
  ): Promise<CoreUserPreference> {
    const pref = await this.query.getOrCreateForUser(userId);

    if (dto.theme !== undefined) {
      pref.theme = dto.theme;
    }
    if (dto.language !== undefined) {
      pref.language = dto.language;
    }
    if (dto.uiConfigs !== undefined) {
      pref.uiConfigs = mergeUiConfigs(
        pref.uiConfigs as Record<string, unknown> | undefined,
        dto.uiConfigs,
      );
    }

    return this.repo.save(pref);
  }
}
