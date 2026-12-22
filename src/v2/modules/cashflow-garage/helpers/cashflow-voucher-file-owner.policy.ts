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
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';

/** Số tệp còn hiệu lực tối đa trên một phiếu thu chi garage. */
export const GARAGE_CASHFLOW_MAX_FILES = 3;

/**
 * Owner `GARAGE_CASHFLOW_VOUCHER`: phiếu phải còn (chưa xóa); phiếu đã hủy không thêm hay xóa tệp;
 * tối đa {@link GARAGE_CASHFLOW_MAX_FILES} tệp mỗi phiếu.
 */
@Injectable()
export class CashflowVoucherFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.GARAGE_CASHFLOW_VOUCHER;

  constructor(
    @InjectRepository(CashflowVoucherGarage)
    private readonly vouchers: Repository<CashflowVoucherGarage>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.HOA_DON, FileCategory.KHAC];
  }

  maxFilesPerOwner(): number {
    return GARAGE_CASHFLOW_MAX_FILES;
  }

  async assertExists(ownerId: string): Promise<void> {
    const found = await this.vouchers.exists({
      where: { id: ownerId, isDeleted: false },
    });
    if (!found) throw new NotFoundException('Không tìm thấy phiếu thu chi');
  }

  async assertCanModify(ownerId: string): Promise<void> {
    const row = await this.vouchers.findOne({
      where: { id: ownerId, isDeleted: false },
      select: { id: true, status: true },
    });
    if (!row) throw new NotFoundException('Không tìm thấy phiếu thu chi');
    if (row.status === 'CANCELLED') {
      throw new BadRequestException(
        'Phiếu đã hủy, không sửa được tệp đính kèm',
      );
    }
  }
}
