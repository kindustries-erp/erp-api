import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ruleKey } from '@/v2/core/data/chart-of-accounts';
import type { PostingDirection } from '@/v2/core/flows/posting';
import {
  type InvoicePurposeGroup,
  invoicePurposeGroupOf,
} from '../helpers/invoice-purpose-group';
import { PostingSuggestionBookService } from './posting-suggestion-book.service';

/** Tài khoản của mục đích ở một chiều hóa đơn: IN là hóa đơn mua, OUT là hóa đơn bán. */
export interface InvoicePurposeAccount {
  direction: PostingDirection;
  accountCode: string;
  accountName: string;
  group: InvoicePurposeGroup;
}

export interface InvoicePurpose {
  id: string;
  code: string;
  name: string;
  nameEn: string | null;
  /** Mục đã ngừng dùng: không chọn mới được, chỉ để hiện tên trên hóa đơn cũ. */
  isActive: boolean;
  /** Chiều dùng được. Trống: mục chưa khai quy tắc hạch toán, dùng được mọi chiều. */
  accounts: InvoicePurposeAccount[];
}

const DIRECTIONS = ['IN', 'OUT'] as const;

/** Mục đích dùng được cho chiều này của hóa đơn. */
export const isInvoicePurposeFor = (
  purpose: Pick<InvoicePurpose, 'accounts'>,
  direction: PostingDirection,
): boolean =>
  !purpose.accounts.length ||
  purpose.accounts.some((a) => a.direction === direction);

/** Mục đích hóa đơn (danh mục `INVOICE`) kèm tài khoản lấy từ quy tắc hạch toán. Chỉ đọc. */
@Injectable()
export class InvoicePurposeService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly books: PostingSuggestionBookService,
  ) {}

  async list(): Promise<InvoicePurpose[]> {
    const [rows, book] = await Promise.all([
      this.dataSource.query<Omit<InvoicePurpose, 'accounts'>[]>(
        `SELECT id, code, name, name_en AS "nameEn", is_active AS "isActive"
           FROM categories_management
          WHERE module_key = 'INVOICE' AND is_deleted = false
          ORDER BY code`,
      ),
      this.books.load('INVOICE'),
    ]);
    return rows.map((row) => ({
      ...row,
      accounts: DIRECTIONS.flatMap((direction) => {
        const rule = book.rules.get(ruleKey(direction, row.code));
        const id =
          direction === 'IN' ? rule?.debitAccountId : rule?.creditAccountId;
        const account = id ? book.accounts.get(id) : undefined;
        return account
          ? [
              {
                direction,
                accountCode: account.code,
                accountName: account.name,
                group: invoicePurposeGroupOf(account.code),
              },
            ]
          : [];
      }),
    }));
  }
}
