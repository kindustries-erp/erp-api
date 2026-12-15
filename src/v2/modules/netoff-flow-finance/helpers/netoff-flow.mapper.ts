import {
  rankInvoiceSuggestions,
  scoreInvoiceSuggestion,
  type SuggestionCandidate,
  type SuggestionVoucher,
} from '@/v2/core/cashflow-links-flow-core';
import type { NetoffOutcome } from '@/v2/core/netoff-flow-core';

import type {
  NetoffAllocationDto,
  NetoffSourceSuggestionDto,
  NetoffSuggestionDto,
} from '../dto/netoff-response.dto';
import type {
  NetoffSourceCandidateRow,
  NetoffTargetInvoice,
} from '../services/netoff-target-query.service';

export interface NetoffInvoiceInfoRow {
  code: string | null;
  invoice_no: string | null;
  issue_date: string | null;
  total_amount: number | string | null;
  partner_name: string | null;
  remaining: number | string | null;
}

export interface NetoffAllocationRow extends NetoffInvoiceInfoRow {
  id: string;
  target_type: string;
  target_id: string;
  amount: number | string;
  origin: string;
  note: string | null;
  created_at: Date | string;
}

export interface NetoffCandidateRow extends NetoffInvoiceInfoRow {
  id: string;
  partner_id: string | null;
  cash_direction: 'IN' | 'OUT';
}

export function toNetoffAllocationDto(
  row: NetoffAllocationRow,
): NetoffAllocationDto {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    code: row.code || row.target_id,
    issueDate: row.issue_date,
    partnerName: row.partner_name,
    totalAmount: Number(row.total_amount ?? 0),
    invoiceRemaining: Number(row.remaining ?? 0),
    amount: Number(row.amount),
    origin: row.origin,
    note: row.note,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** Kết quả lệnh cấn trừ trả cho client: bỏ khóa idempotent và trường nội bộ. */
export function toNetoffOutcomeResponse(outcome: NetoffOutcome) {
  return {
    created: outcome.created.map((r) => ({
      id: r.id,
      sourceId: r.sourceId,
      targetType: r.targetType,
      targetId: r.targetId,
      amount: r.amount,
    })),
    reversedIds: outcome.reversedIds,
    replayed: outcome.replayed,
    legacySynced: outcome.legacySynced,
    errors: outcome.errors,
    sources: outcome.sources,
    targets: outcome.targets,
  };
}

/**
 * Xếp hạng hóa đơn để cấn: so tiền còn lại hai bên. Đang tìm theo từ khóa thì giữ cả dòng
 * không có dấu hiệu (điểm 0, xếp sau).
 */
export function toNetoffSuggestions(
  voucher: SuggestionVoucher,
  rows: NetoffCandidateRow[],
  options: { searching: boolean; limit: number },
): NetoffSuggestionDto[] {
  const candidates: SuggestionCandidate[] = rows.map((r) => ({
    id: r.id,
    code: r.code || r.id,
    invoiceNo: r.invoice_no,
    direction: r.cash_direction,
    amount: Number(r.remaining ?? 0),
    issueDate: r.issue_date,
    partnerId: r.partner_id,
    blockedReason: null,
  }));
  const scored = rankInvoiceSuggestions(voucher, candidates, candidates.length);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ranked = scored.map((s) => s.candidate.id);
  const rest = options.searching
    ? rows.map((r) => r.id).filter((id) => !ranked.includes(id))
    : [];
  return [...ranked, ...rest].slice(0, options.limit).map((id) => {
    const row = byId.get(id)!;
    const match = scored.find((s) => s.candidate.id === id);
    return {
      invoiceId: id,
      code: row.code || id,
      issueDate: row.issue_date,
      partnerName: row.partner_name,
      totalAmount: Number(row.total_amount ?? 0),
      remaining: Number(row.remaining ?? 0),
      score: match?.score ?? 0,
      grade: match?.grade ?? null,
      reasons: match?.reasons ?? [],
    };
  });
}

/**
 * Gợi ý dòng tiền cho một hóa đơn, chấm bằng cùng bộ điểm với chiều dòng tiền → hóa đơn (tiền so
 * theo số còn lại của hai bên). Không tìm thì bỏ dòng không có dấu hiệu.
 */
export function toNetoffSourceSuggestions(
  invoice: NetoffTargetInvoice,
  rows: NetoffSourceCandidateRow[],
  options: { searching: boolean; limit: number },
): NetoffSourceSuggestionDto[] {
  return rows
    .map((row) => {
      const match = scoreInvoiceSuggestion(
        {
          id: row.id,
          voucherCode: row.code,
          direction: invoice.direction,
          amount: Number(row.remaining),
          transDate: row.trans_date,
          partnerId: row.partner_id,
          branchIds: [],
          description: row.description,
        },
        {
          id: invoice.id,
          code: invoice.code,
          invoiceNo: invoice.invoiceNo,
          direction: invoice.direction,
          amount: invoice.remaining,
          issueDate: invoice.issueDate,
          partnerId: invoice.partnerId,
          blockedReason: null,
        },
      );
      return {
        sourceId: row.id,
        sourceType: row.source_type,
        code: row.code,
        transDate: row.trans_date,
        description: row.label,
        partnerName: row.partner_name,
        amount: Number(row.amount),
        remaining: Number(row.remaining),
        score: match?.score ?? 0,
        reasons: match?.reasons ?? [],
      };
    })
    .filter((item) => options.searching || item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, options.limit);
}
