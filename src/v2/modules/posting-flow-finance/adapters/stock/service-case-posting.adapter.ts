import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { parseCaseStockIssueFrom } from '@/v2/modules/inventory-movements-garage-issues/helpers/case-stock-issue.planner';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { ACTIVE_CASE_INVOICE_SQL } from '../../helpers/case-out-invoice.sql';
import { PostingLineBag } from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
  vnDate,
} from './stock-document-posting.base';
import { partnerOfGarageCaseSql } from '../../helpers/posting-partner.sql';

export interface ServiceCaseHeaderRow extends StockDocumentHeaderRow {
  receivable: string | number;
}

/** Doanh thu cung cấp dịch vụ; hệ thống tài khoản không mở chi tiết thì dùng 511. */
const REVENUE_CODES = ['5113', '511'];

/** Phiếu hoàn thành không có hóa đơn bán: toàn bộ phải thu là doanh thu, không tách thuế, cờ hóa đơn 0. */
export function toServiceCaseSource(
  header: ServiceCaseHeaderRow,
  receivableId: string,
  revenueId: string | null,
): PostingSource | null {
  const bag = new PostingLineBag();
  bag.add('DEBIT', receivableId, header.receivable, 0);
  bag.addTemp('CREDIT', header.receivable, 0);
  const source = toStockSource(
    'SERVICE_CASE',
    'OUT',
    header,
    bag,
    'Doanh thu phiếu dịch vụ không hóa đơn',
  );
  return (
    source && {
      ...source,
      lines: source.lines?.map((line) =>
        line.side === 'CREDIT' ? { ...line, accountId: revenueId } : line,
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
    return `
    SELECT c.id, c.case_code AS document_no,
           ${vnDate('coalesce(c.completed_at, c.delivered_at, c.updated_at)')} AS entry_date,
           c.customer_name AS partner_name, c.branch_id,
           ${partnerOfGarageCaseSql('c')} AS partner_id,
           coalesce(c.customer_receivable_amount + coalesce(c.insurer_receivable_amount, 0),
                    c.insurer_receivable_amount, c.total_amount_with_tax, 0) AS receivable
      FROM cases_garage c
     WHERE c.is_deleted = false AND c.external_deleted_at IS NULL
       AND c.status = 'COMPLETED'
       AND c.created_at >= '${this.from!.toISOString()}'::timestamptz
       AND NOT ${ACTIVE_CASE_INVOICE_SQL}`;
  }

  protected async build(
    manager: EntityManager,
    headers: ServiceCaseHeaderRow[],
  ): Promise<(PostingSource | null)[]> {
    const { receivableId } = await this.rules.defaults(manager);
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
    return headers.map((h) => toServiceCaseSource(h, receivableId, revenueId));
  }
}
