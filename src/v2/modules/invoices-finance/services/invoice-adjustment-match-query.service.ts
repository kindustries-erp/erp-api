import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { invoiceSearchTerms } from '@/v2/core/data/invoices/helpers/invoice-search.sql';

import type {
  MatchInvoiceDto,
  MatchSuggestionDto,
  QueryMatchCandidatesDto,
  QueryMatchSuggestionsDto,
} from '../dto/invoice-adjustment-match.dto';
import { suggestMatches } from '../helpers/invoice-adjustment-match.engine';
import {
  readReference,
  toMatchInvoice,
  toOriginalInvoice,
  toPendingAdjustment,
} from '../helpers/invoice-adjustment-match.mapper';
import {
  type MatchInvoiceRow,
  type MatchInvoiceTextRow,
  ORIGINAL_CANDIDATES_SQL,
  ORIGINALS_FOR_PENDING_SQL,
  PENDING_ADJUSTMENTS_SQL,
} from '../helpers/invoice-adjustment-match.sql';

/** Gợi ý và tìm hóa đơn gốc cho hóa đơn điều chỉnh chưa ghép. Chỉ đọc. */
@Injectable()
export class InvoiceAdjustmentMatchQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async suggestions(
    query: QueryMatchSuggestionsDto,
  ): Promise<MatchSuggestionDto[]> {
    const rows = await this.dataSource.query<MatchInvoiceTextRow[]>(
      PENDING_ADJUSTMENTS_SQL,
      [query.direction ?? null, query.partner_tax_code || null],
    );
    if (!rows.length) return [];

    const pending = rows.map(toPendingAdjustment);
    const originals = await this.dataSource.query<MatchInvoiceTextRow[]>(
      ORIGINALS_FOR_PENDING_SQL,
      [
        pending.map((p) => p.direction),
        pending.map((p) => p.sellerTaxCode ?? ''),
        pending.flatMap((p) => p.reference?.invoiceNo ?? []),
      ],
    );
    const pendingById = new Map(rows.map((row) => [row.id, row]));
    const originalById = new Map(originals.map((row) => [row.id, row]));

    return suggestMatches(pending, originals.map(toOriginalInvoice)).map(
      ({ adjustingId, originalId, basis, reason }) => {
        const adjusting = pendingById.get(adjustingId)!;
        const original = originalId ? originalById.get(originalId) : undefined;
        const reference = readReference(adjusting);
        return {
          adjusting: toMatchInvoice(adjusting),
          original: original && toMatchInvoice(original),
          basis: basis ?? undefined,
          reason: reason ?? undefined,
          relatedInvoiceNo: reference?.invoiceNo,
          relatedSerialNo: reference?.serialNo ?? undefined,
        };
      },
    );
  }

  async candidates(query: QueryMatchCandidatesDto): Promise<MatchInvoiceDto[]> {
    const rows = await this.dataSource.query<MatchInvoiceRow[]>(
      ORIGINAL_CANDIDATES_SQL,
      [
        query.adjusting_id,
        invoiceSearchTerms(query.search).text,
        query.limit ?? 20,
      ],
    );
    return rows.map(toMatchInvoice);
  }
}
