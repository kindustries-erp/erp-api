import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import {
  suggestAccounting,
  type ClassificationDirection,
  type SuggestedAccounting,
} from '@/v2/core/chart-of-accounts-core';
import { PostingSuggestionBookService } from '@/v2/modules/posting-rules-finance/services/posting-suggestion-book.service';

export interface InvoiceSuggestionRow {
  id: string;
  direction: string;
  categoryId?: string | null;
}

/**
 * Tài khoản gợi ý theo phân loại hóa đơn, tính lúc đọc cho cả trang trong một lượt.
 * Không ghi DB, không sinh bút toán.
 */
@Injectable()
export class InvoiceSuggestionService {
  constructor(
    private readonly books: PostingSuggestionBookService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async suggestFor(
    rows: InvoiceSuggestionRow[],
  ): Promise<Map<string, SuggestedAccounting | null>> {
    if (!rows.length) return new Map();
    const [book, codes] = await Promise.all([
      this.books.load('INVOICE'),
      this.categoryCodes(rows),
    ]);
    return new Map(
      rows.map((row) => [
        row.id,
        suggestAccounting(book, {
          direction: row.direction as ClassificationDirection,
          code: (row.categoryId && codes.get(row.categoryId)) || null,
          useDefault: true,
        }),
      ]),
    );
  }

  private async categoryCodes(
    rows: InvoiceSuggestionRow[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        rows.map((row) => row.categoryId).filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return new Map();
    const found: { id: string; code: string }[] = await this.dataSource.query(
      `SELECT id, code FROM categories_management WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    return new Map(found.map((c) => [c.id, c.code]));
  }
}
