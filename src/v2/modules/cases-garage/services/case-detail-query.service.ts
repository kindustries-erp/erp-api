import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { branchWhere } from '@/v2/core/platform/branches';
import type { CaseCustomAttributes } from '../dto/case-config.types';
import type { CaseListItem } from '../dto/case-list.types';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import type { CaseQuoteDetail } from '../entities/case-quote-detail.type';
import { applyLineOutsource } from '../helpers/case-outsource.helper';
import { toCaseListItem } from '../helpers/case-list-item.mapper';
import { toCaseResponse } from '../helpers/case-response.mapper';
import {
  findCaseStockIssue,
  type CaseStockIssueRef,
} from '../helpers/case-stock-issue.notify';
import type { InvoiceLinesSummary } from '../helpers/case-invoice-lines.helper';
import { loadInvoiceLinesSummary } from '../helpers/case-invoice-lines.store';
import {
  type CasePayerMoneySplit,
  resolvePayerMoney,
} from '../rules/case-receivable-ledger.rules';
import { CaseConfigQueryService } from './case-config-query.service';
import { CaseListEnrichmentService } from './case-list-enrichment.service';

export type CaseDetail = CaseListItem & {
  services: ReturnType<typeof toCaseResponse>['services'];
  /** Tiền gia công ngoài trên sổ KGara không gắn được với dòng nào; phiếu nhập tay là 0. */
  unallocatedOutsourceCost: number;
  customAttributes: CaseCustomAttributes;
  /** Đầu phiếu báo giá từ KGara; null với phiếu nhập tay hoặc chưa có payload. */
  quoteDetail: CaseQuoteDetail | null;
  /** Phiếu xuất kho sinh từ phiếu dịch vụ; null khi chưa có hoặc tính năng trừ kho chưa bật. */
  stockIssue: CaseStockIssueRef | null;
  /** Tổng dòng xuất hóa đơn so với tổng phiếu (chế độ tắt: `enabled=false`, `matched=true`). */
  invoiceLinesSummary: InvoiceLinesSummary;
  /** Tiền từng bên theo sổ công nợ, dùng cho bản in; null khi phiếu chưa có khoản nợ hoặc sổ lệch. */
  payerCollection: CasePayerMoneySplit | null;
};

/**
 * Chi tiết một vụ việc (kèm dòng hạng mục). Luôn kiểm chi nhánh: vụ việc của chi nhánh khác coi như
 * không tồn tại. Vụ việc đã xóa mềm (v2 hoặc phía KGara) không trả ra.
 */
@Injectable()
export class CaseDetailQueryService {
  constructor(
    @InjectRepository(CaseGarage)
    private readonly cases: Repository<CaseGarage>,
    private readonly enrichment: CaseListEnrichmentService,
    private readonly config: CaseConfigQueryService,
    private readonly moduleRef?: ModuleRef,
  ) {}

  findById(branchId: string | undefined, id: string): Promise<CaseDetail> {
    return this.load(branchId, { id });
  }

  /** Số phiếu chỉ unique theo tài khoản garage: trùng giữa hai tài khoản thì báo lỗi, không đoán. */
  async findByCode(
    branchId: string | undefined,
    code: string,
  ): Promise<CaseDetail> {
    const matches = await this.cases.count({
      where: this.activeWhere(branchId, { caseCode: code }),
    });
    if (matches > 1) {
      throw new ConflictException('Số phiếu trùng ở nhiều tài khoản garage.');
    }
    return this.load(branchId, { caseCode: code });
  }

  private activeWhere(
    branchId: string | undefined,
    key: Partial<CaseGarage>,
  ): FindOptionsWhere<CaseGarage> {
    return {
      ...key,
      ...branchWhere(branchId),
      isDeleted: false,
      externalDeletedAt: IsNull(),
    } as FindOptionsWhere<CaseGarage>;
  }

  private async load(
    branchId: string | undefined,
    key: Partial<CaseGarage>,
  ): Promise<CaseDetail> {
    const row = await this.cases.findOne({
      where: this.activeWhere(branchId, key),
      relations: ['services'],
    });
    if (!row) throw new NotFoundException('Không tìm thấy vụ việc.');
    const [
      sums,
      links,
      cats,
      ojInvoicedIds,
      branches,
      customAttributes,
      vouchers,
      stockIssue,
      invoiceLinesSummary,
      journalItems,
    ] = await Promise.all([
      this.enrichment.settlementSums([row.id]),
      this.enrichment.linkCounts([row.id]),
      this.enrichment.categoryRefs([row.categoryId]),
      this.enrichment.ojInvoicedCaseIds([row]),
      this.enrichment.branchNames([row.branchId]),
      this.config.customAttributes(row.id),
      this.enrichment.voucherRows([row.id]),
      findCaseStockIssue(this.moduleRef, row.id),
      loadInvoiceLinesSummary(this.cases.manager, row),
      row.origin === CaseOrigin.KGARA_SYNC
        ? this.enrichment.journalItems(row.id)
        : null,
    ]);
    const settlement = sums.get(row.id);
    const item = toCaseListItem(row, {
      settlement,
      links: links.get(row.id),
      category: row.categoryId ? (cats.get(row.categoryId) ?? null) : null,
      ojInvoicedIds,
      branchName: row.branchId ? branches.get(row.branchId) : null,
      vouchers: vouchers.get(row.id),
    });
    return {
      ...item,
      ...applyLineOutsource(
        toCaseResponse(row).services ?? [],
        row.origin,
        journalItems,
      ),
      customAttributes,
      quoteDetail: row.quoteDetail ?? null,
      stockIssue,
      invoiceLinesSummary,
      payerCollection: resolvePayerMoney(
        item.totalAmountWithTax,
        settlement?.receipts ?? 0,
        settlement?.ledger,
      ),
    };
  }
}
