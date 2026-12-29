import type { EntityManager } from 'typeorm';
import type {
  JournalSourceType,
  PostingDirection,
  PostingSource,
  PostingSyncRange,
} from '@/v2/core/flows/posting';
import type { PostingLineBag } from '../../helpers/stock-ledger-lines.helper';

/** Cột bắt buộc của câu đọc đầu chứng từ; `entry_date` dạng `YYYY-MM-DD` theo giờ Việt Nam. */
export interface StockDocumentHeaderRow {
  id: string;
  document_no: string;
  entry_date: string;
  partner_name: string | null;
  /** Đối tượng trong danh mục đối tác gốc; adapter nào có thì chọn thêm cột này. */
  partner_id?: string | null;
  branch_id: string | null;
}

export const vnDate = (column: string): string =>
  `to_char(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;

/** Phần chung của nguồn hạch toán nhóm kho từ đầu chứng từ và các dòng đã gom; không có giá trị thì `null`. */
export function toStockSource(
  sourceType: JournalSourceType,
  direction: PostingDirection,
  header: StockDocumentHeaderRow,
  bag: PostingLineBag,
  description: string,
): PostingSource | null {
  if (bag.total <= 0) return null;
  return {
    sourceType,
    sourceId: header.id,
    scope: 'STOCK',
    direction,
    classificationCode: null,
    total: bag.total,
    preVat: bag.total,
    vat: 0,
    moneyAccountId: null,
    settlements: [],
    date: header.entry_date,
    documentDate: header.entry_date,
    description: `${header.document_no}_${description}`,
    subjectName: header.partner_name?.trim() || null,
    partnerId: header.partner_id ?? null,
    reference: header.document_no,
    branchIds: header.branch_id ? [header.branch_id] : [],
    lines: bag.lines,
    warnings: bag.warnings,
  };
}

/**
 * Nền cho một loại chứng từ của nhóm kho, chỉ đọc. Lớp con khai báo câu đọc đầu chứng từ (chỉ chứng từ còn
 * hiệu lực) và cách dựng dòng; lọc ngày, id và giới hạn làm chung ở đây.
 */
export abstract class StockDocumentPostingBase<
  H extends StockDocumentHeaderRow = StockDocumentHeaderRow,
> {
  abstract readonly sourceType: JournalSourceType;
  protected abstract readonly headerSql: string;

  protected abstract build(
    manager: EntityManager,
    headers: H[],
  ): Promise<(PostingSource | null)[]>;

  /** Tắt theo cấu hình thì không có nguồn nào. */
  protected enabled(): boolean {
    return true;
  }

  async find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]> {
    // Chứng từ không có gì để hạch toán bị bỏ sau khi đọc, nên đọc tiếp tới khi đủ `limit` hoặc hết chứng từ.
    const found: PostingSource[] = [];
    for (let offset = 0; found.length < limit; offset += limit) {
      const page = await this.read(
        manager,
        `h.entry_date BETWEEN $1 AND $2
          AND ($3::uuid[] IS NULL OR h.id = ANY($3::uuid[]))
        ORDER BY h.entry_date, h.id LIMIT $4 OFFSET $5`,
        [
          range.dateFrom,
          range.dateTo,
          range.ids?.length ? range.ids : null,
          limit,
          offset,
        ],
      );
      found.push(...page.sources);
      if (page.count < limit) break;
    }
    return found.slice(0, limit);
  }

  async load(
    manager: EntityManager,
    sourceId: string,
  ): Promise<PostingSource | null> {
    const { sources } = await this.read(manager, 'h.id = $1', [sourceId]);
    return sources[0] ?? null;
  }

  private async read(
    manager: EntityManager,
    where: string,
    params: unknown[],
  ): Promise<{ count: number; sources: PostingSource[] }> {
    if (!this.enabled()) return { count: 0, sources: [] };
    const headers: H[] = await manager.query(
      `SELECT h.* FROM (${this.headerSql}) h WHERE ${where}`,
      params,
    );
    if (!headers.length) return { count: 0, sources: [] };
    const sources = (await this.build(manager, headers)).filter(
      (source): source is PostingSource => source !== null,
    );
    return { count: headers.length, sources };
  }
}
