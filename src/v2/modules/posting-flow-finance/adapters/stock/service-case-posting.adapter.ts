import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { parseCaseStockIssueFrom } from '@/v2/modules/inventory-movements-garage-issues/helpers/case-stock-issue.planner';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import {
  CASE_RECEIVABLE_SQL,
  caseAccruedSql,
  caseEntryDaySql,
  casePostsSql,
  completedCaseSql,
  invoiceAccrualFrom,
} from '../../helpers/pending-invoice-accrual';
import { PostingLineBag } from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
} from './stock-document-posting.base';
import { partnerOfGarageCaseSql } from '../../helpers/posting-partner.sql';

export interface ServiceCaseHeaderRow extends StockDocumentHeaderRow {
  receivable: string | number;
  /** Phiếu sẽ xuất hóa đơn: doanh thu treo ở sổ có hóa đơn cho tới khi hóa đơn bán về. */
  accrued?: boolean | null;
}

/** Doanh thu cung cấp dịch vụ; hệ thống tài khoản không mở chi tiết thì dùng 511. */
const REVENUE_CODES = ['5113', '511'];

/**
 * Phiếu hoàn thành không xuất hóa đơn: toàn bộ phải thu là doanh thu, không tách thuế, cờ hóa đơn 0.
 * Phiếu chờ xuất hóa đơn (`accrued`): Nợ 131 / Có TK treo doanh thu (3387), cờ 1; hóa đơn bán về ghi doanh thu,
 * thuế và tất toán số treo.
 */
export function toServiceCaseSource(
  header: ServiceCaseHeaderRow,
  receivableId: string,
  revenueId: string | null,
  accrualId: string | null = null,
): PostingSource | null {
  const bag = new PostingLineBag();
  const flag = header.accrued ? 1 : 0;
  const creditId = header.accrued ? accrualId : revenueId;
  bag.add('DEBIT', receivableId, header.receivable, flag);
  bag.addTemp('CREDIT', header.receivable, flag);
  const source = toStockSource(
    'SERVICE_CASE',
    'OUT',
    header,
    bag,
    header.accrued
      ? 'Doanh thu phiếu dịch vụ chờ xuất hóa đơn'
      : 'Doanh thu phiếu dịch vụ không hóa đơn',
  );
  return (
    source && {
      ...source,
      lines: source.lines?.map((line) =>
        line.side === 'CREDIT' ? { ...line, accountId: creditId } : line,
      ),
    }
  );
}

/**
 * Nguồn hạch toán phiếu dịch vụ. Cùng ngày bật với phiếu xuất kho tự động (`GARAGE_CASE_STOCK_ISSUE_FROM`,
 * theo ngày tạo phiếu) để doanh thu và giá vốn của một phiếu luôn đi cùng nhau.
 */
@Injectable()
export class ServiceCasePostingAdapter extends StockDocumentPostingBase<ServiceCaseHeaderRow> {
  readonly sourceType = 'SERVICE_CASE' as const;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  private get from(): Date | null {
    return parseCaseStockIssueFrom(process.env.GARAGE_CASE_STOCK_ISSUE_FROM);
  }

  protected enabled(): boolean {
    return this.from !== null;
  }

  protected get headerSql(): string {
    const accrualFrom = invoiceAccrualFrom();
    return `
    SELECT c.id, c.case_code AS document_no,
           ${caseEntryDaySql} AS entry_date,
           c.customer_name AS partner_name, c.branch_id,
           ${partnerOfGarageCaseSql('c')} AS partner_id,
           ${CASE_RECEIVABLE_SQL} AS receivable,
           ${caseAccruedSql(accrualFrom)} AS accrued
      FROM cases_garage c
     WHERE ${completedCaseSql(this.from!)}
       AND ${casePostsSql(accrualFrom)}`;
  }

  protected async build(
    manager: EntityManager,
    headers: ServiceCaseHeaderRow[],
  ): Promise<(PostingSource | null)[]> {
    const { receivableId, saleAccrualId } = await this.rules.defaults(manager);
    const accounts = await manager.getRepository(ChartOfAccount).find({
      select: { id: true, accountCode: true },
      where: {
        accountCode: In(REVENUE_CODES),
        isDeleted: false,
        isActive: true,
      },
    });
    const revenueId =
      REVENUE_CODES.map(
        (code) => accounts.find((a) => a.accountCode === code)?.id,
      ).find(Boolean) ?? null;
    return headers.map((h) =>
      toServiceCaseSource(h, receivableId, revenueId, saleAccrualId ?? null),
    );
  }
}
