import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { invoiceSearchTerms } from '@/v2/core/invoices-core/helpers/invoice-search.sql';

import {
  INVOICE_VOUCHER_CANDIDATES_SQL,
  INVOICE_VOUCHER_LINKS_SQL,
} from '../helpers/finance-invoice-link.sql';

interface InvoiceVoucherRow {
  id: string;
  source_type: 'BANK' | 'CASH';
  code: string;
  trans_date: string;
  description: string;
  partner_name: string | null;
  amount: number;
}

export interface InvoiceVoucherItem {
  voucherId: string;
  sourceType: 'BANK' | 'CASH';
  code: string;
  transDate: string;
  description: string;
  partnerName: string | null;
  amount: number;
}

export interface InvoiceVoucherScope {
  sources: string[];
  branchId: string | null;
}

const toItem = (row: InvoiceVoucherRow): InvoiceVoucherItem => ({
  voucherId: row.id,
  sourceType: row.source_type,
  code: row.code,
  transDate: row.trans_date,
  description: row.description,
  partnerName: row.partner_name,
  amount: Number(row.amount) || 0,
});

/** Liên kết tra cứu nhìn từ phía hóa đơn: dòng tiền đã gắn và dòng có thể gắn. Chỉ đọc. */
@Injectable()
export class InvoiceVoucherLinkQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async linked(
    invoiceId: string,
    { sources, branchId }: InvoiceVoucherScope,
  ): Promise<InvoiceVoucherItem[]> {
    const rows = (await this.dataSource.query(INVOICE_VOUCHER_LINKS_SQL, [
      invoiceId,
      sources,
      branchId,
    ])) as InvoiceVoucherRow[];
    return rows.map(toItem);
  }

  async candidates(
    invoiceId: string,
    { sources, branchId }: InvoiceVoucherScope,
    search: string | undefined,
    limit: number,
  ): Promise<InvoiceVoucherItem[]> {
    if (!sources.length) return [];
    const terms = invoiceSearchTerms(search);
    const rows = (await this.dataSource.query(INVOICE_VOUCHER_CANDIDATES_SQL, [
      invoiceId,
      sources,
      branchId,
      terms.text,
      terms.amount,
      limit,
    ])) as InvoiceVoucherRow[];
    return rows.map(toItem);
  }
}
