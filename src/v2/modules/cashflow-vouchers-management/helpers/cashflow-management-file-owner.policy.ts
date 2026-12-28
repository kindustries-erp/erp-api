import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';

import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';

/** Số tệp còn hiệu lực tối đa trên một dòng sao kê / sổ quỹ (bằng phiếu thu chi garage). */
export const CASHFLOW_MANAGEMENT_MAX_FILES = 3;

/** Owner `CASHFLOW_MANAGEMENT_VOUCHER`: dòng phải còn (chưa xóa), tối đa {@link CASHFLOW_MANAGEMENT_MAX_FILES} tệp. */
@Injectable()
export class CashflowManagementFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.CASHFLOW_MANAGEMENT_VOUCHER;

  constructor(
    @InjectRepository(CashflowVoucherManagement)
    private readonly vouchers: Repository<CashflowVoucherManagement>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.HOA_DON, FileCategory.KHAC];
  }

  maxFilesPerOwner(): number {
    return CASHFLOW_MANAGEMENT_MAX_FILES;
  }

  async assertExists(ownerId: string): Promise<void> {
    const found = await this.vouchers.exists({
      where: { id: ownerId, isDeleted: false },
    });
    if (!found) throw new NotFoundException('Không tìm thấy dòng tiền');
  }

  assertCanModify(ownerId: string): Promise<void> {
    return this.assertExists(ownerId);
  }
}
