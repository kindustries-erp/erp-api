import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import {
  FlowIdempotencyStore,
  hashRequest,
} from '@/v2/core/platform/flow-idempotency';
import type {
  CreateReceiptInvoiceMatchesDto,
  QueryPendingReceiptLinesDto,
  QueryReceiptInvoiceCandidatesDto,
  ReceiptNoInvoiceDto,
} from './dto/goods-receipt-invoice.dto';
import type {
  MatchReceiptInvoiceDto,
  QueryReceiptInvoicesDto,
} from './dto/receipt-invoice-document.dto';
import { ReceiptInvoiceDocumentService } from './services/receipt-invoice-document.service';
import { ReceiptInvoiceListenerService } from './services/receipt-invoice-listener.service';
import { ReceiptInvoiceMatchService } from './services/receipt-invoice-match.service';
import { ReceiptInvoiceQueryService } from './services/receipt-invoice-query.service';
import { ReceiptNoInvoiceService } from './services/receipt-no-invoice.service';

/** Người gửi và khóa chống ghi trùng của một lệnh ghi. */
export interface ReceiptInvoiceCommand {
  actorId: string | null;
  key: string;
}

/** Facade hóa đơn của phiếu nhập Garage: chờ, khớp, chốt không có hóa đơn. Bút toán làm mới sau commit. */
@Injectable()
export class GoodsReceiptInvoicesGarageService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: FlowIdempotencyStore,
    private readonly query: ReceiptInvoiceQueryService,
    private readonly matches: ReceiptInvoiceMatchService,
    private readonly noInvoice: ReceiptNoInvoiceService,
    private readonly listener: ReceiptInvoiceListenerService,
    private readonly documents: ReceiptInvoiceDocumentService,
  ) {}

  pending(query: QueryPendingReceiptLinesDto) {
    return this.query.pending(query);
  }

  candidates(query: QueryReceiptInvoiceCandidatesDto) {
    return this.query.candidates(query);
  }

  matchesOfInvoiceItem(invoiceItemId: string) {
    return this.query.matchesOfInvoiceItem(invoiceItemId);
  }

  invoicesOfReceipt(receiptId: string, query: QueryReceiptInvoicesDto) {
    return this.documents.list(receiptId, query.search);
  }

  proposal(receiptId: string, invoiceId: string) {
    return this.documents.proposal(receiptId, invoiceId);
  }

  /** Khớp một hóa đơn cho cả phiếu nhập: gắn mã dòng hóa đơn, nhớ tên hàng và lưu các cặp trong một transaction. */
  async matchInvoice(
    receiptId: string,
    invoiceId: string,
    dto: MatchReceiptInvoiceDto,
    command: ReceiptInvoiceCommand,
  ) {
    const ids = await this.once(
      'match-invoice',
      { receiptId, invoiceId, ...dto },
      command,
      (m) =>
        this.documents.match(
          m,
          receiptId,
          invoiceId,
          dto.items,
          command.actorId,
        ),
    );
    await this.listener.refreshInvoices(ids, command.actorId);
    return { message: 'Đã khớp hóa đơn với phiếu nhập' };
  }

  async removeInvoice(
    receiptId: string,
    invoiceId: string,
    command: ReceiptInvoiceCommand,
  ) {
    const ids = await this.once(
      'unmatch-invoice',
      { receiptId, invoiceId },
      command,
      (m) => this.documents.remove(m, receiptId, invoiceId, command.actorId),
    );
    await this.listener.refreshInvoices(ids, command.actorId);
    return { message: 'Đã gỡ hóa đơn khỏi phiếu nhập' };
  }

  async createMatches(
    dto: CreateReceiptInvoiceMatchesDto,
    command: ReceiptInvoiceCommand,
  ) {
    const ids = await this.once('match', dto, command, (m) =>
      this.matches.save(m, dto.items, 'MANUAL', command.actorId),
    );
    await this.listener.refreshInvoices(ids, command.actorId);
    return { message: 'Đã khớp hóa đơn với phiếu nhập' };
  }

  async removeMatch(id: string, command: ReceiptInvoiceCommand) {
    const ids = await this.once('unmatch', { id }, command, (m) =>
      this.matches.remove(m, id, command.actorId),
    );
    await this.listener.refreshInvoices(ids, command.actorId);
    return { message: 'Đã gỡ hóa đơn khỏi phiếu nhập' };
  }

  async confirmNoInvoice(
    dto: ReceiptNoInvoiceDto,
    command: ReceiptInvoiceCommand,
  ) {
    const ids = await this.once('no-invoice', dto, command, (m) =>
      this.noInvoice.confirm(m, dto.receiptLineIds, command.actorId),
    );
    await this.listener.refreshStock(ids, command.actorId);
    return { message: 'Đã chốt không có hóa đơn' };
  }

  async revertNoInvoice(
    dto: ReceiptNoInvoiceDto,
    command: ReceiptInvoiceCommand,
  ) {
    const ids = await this.once('no-invoice-revert', dto, command, (m) =>
      this.noInvoice.revert(m, dto.receiptLineIds, command.actorId),
    );
    await this.listener.refreshStock(ids, command.actorId);
    return { message: 'Đã chuyển về chờ hóa đơn' };
  }

  /** Quét toàn bộ dòng đang chờ và tự khớp các cặp rõ ràng. */
  async autoMatch(actorId: string | null) {
    const { matched, invoiceIds } = await this.matches.autoMatch(null, actorId);
    await this.listener.refreshInvoices(invoiceIds, actorId);
    return { matched };
  }

  /** Chạy lệnh trong transaction; gửi lại cùng khóa thì trả kết quả cũ, không ghi lần hai. */
  private once(
    action: string,
    payload: unknown,
    { actorId, key }: ReceiptInvoiceCommand,
    work: (m: EntityManager) => Promise<string[]>,
  ): Promise<string[]> {
    const claim = {
      operation: `garage-receipt-invoice.${action}`,
      key,
      actorId,
      requestHash: hashRequest(payload),
    };
    return this.dataSource.transaction(async (m) => {
      const saved = await this.idempotency.claim(m, claim);
      if (saved) return (saved as { ids: string[] }).ids;
      const ids = await work(m);
      await this.idempotency.save(m, claim, { ids });
      return ids;
    });
  }
}
