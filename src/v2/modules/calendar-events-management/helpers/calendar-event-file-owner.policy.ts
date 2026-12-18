import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';
import { CalendarEvent } from '../entities/calendar-event.entity';

/**
 * Policy đăng ký owner `CALENDAR_EVENT` cho hạ tầng `file-attachments-core`.
 * Chỉ cho phép thao tác tệp khi sự kiện còn tồn tại (`isDeleted = false`).
 */
@Injectable()
export class CalendarEventFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.CALENDAR_EVENT;

  constructor(
    @InjectRepository(CalendarEvent)
    private readonly events: Repository<CalendarEvent>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.KHAC, FileCategory.HOP_DONG];
  }

  async assertExists(ownerId: string): Promise<void> {
    const found = await this.events.exists({
      where: { id: ownerId, isDeleted: false },
    });
    if (!found) {
      throw new NotFoundException('Không tìm thấy sự kiện lịch');
    }
  }

  async assertCanModify(): Promise<void> {
    // Quyền sửa/xóa được kiểm soát tại controller qua CoreRbacGuard.
  }
}
