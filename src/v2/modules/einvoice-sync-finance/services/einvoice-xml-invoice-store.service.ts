import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';

import {
  normalizeBranchColumns,
  readBranchIds,
} from '@/common/utils/branch-ids.util';
import {
  buildInvoiceIdentityWhere,
  extractInvoiceMetadata,
  lockInvoiceIdentity,
} from '@/v2/core/engines/einvoice-gdt';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { FinanceInvoiceItem } from '@/v2/modules/invoices-finance/entities/finance-invoice-item.entity';
import { normalizeInvoiceNo } from '@/v2/modules/invoices-finance/helpers/invoice-no.helper';
import { LegacyInvoiceMirror } from '@/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror';

import { insertFinanceInvoiceItems } from '../helpers/finance-invoice-item.writer';
import {
  escapeLikeValue,
  parseOrphanPdfName,
  pickOrphanCandidate,
} from '../helpers/xml-import-files.helper';
import { planXmlItemBackfill } from '../helpers/xml-item-backfill.helper';
import { XmlInvoicePayload } from '../helpers/xml-payload.mapper';
import { EinvoiceBranchResolver } from './einvoice-branch-resolver.service';

/** File đã lưu lên R2 cho hóa đơn nhập XML (chỉ điền khi hóa đơn chưa có). */
export interface XmlUpsertFiles {
  xmlFileKey?: string | null;
  pdfFileKey?: string | null;
}

export interface XmlUpsertResult {
  id: string;
  created: boolean;
  /** Hóa đơn đã có được bổ sung XML, PDF, chi nhánh, dòng hàng hoặc số HĐ gốc. */
  changed: boolean;
  /** Số dòng hàng được bù số từ XML. */
  filledItems?: number;
  /** Dòng hàng đang lưu không khớp XML nên giữ nguyên. */
  itemsMismatched?: boolean;
  invoice: FinanceInvoice;
}

/** Khóa XML → đầu vào `buildInvoiceIdentityWhere` (đối tác theo chiều). */
export function xmlIdentity(key: XmlInvoicePayload['key']) {
  return {
    direction: key.direction,
    invoiceNo: key.invoiceNoNormalized ?? '',
    invoiceNoNormalized: key.invoiceNoNormalized,
    serialNo: key.serialNo,
    counterpartyTaxCode:
      key.direction === 'IN' ? key.sellerTaxCode : key.buyerTaxCode,
    invoiceDate: key.invoiceDate,
  };
}

/**
 * Ghi hóa đơn nhập từ file XML vào `finance_invoices`/`finance_invoice_items`,
 * mirror về V1 (cùng id) trong cùng transaction.
 */
@Injectable()
export class EinvoiceXmlInvoiceStore {
  constructor(
    private readonly dataSource: DataSource,
    private readonly branches: EinvoiceBranchResolver,
    private readonly mirror: LegacyInvoiceMirror,
    private readonly bus: FlowEventBus,
  ) {}

  /** Sau khi transaction xong: hạch toán tự sinh hoặc dựng lại bút toán chờ duyệt của hóa đơn. */
  private async changed<T>(id: string | null, result: T): Promise<T> {
    if (id) {
      await this.bus.publish([
        {
          type: 'DOCUMENT_CHANGED',
          scope: 'INVOICE',
          ids: [id],
          actorId: null,
        },
      ]);
    }
    return result;
  }

  /**
   * Hóa đơn đã có theo khóa định danh như luồng Cổng: số chuẩn hóa, ký hiệu, năm lập, chiều,
   * đối tác (MST bán với IN, MST mua với OUT). Cùng số nhưng khác ký hiệu hoặc khác năm là hóa đơn khác.
   */
  findForXml(
    key: XmlInvoicePayload['key'],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<FinanceInvoice | null> {
    if (!key.invoiceNoNormalized) return Promise.resolve(null);
    return manager.findOne(FinanceInvoice, {
      where: buildInvoiceIdentityWhere<FinanceInvoice>(xmlIdentity(key)),
    });
  }

  /**
   * Nhập một hóa đơn XML. Chưa có thì tạo (header, chi nhánh, dòng hàng, file).
   * Đã có thì chỉ bổ sung phần còn thiếu: XML, PDF, chi nhánh, dòng hàng (hoặc số của dòng), số HĐ gốc.
   * Mirror về V1 trong cùng transaction.
   */
  async upsertFromXml(
    payload: XmlInvoicePayload,
    files: XmlUpsertFiles = {},
  ): Promise<XmlUpsertResult> {
    const result = await this.saveFromXml(payload, files);
    return this.changed(result.changed ? result.id : null, result);
  }

  private saveFromXml(
    payload: XmlInvoicePayload,
    files: XmlUpsertFiles = {},
  ): Promise<XmlUpsertResult> {
    return this.dataSource.transaction(async (manager) => {
      // Khóa theo hóa đơn trước khi tìm/chèn: hai lượt nhập cùng file chạy song song không tạo trùng.
      if (payload.key.invoiceNoNormalized)
        await lockInvoiceIdentity(manager, xmlIdentity(payload.key));
      const existing = await this.findForXml(payload.key, manager);
      if (existing)
        return this.backfillFromXml(manager, existing, payload, files);

      const columns: Record<string, unknown> = {
        ...payload.header,
        xmlFileKey: files.xmlFileKey ?? null,
        pdfFileKey: files.pdfFileKey ?? null,
      };
      extractInvoiceMetadata(columns);
      const branchId = await this.branches.resolve(
        {
          direction: payload.key.direction,
          settlementOrder: columns.settlementOrder as string | null,
          sellerTaxCode: columns.sellerTaxCode as string | null,
          buyerTaxCode: columns.buyerTaxCode as string | null,
        },
        manager,
      );
      const repo = manager.getRepository(FinanceInvoice);
      const saved = await repo.save(
        repo.create({
          ...(columns as Partial<FinanceInvoice>),
          ...normalizeBranchColumns({ branchIds: branchId ? [branchId] : [] }),
        }),
      );
      await insertFinanceInvoiceItems(manager, saved.id, payload.items);
      await this.mirror.mirror(manager, [saved.id]);
      return { id: saved.id, created: true, changed: true, invoice: saved };
    });
  }

  private async backfillFromXml(
    manager: EntityManager,
    existing: FinanceInvoice,
    payload: XmlInvoicePayload,
    files: XmlUpsertFiles,
  ): Promise<XmlUpsertResult> {
    const patch: Record<string, unknown> = {};
    if (!existing.xmlFileKey && files.xmlFileKey)
      patch.xmlFileKey = files.xmlFileKey;
    if (!existing.pdfFileKey && files.pdfFileKey)
      patch.pdfFileKey = files.pdfFileKey;
    if (!existing.relatedInvoiceNo && payload.relatedInvoiceNo) {
      patch.relatedInvoiceNo = payload.relatedInvoiceNo;
      patch.relatedSerialNo = payload.relatedSerialNo;
    }
    if (readBranchIds(existing).length === 0) {
      const branchId = await this.branches.resolve(
        {
          direction: existing.direction,
          settlementOrder: existing.settlementOrder,
          sellerTaxCode: payload.header.sellerTaxCode as string | null,
          buyerTaxCode: payload.header.buyerTaxCode as string | null,
        },
        manager,
      );
      if (branchId)
        Object.assign(patch, normalizeBranchColumns({ branchIds: [branchId] }));
    }
    const items = await manager.find(FinanceInvoiceItem, {
      where: { invoiceId: existing.id },
      order: { lineNo: { direction: 'ASC', nulls: 'LAST' }, id: 'ASC' },
    });
    const addItems = items.length === 0 ? payload.items : [];
    const backfill =
      items.length > 0 && payload.items.length > 0
        ? planXmlItemBackfill(items, payload.items)
        : { updates: [], mismatched: false };

    const changed =
      Object.keys(patch).length > 0 ||
      addItems.length > 0 ||
      backfill.updates.length > 0;
    if (changed) {
      if (Object.keys(patch).length > 0) {
        await manager.update(
          FinanceInvoice,
          { id: existing.id },
          patch as QueryDeepPartialEntity<FinanceInvoice>,
        );
        Object.assign(existing, patch);
      }
      for (const update of backfill.updates) {
        await manager.update(
          FinanceInvoiceItem,
          { id: update.id },
          update.patch as QueryDeepPartialEntity<FinanceInvoiceItem>,
        );
      }
      await insertFinanceInvoiceItems(manager, existing.id, addItems);
      await this.mirror.mirror(manager, [existing.id]);
    }
    return {
      id: existing.id,
      created: false,
      changed,
      filledItems: backfill.updates.length,
      itemsMismatched: backfill.mismatched,
      invoice: existing,
    };
  }

  /**
   * Hóa đơn cho PDF lẻ (không có XML đi kèm), theo các số trong tên file.
   * Lượt 1: số chuẩn hóa khớp đúng; lượt 2: khớp hậu tố (số có tiền tố, ví dụ AB/1781).
   */
  async findForOrphanPdf(
    filename: string,
    direction: string,
  ): Promise<FinanceInvoice | null> {
    const hints = parseOrphanPdfName(filename);
    const numbers = hints.candidateNumbers
      .map((n) => normalizeInvoiceNo(n))
      .filter((n): n is string => !!n);
    const repo = this.dataSource.getRepository(FinanceInvoice);

    for (const no of numbers) {
      const exact = await repo.find({
        where: { invoiceNoNormalized: no, direction, isDeleted: false },
        order: { createdAt: 'DESC' },
      });
      const picked = pickOrphanCandidate(exact, hints);
      if (picked) return picked;
    }
    for (const no of numbers.filter((n) => n.length >= 2)) {
      const bySuffix = await repo
        .createQueryBuilder('inv')
        .where('inv.direction = :direction', { direction })
        .andWhere('inv.isDeleted = false')
        .andWhere('inv.invoiceNoNormalized LIKE :suffix', {
          suffix: `%${escapeLikeValue(no)}`,
        })
        .orderBy('inv.createdAt', 'DESC')
        .limit(20)
        .getMany();
      const picked = pickOrphanCandidate(bySuffix, hints);
      if (picked) return picked;
    }
    return null;
  }

  /** Gắn PDF: điền `pdf_file_key` khi hóa đơn chưa có (đã có thì chỉ đăng ký đính kèm). */
  attachPdf(invoiceId: string, pdfFileKey: string): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .update(FinanceInvoice)
        .set({ pdfFileKey })
        .where('id = :invoiceId AND pdf_file_key IS NULL', { invoiceId })
        .execute();
      const filled = (result.affected ?? 0) > 0;
      if (filled) await this.mirror.mirror(manager, [invoiceId]);
      return filled;
    });
  }
}
