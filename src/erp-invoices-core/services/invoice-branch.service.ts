import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { ErpInvoice } from '../entities/erp_invoice.entity';
import {
  normalizeBranchColumns,
  readBranchIds,
} from '../../common/utils/branch-ids.util';

export interface AssignBranchOptions {
  /** Chỉ ghi cho hóa đơn chưa có chi nhánh (dùng cho import và đồng bộ cổng thuế). */
  onlyIfUnassigned?: boolean;
}

/**
 * Gán chi nhánh cho hóa đơn, ghi cả `branch_ids` và `branch_id` trong một transaction.
 * Bút toán sổ cũ giữ nguyên chi nhánh lúc ghi.
 */
@Injectable()
export class InvoiceBranchService {
  constructor(
    @InjectRepository(ErpInvoice)
    private readonly repo: Repository<ErpInvoice>,
    private readonly dataSource: DataSource,
  ) {}

  async assign(
    ids: string[],
    branchIds: string[],
    options: AssignBranchOptions = {},
  ): Promise<{ updated: string[]; skipped: string[] }> {
    if (ids.length === 0) return { updated: [], skipped: [] };
    const target = normalizeBranchColumns({ branchIds });

    return this.dataSource.transaction(async (manager) => {
      await this.assertBranchesActive(manager, target.branchIds);

      const invoices = await manager.find(ErpInvoice, {
        where: { id: In(ids), isDeleted: false },
      });

      const updated: string[] = [];
      const skipped: string[] = [];
      for (const invoice of invoices) {
        const current = readBranchIds(invoice);
        const unchanged = sameIds(current, target.branchIds);
        const blocked = options.onlyIfUnassigned && current.length > 0;
        if (unchanged || blocked) {
          skipped.push(invoice.id);
          continue;
        }

        await manager.update(ErpInvoice, { id: invoice.id }, target);
        updated.push(invoice.id);
      }
      return { updated, skipped };
    });
  }

  /** Mọi chi nhánh được gán phải còn hoạt động (`branches_management.is_active`). */
  private async assertBranchesActive(
    manager: EntityManager,
    branchIds: string[],
  ): Promise<void> {
    if (branchIds.length === 0) return;
    const found: { id: string }[] = await manager.query(
      `SELECT id FROM branches_management WHERE id = ANY($1::uuid[]) AND is_deleted = false AND is_active = true`,
      [branchIds],
    );
    if (found.length !== branchIds.length) {
      throw new BadRequestException('Có chi nhánh không tồn tại.');
    }
  }
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}
