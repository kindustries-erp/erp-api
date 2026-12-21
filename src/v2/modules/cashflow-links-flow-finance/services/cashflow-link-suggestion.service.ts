import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';

import { toInvoiceLinkTarget } from '../adapters/finance-invoice-link.adapter';
import {
  ManagementVoucherLinkAdapter,
  type ManagementLinkVoucher,
} from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import {
  rankInvoiceSuggestions,
  type SuggestionCandidate,
} from '@/v2/core/flows/cashflow-links';
import { invoiceSearchTerms } from '@/v2/core/data/invoices/helpers/invoice-search.sql';
import {
  INVOICE_LINK_SEARCH_SQL,
  INVOICE_SUGGESTION_CANDIDATES_SQL,
} from '../helpers/finance-invoice-link.sql';

export const DEFAULT_SUGGESTION_LIMIT = 10;
export const SEARCH_RESULT_LIMIT = 20;

type InvoiceCandidateRow = Parameters<typeof toInvoiceLinkTarget>[0] & {
  invoice_no: string | null;
  partner_name: string | null;
};

/** Một gợi ý hóa đơn cho dòng tiền (response). */
export interface InvoiceSuggestionItem {
  invoiceId: string;
  code: string;
  invoiceNo: string | null;
  issueDate: string | null;
  amount: number;
  partnerId: string | null;
  partnerName: string | null;
  /** Chiều của hóa đơn: OUT bán ra, IN mua vào. */
  invoiceDirection: 'IN' | 'OUT';
  score: number;
  grade: string;
  reasons: string[];
  amountDiff: number;
  dayGap: number | null;
}

/** Gợi ý giữ thứ tự xếp hạng; kết quả tìm giữ thứ tự SQL và gắn điểm nếu có dấu hiệu khớp. */
function toSuggestionItems(
  voucher: ManagementLinkVoucher,
  rows: InvoiceCandidateRow[],
  options: { searching: boolean; limit: number },
): InvoiceSuggestionItem[] {
  const candidates: SuggestionCandidate[] = rows.map((r) => ({
    ...toInvoiceLinkTarget(r),
    invoiceNo: r.invoice_no,
  }));
  const ranked = rankInvoiceSuggestions(voucher, candidates, candidates.length);
  const matches = new Map(ranked.map((s) => [s.candidate.id, s]));
  const ids = options.searching
    ? candidates.filter((c) => !c.blockedReason).map((c) => c.id)
    : ranked.map((s) => s.candidate.id);
  return ids.slice(0, options.limit).map((id) => {
    const at = candidates.findIndex((c) => c.id === id);
    const candidate = candidates[at];
    const row = rows[at];
    const match = matches.get(id);
    return {
      invoiceId: id,
      code: candidate.code,
      invoiceNo: candidate.invoiceNo,
      issueDate: candidate.issueDate,
      amount: candidate.amount,
      partnerId: candidate.partnerId,
      partnerName: row.partner_name ?? null,
      invoiceDirection: row.cash_direction === 'IN' ? 'OUT' : 'IN',
      score: match?.score ?? 0,
      grade: match?.grade ?? '',
      reasons: match?.reasons ?? [],
      amountDiff: match?.amountDiff ?? candidate.amount - voucher.amount,
      dayGap: match?.dayGap ?? null,
    };
  });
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

  /** Không có từ khóa thì gợi ý theo dấu hiệu; có từ khóa thì tìm trên toàn bộ hóa đơn. */
  async suggest(
    voucher: ManagementLinkVoucher,
    limit = DEFAULT_SUGGESTION_LIMIT,
    search?: string,
  ) {
    const terms = invoiceSearchTerms(search);
    const size = terms.text ? SEARCH_RESULT_LIMIT : limit;
    const rows = (await this.dataSource.query(
      terms.text ? INVOICE_LINK_SEARCH_SQL : INVOICE_SUGGESTION_CANDIDATES_SQL,
      terms.text
        ? [voucher.direction, voucher.id, terms.text, terms.amount, size]
        : [
            voucher.direction,
            voucher.transDate,
            voucher.partnerId,
            voucher.amount,
            voucher.id,
            voucher.description,
          ],
    )) as InvoiceCandidateRow[];
    const items = toSuggestionItems(voucher, rows, {
      searching: !!terms.text,
      limit: size,
    });
    return {
      items,
      pagination: buildPagination(1, size, items.length),
      extraData: { voucherId: voucher.id, candidateCount: rows.length },
    };
  }
}
