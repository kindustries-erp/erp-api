import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import type { CaseCategoryRef } from '../helpers/case-list-item.mapper';
import {
  CASE_LINE_SPLIT_ROWS_SQL,
  type CaseLineSplit,
} from '../helpers/case-line-amount.sql';
import {
  CASE_PAYABLE_SPLIT_ROWS_SQL,
  type CasePayableSplit,
} from '../legacy-source/legacy-case-payable-breakdown.sql';
import { CASE_VOUCHER_ROWS_SQL } from '../helpers/case-voucher-warning.sql';
import type { CaseVoucherRow } from '../rules/case-voucher-warning.rules';
import { EinvoiceDraftsFinanceService } from '@/v2/modules/einvoice-drafts-finance/services/einvoice-drafts-finance.service';
import {
  type EinvoiceBuyerRole,
  GARAGE_CASE_EINVOICE_DOCUMENT,
} from '../entities/case-einvoice.enums';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';

/** Số liệu phụ của một trang vụ việc: tổng cấn trừ (RECEIPT/PAYMENT) và hóa đơn liên kết, mỗi loại một truy vấn gộp. */
@Injectable()
export class CaseListEnrichmentService {
  constructor(
    private readonly legacy: LegacyCaseReader,
    @InjectRepository(ErpModuleCategory)
    private readonly categories: Repository<ErpModuleCategory>,
    private readonly einvoiceDrafts: EinvoiceDraftsFinanceService,
  ) {}

  /** Bút toán lãi gộp KGara của một vụ việc; không có thì null. */
  journalItems(id: string): Promise<unknown> {
    return this.legacy.journalItems(id);
  }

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

  /** Phiếu thu chi (chưa xóa mềm) theo id vụ việc, một truy vấn gộp; dùng cho cảnh báo phiếu thu chi. */
  async voucherRows(ids: string[]): Promise<Map<string, CaseVoucherRow[]>> {
    const map = new Map<string, CaseVoucherRow[]>();
    if (!ids.length) return map;
    const rows: (CaseVoucherRow & { caseId: string })[] =
      await this.categories.manager.query(CASE_VOUCHER_ROWS_SQL, [ids]);
    for (const { caseId, ...v } of rows) {
      map.set(caseId, [...(map.get(caseId) ?? []), v]);
    }
    return map;
  }

  /** Tiền phụ tùng/dịch vụ theo id vụ việc, một truy vấn GROUP BY cho cả trang. */
  async lineAmountSplit(ids: string[]): Promise<Map<string, CaseLineSplit>> {
    if (!ids.length) return new Map();
    const rows: Array<CaseLineSplit & { caseId: string }> =
      await this.categories.manager.query(CASE_LINE_SPLIT_ROWS_SQL, [ids]);
    return new Map(
      rows.map((r) => [
        r.caseId,
        { parts: Number(r.parts), service: Number(r.service) },
      ]),
    );
  }

  /** Tách số phải trả theo bút toán KGara của cả trang; phiếu không tách được không có trong map. */
  async payableSplit(ids: string[]): Promise<Map<string, CasePayableSplit>> {
    if (!ids.length) return new Map();
    const rows: Array<CasePayableSplit & { caseId: string }> =
      await this.categories.manager.query(CASE_PAYABLE_SPLIT_ROWS_SQL, [ids]);
    return new Map(
      rows.map((r) => [
        r.caseId,
        {
          parts: Number(r.parts),
          outsource: Number(r.outsource),
          commission: Number(r.commission),
          other: Number(r.other),
        },
      ]),
    );
  }

  /** Hóa đơn Viettel đã xuất từ ERP theo id vụ việc. */
  exportedEinvoices(ids: string[]) {
    return this.einvoiceDrafts.exportedByDocuments<EinvoiceBuyerRole>(
      GARAGE_CASE_EINVOICE_DOCUMENT,
      ids,
    );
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
