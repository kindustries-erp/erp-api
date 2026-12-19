import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Not, Repository } from 'typeorm';

import {
  GdtDirection,
  resolveInInvoiceBranchCode,
  resolveOutInvoiceBranchCode,
} from '@/v2/core/engines/einvoice-gdt';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';

export interface BranchResolveInput {
  direction: GdtDirection | string;
  settlementOrder?: string | null;
  sellerTaxCode?: string | null;
  buyerTaxCode?: string | null;
}

/**
 * Chọn chi nhánh cho hóa đơn lấy từ Cổng (cùng quy tắc bản V1):
 * - OUT: theo số lệnh quyết toán và MST người mua.
 * - IN: theo MST hai bên; không ra mã thì lấy chi nhánh của hóa đơn IN gần nhất cùng người bán.
 */
@Injectable()
export class EinvoiceBranchResolver {
  private readonly logger = new Logger(EinvoiceBranchResolver.name);
  private readonly idByCode = new Map<string, string>();
  private loaded = false;

  constructor(
    @InjectRepository(BranchManagement)
    private readonly branchRepo: Repository<BranchManagement>,
  ) {}

  /** Nạp lại mã → id của chi nhánh đang hoạt động (đầu mỗi lượt đồng bộ). */
  async preload(): Promise<void> {
    try {
      const branches = await this.branchRepo.find({
        where: { isActive: true },
        select: ['id', 'code'],
      });
      this.idByCode.clear();
      for (const branch of branches) {
        if (branch.code) this.idByCode.set(branch.code.trim(), branch.id);
      }
      this.loaded = true;
    } catch (err) {
      this.logger.error(
        `Không nạp được danh sách chi nhánh: ${(err as Error).message}`,
      );
    }
  }

  private async idForCode(
    code: string | null | undefined,
  ): Promise<string | null> {
    if (!code) return null;
    if (!this.loaded) await this.preload();
    const cached = this.idByCode.get(code);
    if (cached) return cached;
    const branch = await this.branchRepo.findOne({
      where: { code, isActive: true },
      select: ['id'],
    });
    if (branch) this.idByCode.set(code, branch.id);
    return branch?.id ?? null;
  }

  async resolve(
    input: BranchResolveInput,
    manager: EntityManager,
  ): Promise<string | null> {
    if (input.direction === 'OUT') {
      return this.idForCode(
        resolveOutInvoiceBranchCode(input.settlementOrder, input.buyerTaxCode),
      );
    }
    const byCode = await this.idForCode(
      resolveInInvoiceBranchCode(input.sellerTaxCode, input.buyerTaxCode),
    );
    if (byCode) return byCode;
    if (!input.sellerTaxCode) return null;
    const prior = await manager.getRepository(FinanceInvoice).findOne({
      where: {
        direction: 'IN',
        sellerTaxCode: input.sellerTaxCode,
        branchId: Not(IsNull()),
        isDeleted: false,
      },
      order: { createdAt: 'DESC' },
      select: ['id', 'branchId'],
    });
    return prior?.branchId ?? null;
  }
}
