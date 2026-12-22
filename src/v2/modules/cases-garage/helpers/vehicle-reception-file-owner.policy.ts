import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';

/**
 * Owner `GARAGE_VEHICLE_RECEPTION` của module file: chỉ nhận ảnh xe (`ANH_XE`).
 * Quy tắc theo trạng thái (lần nhận chỉ sửa khi DRAFT, lần giao khi RECEIVED) do service ảnh kiểm,
 * vì phụ thuộc lần kiểm của từng ảnh, không chỉ phiếu.
 */
@Injectable()
export class VehicleReceptionFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.GARAGE_VEHICLE_RECEPTION;

  constructor(
    @InjectRepository(VehicleReceptionGarage)
    private readonly receptions: Repository<VehicleReceptionGarage>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.ANH_XE];
  }

  async assertExists(ownerId: string): Promise<void> {
    const found = await this.receptions.exists({
      where: { id: ownerId, isDeleted: false },
    });
    if (!found) throw new NotFoundException('Không tìm thấy phiếu tiếp nhận');
  }

  async assertCanModify(): Promise<void> {
    // Kiểm theo lần kiểm ở VehicleReceptionPhotoService.
  }
}
