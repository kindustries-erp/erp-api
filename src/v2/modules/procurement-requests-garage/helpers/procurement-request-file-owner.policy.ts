import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';
import { PURCHASE_REQUEST_STATUS } from '@/v2/core/data/procurement-requests/contracts/procurement-requests.contract';
import { GarageProcurementRequest } from '../entities/procurement-request.entity';

/** Số tệp còn hiệu lực tối đa trên một đề nghị mua garage. */
export const GARAGE_PR_MAX_FILES = 5;

/** Đề nghị ở các trạng thái này không thêm hay xóa tệp. */
const LOCKED_STATUSES: readonly string[] = [
  PURCHASE_REQUEST_STATUS.CANCELLED,
  PURCHASE_REQUEST_STATUS.CLOSED,
];

/**
 * Owner `GARAGE_PROCUREMENT_REQUEST`: đề nghị phải còn (chưa xóa mềm); đề nghị đã hủy hoặc
 * đã đóng không thêm hay xóa tệp; tối đa {@link GARAGE_PR_MAX_FILES} tệp mỗi đề nghị.
 */
@Injectable()
export class GarageProcurementRequestFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.GARAGE_PROCUREMENT_REQUEST;

  constructor(
    @InjectRepository(GarageProcurementRequest)
    private readonly requests: Repository<GarageProcurementRequest>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [
      FileCategory.HOA_DON,
      FileCategory.BANG_KE,
      FileCategory.HOP_DONG,
      FileCategory.KHAC,
    ];
  }

  maxFilesPerOwner(): number {
    return GARAGE_PR_MAX_FILES;
  }

  async assertExists(ownerId: string): Promise<void> {
    const found = await this.requests.exists({
      where: { id: ownerId, isDeleted: false },
    });
    if (!found) throw new NotFoundException('Không tìm thấy đề nghị mua');
  }

  async assertCanModify(ownerId: string): Promise<void> {
    const row = await this.requests.findOne({
      where: { id: ownerId, isDeleted: false },
      select: { id: true, status: true },
    });
    if (!row) throw new NotFoundException('Không tìm thấy đề nghị mua');
    if (LOCKED_STATUSES.includes(row.status)) {
      throw new BadRequestException(
        'Đề nghị đã hủy hoặc đã đóng, không sửa được tệp đính kèm',
      );
    }
  }
}
