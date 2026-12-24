import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';

import {
  normalizeBranchColumns,
  readBranchIds,
} from '@/common/utils/branch-ids.util';
import {
  buildInvoiceIdentityWhere,
  lockInvoiceIdentity,
  buildMetadataFillPatch,
  buildPortalHeaderPatch,
  extractInvoiceMetadata,
  GdtDirection,
  GdtRawListItem,
  GdtRelativeInvoice,
  matchPortalItems,
  pickOriginalInvoiceCandidate,
} from '@/v2/core/engines/einvoice-gdt';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { FinanceInvoiceItem } from '@/v2/modules/invoices-finance/entities/finance-invoice-item.entity';
import { normalizeInvoiceNo } from '@/v2/modules/invoices-finance/helpers/invoice-no.helper';
import { LegacyInvoiceMirror } from '@/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror';

import {
  isReplacementOrAdjustment,
  mapPortalListItem,
  readPortalListStatus,
  toPortalIdentity,
} from '../helpers/portal-list-item.mapper';
import { insertFinanceInvoiceItems } from '../helpers/finance-invoice-item.writer';
import { PortalDetailPayload } from '../helpers/portal-detail-payload.mapper';
import { EinvoiceBranchResolver } from './einvoice-branch-resolver.service';

export interface IdentityConflict {
  invoiceNo: string;
  serialNo: string | null;
  existingTotal: string;
  newTotal: string;
}

export interface ListUpsertResult {
  id: string;
  created: boolean;
  /** Cần tải chi tiết/XML/HĐ gốc ở bước sau. */
  needsDetail: boolean;
  conflict?: IdentityConflict;
}

const toColumnValue = (value: unknown): unknown =>
  typeof value === 'number' ? String(value) : value;

function toColumns(patch: object): Record<string, unknown> {
  const columns: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(patch))
    columns[field] = toColumnValue(value);
  return columns;
}

/** Hóa đơn cần tải chi tiết: thiếu XML, thiếu diễn giải, hoặc là HĐ 2/3 chưa biết HĐ gốc. */
export function invoiceNeedsDetail(
  invoice: Pick<
    FinanceInvoice,
    'xmlFileKey' | 'description' | 'relatedInvoiceNo' | 'taxInvoiceStatus'
  >,
  incomingStatus?: number | null,
): boolean {
  const adjusting =
    isReplacementOrAdjustment(incomingStatus) ||
    isReplacementOrAdjustment(invoice.taxInvoiceStatus);
  return (
    !invoice.xmlFileKey ||
    !invoice.description ||
    (adjusting && !invoice.relatedInvoiceNo)
  );
}

/**
 * Ghi hóa đơn lấy từ Cổng vào `finance_invoices`/`finance_invoice_items`.
 * Mỗi thao tác là một transaction và mirror về V1 (cùng id) trước khi commit.
 */
@Injectable()
export class EinvoiceInvoiceStore {
  private readonly logger = new Logger(EinvoiceInvoiceStore.name);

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

  findById(id: string): Promise<FinanceInvoice | null> {
    return this.dataSource
      .getRepository(FinanceInvoice)
      .findOne({ where: { id, isDeleted: false } });
  }

  /** Hóa đơn nguồn Cổng của một chiều còn thiếu XML, diễn giải hoặc HĐ gốc. */
  findIncomplete(direction: GdtDirection): Promise<FinanceInvoice[]> {
    const base = { source: 'PORTAL', direction, isDeleted: false };
    return this.dataSource.getRepository(FinanceInvoice).find({
      where: [
        { ...base, xmlFileKey: IsNull() },
        { ...base, description: IsNull() },
        { ...base, taxInvoiceStatus: In([2, 3]), relatedInvoiceNo: IsNull() },
      ],
    });
  }

  /** Dòng danh sách: đã có thì cập nhật trạng thái Cổng, chưa có thì tạo mới và gán chi nhánh. */
  async upsertListItem(
    raw: GdtRawListItem,
    direction: GdtDirection,
  ): Promise<ListUpsertResult> {
    const result = await this.saveListItem(raw, direction);
    return this.changed(result.id, result);
  }

  private saveListItem(
    raw: GdtRawListItem,
    direction: GdtDirection,
  ): Promise<ListUpsertResult> {
    const status = readPortalListStatus(raw);
    const identity = toPortalIdentity(raw, direction);
    const totalAmount = String(raw.tgtttbso ?? 0);

    return this.dataSource.transaction(async (manager) => {
      // Khóa theo hóa đơn để lượt Cổng và lượt nhập XML song song không chèn trùng.
      await lockInvoiceIdentity(manager, identity);
      const repo = manager.getRepository(FinanceInvoice);
      const existing = await repo.findOne({
        where: buildInvoiceIdentityWhere<FinanceInvoice>({
          ...identity,
          totalAmount,
        }),
      });

      if (existing) {
        const patch: Partial<FinanceInvoice> = {};
        if (existing.taxInvoiceStatus !== status.taxInvoiceStatus) {
          patch.taxInvoiceStatus = status.taxInvoiceStatus;
        }
        if (existing.taxProcessStatus !== status.taxProcessStatus) {
          patch.taxProcessStatus = status.taxProcessStatus;
        }
        if (existing.taxInvoiceType !== status.taxInvoiceType) {
          patch.taxInvoiceType = status.taxInvoiceType;
        }
        if (Object.keys(patch).length > 0) {
          await repo.update(
            existing.id,
            patch as QueryDeepPartialEntity<FinanceInvoice>,
          );
          await this.mirror.mirror(manager, [existing.id]);
        }
        return {
          id: existing.id,
          created: false,
          needsDetail: invoiceNeedsDetail(existing, status.taxInvoiceStatus),
        };
      }

      // Cùng khóa nhưng khác số tiền: lưu như hóa đơn khác, ghi nhận để kiểm tra.
      const sameKey = await repo.findOne({
        where: buildInvoiceIdentityWhere<FinanceInvoice>(identity),
      });
      const conflict: IdentityConflict | undefined = sameKey
        ? {
            invoiceNo: identity.invoiceNo,
            serialNo: identity.serialNo,
            existingTotal: sameKey.totalAmount,
            newTotal: totalAmount,
          }
        : undefined;

      const columns = mapPortalListItem(raw, direction);
      extractInvoiceMetadata(columns);
      const branchId = await this.branches.resolve(
        {
          direction,
          settlementOrder: columns.settlementOrder as string | null,
          sellerTaxCode: columns.sellerTaxCode as string | null,
          buyerTaxCode: columns.buyerTaxCode as string | null,
        },
        manager,
      );
      const saved = await repo.save(
        repo.create({
          ...(columns as Partial<FinanceInvoice>),
          invoiceNoNormalized: normalizeInvoiceNo(identity.invoiceNo),
          ...normalizeBranchColumns({ branchIds: branchId ? [branchId] : [] }),
        }),
      );
      await this.mirror.mirror(manager, [saved.id]);
      return { id: saved.id, created: true, needsDetail: true, conflict };
    });
  }

  /**
   * Áp JSON chi tiết: chỉ field Cổng quản; dòng khớp giữ id, chỉ thêm/xóa phần chênh.
   * Chưa có chi nhánh thì chọn lại (lệnh quyết toán có thể chỉ có sau khi đọc dòng hàng).
   */
  async applyDetail(
    invoiceId: string,
    payload: PortalDetailPayload,
  ): Promise<{ changed: boolean }> {
    const result = await this.saveDetail(invoiceId, payload);
    return this.changed(result.changed ? invoiceId : null, result);
  }

  private saveDetail(
    invoiceId: string,
    payload: PortalDetailPayload,
  ): Promise<{ changed: boolean }> {
    return this.dataSource.transaction(async (manager) => {
      const invoice = await manager.findOne(FinanceInvoice, {
        where: { id: invoiceId, isDeleted: false },
      });
      if (!invoice) throw new Error(`Hóa đơn ${invoiceId} không tìm thấy`);
      const items = await manager.find(FinanceInvoiceItem, {
        where: { invoiceId },
        order: { lineNo: { direction: 'ASC', nulls: 'LAST' }, id: 'ASC' },
      });

      const headerPatch = buildPortalHeaderPatch(invoice, payload.header);
      const itemMatch = matchPortalItems(items, payload.items);
      const description =
        typeof headerPatch.description === 'string'
          ? headerPatch.description
          : invoice.description;
      const metadataPatch = buildMetadataFillPatch(
        {
          description,
          notes: invoice.notes,
          settlementOrder: invoice.settlementOrder,
          licensePlate: invoice.licensePlate,
        },
        payload.items,
      );
      const invoiceColumns: Record<string, unknown> = {
        ...toColumns(headerPatch),
        ...metadataPatch,
      };

      if (readBranchIds(invoice).length === 0) {
        const branchId = await this.branches.resolve(
          {
            direction: invoice.direction,
            settlementOrder:
              metadataPatch.settlementOrder ?? invoice.settlementOrder,
            sellerTaxCode: invoice.sellerTaxCode,
            buyerTaxCode:
              (headerPatch.buyerTaxCode as string) ?? invoice.buyerTaxCode,
          },
          manager,
        );
        if (branchId)
          Object.assign(
            invoiceColumns,
            normalizeBranchColumns({ branchIds: [branchId] }),
          );
      }

      const changed =
        Object.keys(invoiceColumns).length > 0 ||
        itemMatch.updates.length > 0 ||
        itemMatch.inserts.length > 0 ||
        itemMatch.deletes.length > 0;
      if (!changed) return { changed: false };

      if (itemMatch.deletes.length > 0) {
        await manager.delete(FinanceInvoiceItem, { id: In(itemMatch.deletes) });
      }
      for (const update of itemMatch.updates) {
        await manager.update(
          FinanceInvoiceItem,
          { id: update.id },
          toColumns(update.patch) as QueryDeepPartialEntity<FinanceInvoiceItem>,
        );
      }
      await insertFinanceInvoiceItems(manager, invoiceId, itemMatch.inserts);
      if (Object.keys(invoiceColumns).length > 0) {
        await manager.update(
          FinanceInvoice,
          { id: invoiceId },
          invoiceColumns as QueryDeepPartialEntity<FinanceInvoice>,
        );
      }
      await this.mirror.mirror(manager, [invoiceId]);
      return { changed: true };
    });
  }

  /**
   * Hóa đơn thay thế (2) / điều chỉnh (3): ghi số HĐ gốc, đổi HĐ gốc sang 4 (bị thay thế)
   * hoặc 5 (bị điều chỉnh). Khóa dòng HĐ gốc khi đổi. Trả HĐ gốc (null nếu không xác định được).
   */
  linkOriginal(
    invoiceId: string,
    relative: GdtRelativeInvoice,
  ): Promise<FinanceInvoice | null> {
    return this.dataSource.transaction(async (manager) => {
      const current = await manager.findOne(FinanceInvoice, {
        where: { id: invoiceId, isDeleted: false },
      });
      if (!current || !isReplacementOrAdjustment(current.taxInvoiceStatus))
        return null;

      await manager.update(
        FinanceInvoice,
        { id: invoiceId },
        {
          relatedInvoiceNo: relative.shdgoc,
          relatedSerialNo: relative.khhdgoc ?? null,
        },
      );
      const original = await this.findOriginal(manager, current, relative);
      const touched = [invoiceId];
      if (original) {
        const newStatus = current.taxInvoiceStatus === 3 ? 5 : 4;
        await manager.update(
          FinanceInvoice,
          { id: original.id },
          { taxInvoiceStatus: newStatus },
        );
        this.logger.log(
          `HĐ gốc ${original.invoiceNo} (${original.serialNo}): ${original.taxInvoiceStatus} -> ${newStatus}`,
        );
        original.taxInvoiceStatus = newStatus;
        touched.push(original.id);
      }
      await this.mirror.mirror(manager, touched);
      return original;
    });
  }

  private async findOriginal(
    manager: EntityManager,
    current: FinanceInvoice,
    relative: GdtRelativeInvoice,
  ): Promise<FinanceInvoice | null> {
    const where: Record<string, unknown> = {
      invoiceNo: String(relative.shdgoc),
      direction: current.direction,
      isDeleted: false,
    };
    if (relative.khhdgoc) where.serialNo = relative.khhdgoc;
    if (current.direction === 'IN' && relative.nbmst)
      where.sellerTaxCode = relative.nbmst;
    if (current.direction === 'OUT' && current.buyerTaxCode)
      where.buyerTaxCode = current.buyerTaxCode;

    // Cùng số/ký hiệu có thể có ở nhiều năm: chọn đúng bản gốc, khóa dòng trước khi đổi trạng thái.
    const candidates = await manager.find(FinanceInvoice, {
      where,
      order: { invoiceDate: 'DESC' },
      lock: { mode: 'pessimistic_write' },
    });
    const original = pickOriginalInvoiceCandidate(
      candidates,
      current.invoiceDate,
    );
    if (!original) {
      this.logger.warn(
        `Không xác định được HĐ gốc ${relative.shdgoc}/${relative.khhdgoc ?? 'N/A'} của ${current.invoiceNo} (${candidates.length} ứng viên).`,
      );
    }
    return original;
  }

  setXmlKey(invoiceId: string, xmlFileKey: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      await manager.update(FinanceInvoice, { id: invoiceId }, { xmlFileKey });
      await this.mirror.mirror(manager, [invoiceId]);
    });
  }
}
