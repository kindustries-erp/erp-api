import type { EntityManager } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import {
  STOCK_LEDGER_SQL,
  type StockLedgerRow,
} from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
} from './stock-document-posting.base';

/** Chứng từ kho: dòng bút toán dựng từ chính các dòng đã ghi trong sổ kho garage. */
export abstract class StockLedgerPostingBase<
  H extends StockDocumentHeaderRow = StockDocumentHeaderRow,
> extends StockDocumentPostingBase<H> {
  /** Giá trị `document_type` của chứng từ trong `garage_stock_transactions`. */
  protected abstract readonly documentType: string;

  protected abstract toSource(
    header: H,
    rows: StockLedgerRow[],
    manager: EntityManager,
  ): Promise<PostingSource | null> | PostingSource | null;

  protected async build(
    manager: EntityManager,
    headers: H[],
  ): Promise<(PostingSource | null)[]> {
    const rows: StockLedgerRow[] = await manager.query(STOCK_LEDGER_SQL, [
      this.documentType,
      headers.map((h) => h.id),
    ]);
    const byDocument = new Map<string, StockLedgerRow[]>();
    for (const row of rows) {
      const list = byDocument.get(row.document_id) ?? [];
      list.push(row);
      byDocument.set(row.document_id, list);
    }
    const sources: (PostingSource | null)[] = [];
    for (const header of headers) {
      sources.push(
        await this.toSource(header, byDocument.get(header.id) ?? [], manager),
      );
    }
    return sources;
  }
}
