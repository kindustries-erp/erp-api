import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import type { UpdateInvoiceItemLinkDto } from '../dto/invoice-stock.dto';
import { InvoiceItemLinkGarage } from '../entities/invoice-item-link-garage.entity';
import { loadInvoice, lockInvoice } from '../helpers/invoice-stock.queries';
import {
  GarageInvoiceStockService,
  validUuid,
} from './garage-invoice-stock.service';
import {
  InvoiceItemMatchService,
  lineUnitCost,
} from './invoice-item-match.service';
import { InvoiceReceiptOffsetService } from './invoice-receipt-offset.service';

/** Lệnh gắn mã hàng cho một dòng hóa đơn: ghép tay, bỏ qua, hoặc gắn mã khi khớp hóa đơn với phiếu nhập. */
@Injectable()
export class InvoiceItemLinkCommandService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly stock: GarageInvoiceStockService,
    private readonly matcher: InvoiceItemMatchService,
    private readonly offsets: InvoiceReceiptOffsetService,
  ) {}

  /** Ghép tay, bỏ qua hoặc đưa một dòng hóa đơn về chờ ghép, rồi khớp lại sổ của hóa đơn đó. */
  async setLink(
    invoiceItemId: string,
    dto: UpdateInvoiceItemLinkDto,
    actorId: string | null,
  ): Promise<void> {
    const hasCode = typeof dto.itemCode === 'string' && dto.itemCode.trim();
    if (Boolean(hasCode) === (dto.ignored !== undefined)) {
      throw new BadRequestException(
        'Gửi `itemCode` để ghép, hoặc `ignored` để bỏ qua; không gửi cả hai.',
      );
    }
    const invoiceId = await this.dataSource.transaction((m) =>
      this.apply(m, invoiceItemId, dto, actorId),
    );
    await this.stock.published([invoiceId], actorId);
  }

  /** Phần ghi của `setLink` trong transaction đang mở; nơi gọi tự báo hạch toán sau commit. Trả hóa đơn của dòng. */
  async apply(
    m: EntityManager,
    invoiceItemId: string,
    dto: UpdateInvoiceItemLinkDto,
    actorId: string | null,
  ): Promise<string> {
    const hasCode = typeof dto.itemCode === 'string' && dto.itemCode.trim();
    const line = await this.matcher.findLine(m, invoiceItemId);
    await lockInvoice(m, line.invoiceId);
    const invoice = await loadInvoice(m, line.invoiceId);
    if (!invoice) return line.invoiceId;
    const actor = validUuid(actorId);
    let link = await m.findOne(InvoiceItemLinkGarage, {
      where: { invoiceItemId },
    });
    if (!link) {
      link = m.create(InvoiceItemLinkGarage, {
        invoiceId: line.invoiceId,
        invoiceItemId,
        direction: line.direction,
        qty: String(line.quantity ?? 0),
        unitCost: String(lineUnitCost(line)),
        status: 'PENDING',
      });
    }

    if (hasCode) {
      if (!(Number(line.quantity) > 0)) {
        throw new BadRequestException(
          'Dòng hóa đơn không có số lượng nên không ghi kho được.',
        );
      }
      const item = await this.matcher.requireItem(m, dto.itemCode!);
      const sameOffset = this.offsets.same(link, item.itemCode, dto);
      if (!sameOffset) await this.offsets.release(m, link, invoice, actor);
      // Dòng thay thế: kho hóa đơn theo món ghi trên hóa đơn, tài khoản và phần bù theo hàng thực
      const stockCode = dto.substitute
        ? await this.matcher.invoiceItemCode(m, line, item, dto)
        : null;
      const unchanged =
        link.itemCode === item.itemCode &&
        (link.invoiceItemCode ?? null) === stockCode &&
        (link.status === 'POSTED' || link.status === 'MATCHED');
      if (!unchanged) {
        await this.stock.mustReverse(m, link, invoice, actor);
        link.itemCode = item.itemCode;
        link.invoiceItemCode = stockCode;
        link.qty = String(line.quantity);
        link.unitCost = String(lineUnitCost(line));
        link.status = 'MATCHED';
        link.note = null;
      }
      link.matchedBy = 'MANUAL';
      link.isSubstitute = Boolean(dto.substitute);
      // Tên trên hóa đơn học về mã kho hóa đơn theo dõi: dòng thay thế là món ghi trên hóa đơn
      await this.matcher.learnAlias(m, line, stockCode ?? item.itemCode, actor);
      if (!sameOffset) await this.offsets.apply(m, link, invoice, dto, actor);
    } else {
      await this.offsets.release(m, link, invoice, actor);
      link.isSubstitute = false;
      await this.stock.mustReverse(m, link, invoice, actor);
      link.itemCode = null;
      link.invoiceItemCode = null;
      link.matchedBy = dto.ignored ? 'MANUAL' : null;
      link.status = dto.ignored ? 'IGNORED' : 'PENDING';
      link.note = null;
    }
    if (link.status === 'PENDING') {
      // Về chờ ghép: bỏ bản ghi liên kết để dòng lại được tự ghép ở lần quét sau
      if (link.id) await m.delete(InvoiceItemLinkGarage, { id: link.id });
    } else {
      link.updatedBy = actor;
      await m.save(InvoiceItemLinkGarage, link);
    }
    await this.stock.syncInvoice(m, line.invoiceId, actorId, false);
    return line.invoiceId;
  }

  /**
   * Gắn mã hàng thực nhập cho một dòng hóa đơn chưa ghép và nhớ tên hàng. Dòng đã gắn đúng mã thì giữ nguyên; đã gắn
   * mã khác hoặc đã bỏ qua thì từ chối, vì đổi mã là việc của tab Ghép dòng hóa đơn. Hóa đơn phải được khóa trước.
   */
  async assignCode(
    m: EntityManager,
    invoiceItemId: string,
    itemCode: string,
    actorId: string | null,
  ): Promise<void> {
    const link = await m.findOne(InvoiceItemLinkGarage, {
      where: { invoiceItemId },
    });
    if (link?.status === 'IGNORED')
      throw new BadRequestException(
        'Dòng hóa đơn này đã được bỏ qua. Mở lại ở tab Ghép dòng hóa đơn trước khi khớp.',
      );
    if (link?.itemCode) {
      if (link.itemCode.toUpperCase() === itemCode.trim().toUpperCase()) return;
      throw new BadRequestException(
        `Dòng hóa đơn đã gắn mã ${link.itemCode}, khác mã ${itemCode} của phiếu nhập.`,
      );
    }
    await this.apply(m, invoiceItemId, { itemCode }, actorId);
  }
}
