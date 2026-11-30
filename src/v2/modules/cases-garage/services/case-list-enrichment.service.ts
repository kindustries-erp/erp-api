import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import type { CaseCategoryRef } from '../helpers/case-list-item.mapper';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';

/** Số liệu phụ của một trang vụ việc: tổng cấn trừ (RECEIPT/PAYMENT) và hóa đơn liên kết, mỗi loại một truy vấn gộp. */
@Injectable()
export class CaseListEnrichmentService {
  constructor(
    private readonly legacy: LegacyCaseReader,
    @InjectRepository(ErpModuleCategory)
    private readonly categories: Repository<ErpModuleCategory>,
  ) {}

  /** Danh mục phân loại theo id (v2 không khai báo quan hệ chéo module). */
  async categoryRefs(
    ids: Array<string | null>,
  ): Promise<Map<string, CaseCategoryRef>> {
    const uniq = [...new Set(ids.filter((i): i is string => !!i))];
    const map = new Map<string, CaseCategoryRef>();
    if (!uniq.length) return map;
    const rows = await this.categories
      .createQueryBuilder('k')
      .select('k.id', 'id')
      .addSelect('k.code', 'code')
      .addSelect('k.name', 'name')
      .where('k.id IN (:...ids)', { ids: uniq })
      .getRawMany<{ id: string; code: string | null; name: string | null }>();
    for (const c of rows) {
      map.set(c.id, { id: c.id, code: c.code ?? null, name: c.name ?? null });
    }
    return map;
  }

  /** Tên chi nhánh ERP theo id, kể cả chi nhánh đã xóa mềm (phiếu cũ vẫn hiện tên). */
  async branchNames(ids: Array<string | null>): Promise<Map<string, string>> {
    const uniq = [...new Set(ids.filter((i): i is string => !!i))];
    if (!uniq.length) return new Map();
    const rows = await this.categories.manager.find(BranchManagement, {
      select: { id: true, name: true },
      where: { id: In(uniq) },
    });
    return new Map(rows.map((b) => [b.id, b.name]));
  }

  settlementSums(ids: string[]) {
    return this.legacy.settlementSums(ids);
  }

  ojInvoicedCaseIds(
    rows: Parameters<LegacyCaseReader['ojInvoicedCaseIds']>[0],
  ) {
    return this.legacy.ojInvoicedCaseIds(rows);
  }

  linkCounts(ids: string[]) {
    return this.legacy.linkCounts(ids);
  }
}
