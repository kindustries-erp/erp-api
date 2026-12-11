import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';

import { toInvoiceLinkTarget } from '../adapters/finance-invoice-link.adapter';
import {
  ManagementVoucherLinkAdapter,
  type ManagementLinkVoucher,
} from '../adapters/management-voucher-link.adapter';
import {
  rankInvoiceSuggestions,
  type SuggestionCandidate,
} from '../helpers/cashflow-invoice-link-scorer.helper';
import { INVOICE_SUGGESTION_CANDIDATES_SQL } from '../helpers/finance-invoice-link.sql';

export const DEFAULT_SUGGESTION_LIMIT = 10;

/** Một gợi ý hóa đơn cho dòng tiền (response). */
export interface InvoiceSuggestionItem {
  invoiceId: string;
  code: string;
  invoiceNo: string | null;
  issueDate: string | null;
  amount: number;
  partnerId: string | null;
  score: number;
  grade: string;
  reasons: string[];
  amountDiff: number;
  dayGap: number | null;
}

/**
 * Gợi ý hóa đơn có thể liên quan tới một dòng tiền: SQL lọc ứng viên (đúng chiều, còn hiệu lực,
 * chưa link/cấn trừ), scorer thuần xếp hạng. Chỉ đọc.
 */
@Injectable()
export class CashflowLinkSuggestionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly vouchers: ManagementVoucherLinkAdapter,
  ) {}

  async voucherOrThrow(
    voucherId: string,
    branchId: string | null,
  ): Promise<ManagementLinkVoucher> {
    const [voucher] = await this.vouchers.readVouchers(
      this.dataSource.manager,
      [voucherId],
      branchId,
    );
    if (!voucher) throw new NotFoundException('Không tìm thấy dòng tiền');
    return voucher;
  }

  async suggest(
    voucher: ManagementLinkVoucher,
    limit = DEFAULT_SUGGESTION_LIMIT,
  ) {
    const rows = (await this.dataSource.query(
      INVOICE_SUGGESTION_CANDIDATES_SQL,
      [
        voucher.direction,
        voucher.transDate,
        voucher.partnerId,
        voucher.amount,
        voucher.id,
        voucher.description,
      ],
    )) as (Parameters<typeof toInvoiceLinkTarget>[0] & {
      invoice_no: string | null;
    })[];
    const candidates: SuggestionCandidate[] = rows.map((r) => ({
      ...toInvoiceLinkTarget(r),
      invoiceNo: r.invoice_no,
    }));
    const items: InvoiceSuggestionItem[] = rankInvoiceSuggestions(
      voucher,
      candidates,
      limit,
    ).map((s) => ({
      invoiceId: s.candidate.id,
      code: s.candidate.code,
      invoiceNo: s.candidate.invoiceNo,
      issueDate: s.candidate.issueDate,
      amount: s.candidate.amount,
      partnerId: s.candidate.partnerId,
      score: s.score,
      grade: s.grade,
      reasons: s.reasons,
      amountDiff: s.amountDiff,
      dayGap: s.dayGap,
    }));
    return {
      items,
      pagination: buildPagination(1, limit, items.length),
      extraData: { voucherId: voucher.id, candidateCount: candidates.length },
    };
  }
}
