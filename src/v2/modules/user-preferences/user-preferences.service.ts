import { Injectable } from '@nestjs/common';
import type { UpdateUserPreferencesDto } from './dto/update-user-preferences.dto';
import type { UserPreferencesResponseDto } from './dto/user-preferences-response.dto';
import { toUserPreferencesResponse } from './helpers/user-preferences.mapper';
import { UserPreferencesCommandService } from './services/user-preferences-command.service';
import { UserPreferencesQueryService } from './services/user-preferences-query.service';

/** Facade HTTP: điều phối query/command và map sang response DTO */
@Injectable()
export class UserPreferencesService {
  constructor(
    private readonly query: UserPreferencesQueryService,
    private readonly command: UserPreferencesCommandService,
  ) {}

  async getForUser(userId: string): Promise<UserPreferencesResponseDto> {
    const entity = await this.query.getOrCreateForUser(userId);
    return toUserPreferencesResponse(entity);
  }

  async updateForUser(
    userId: string,
    dto: UpdateUserPreferencesDto,
  ): Promise<UserPreferencesResponseDto> {
    const entity = await this.command.updateForUser(userId, dto);
    return toUserPreferencesResponse(entity);
  }
}
