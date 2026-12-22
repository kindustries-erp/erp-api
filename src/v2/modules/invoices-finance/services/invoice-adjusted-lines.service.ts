import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import type { InvoiceAdjustedLinesDto } from '../dto/invoice-adjusted-lines.dto';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { INVOICE_MESSAGES } from '../invoice-messages';
import { buildAdjustedLines } from '../helpers/invoice-adjusted-lines.helper';
import { ADJUSTMENTS_OF_ORIGINAL_SQL } from '../helpers/invoice-adjustment-match.sql';
import { toInvoiceItemResponses } from '../helpers/invoice.mapper';
import { FinanceInvoiceQueryService } from './finance-invoice-query.service';

interface AdjustmentRow {
  id: string;
  invoice_no: string;
  serial_no: string | null;
  invoice_date: string;
  pre_vat_amount: string | null;
  total_amount: string;
}

/** Dòng hàng của hóa đơn gốc sau các hóa đơn điều chỉnh đã ghép; tính khi đọc, không lưu. */
@Injectable()
export class InvoiceAdjustedLinesService {
  constructor(
    private readonly invoices: FinanceInvoiceQueryService,
    @InjectRepository(InvoiceItem)
    private readonly items: Repository<InvoiceItem>,
  ) {}

  async find(id: string): Promise<InvoiceAdjustedLinesDto> {
    const invoice = await this.invoices.findById(id);
    if (!invoice) throw new NotFoundException(INVOICE_MESSAGES.NOT_FOUND);
    const adjustments: AdjustmentRow[] = await this.items.query(
      ADJUSTMENTS_OF_ORIGINAL_SQL,
      [id],
    );
    if (!adjustments.length)
      return { lines: [], unmatched: [], adjustments: [] };

    const [originals, adjusting] = await Promise.all([
      this.invoices.findItems(id),
      this.items.find({
        where: { invoiceId: In(adjustments.map((row) => row.id)) },
        order: { lineNo: { direction: 'ASC', nulls: 'LAST' }, id: 'ASC' },
      }),
    ]);
    return buildAdjustedLines(
      toInvoiceItemResponses(originals, invoice.preVatAmount),
      adjustments.map((row) => ({
        invoiceId: row.id,
        invoiceNo: row.invoice_no,
        serialNo: row.serial_no ?? undefined,
        invoiceDate: row.invoice_date,
        totalAmount: Number(row.total_amount),
        lines: toInvoiceItemResponses(
          adjusting.filter((item) => item.invoiceId === row.id),
          row.pre_vat_amount,
        ),
      })),
    );
  }
}
