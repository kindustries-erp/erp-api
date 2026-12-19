import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { branchWhere } from '@/v2/core/platform/branches';
import type { CashflowVoucherAllocationRow } from '../dto/cashflow-voucher-garage.types';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import {
  toVoucherAllocationRow,
  VOUCHER_ALLOCATIONS_SQL,
  type VoucherAllocationSqlRow,
} from '../helpers/voucher-allocations.sql';

/** Phiếu này đã trừ vào khoản nợ nào. Phiếu khác chi nhánh coi như không tồn tại. */
@Injectable()
export class CashflowVoucherGarageAllocationService {
  constructor(
    @InjectRepository(CashflowVoucherGarage)
    private readonly vouchers: Repository<CashflowVoucherGarage>,
  ) {}

  async findByVoucher(
    branchId: string | undefined,
    id: string,
  ): Promise<CashflowVoucherAllocationRow[]> {
    const exists = await this.vouchers.exists({
      where: { id, ...branchWhere(branchId), isDeleted: false },
    });
    if (!exists) throw new NotFoundException('Không có phiếu thu chi');
    const rows: VoucherAllocationSqlRow[] = await this.vouchers.query(
      VOUCHER_ALLOCATIONS_SQL,
      [id],
    );
    return rows.map(toVoucherAllocationRow);
  }
}
