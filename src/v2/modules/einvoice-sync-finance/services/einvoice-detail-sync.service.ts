import { Injectable, Logger, Optional } from '@nestjs/common';

import { sleep } from '@/common/utils/delay.util';
import { R2Service } from '@/r2/r2.service';
import {
  buildInvoiceR2Key,
  findRelatedInvoiceInTexts,
  GdtInvoiceRef,
  GdtRelativeInvoice,
  GdtSession,
} from '@/v2/core/engines/einvoice-gdt';
import { LegacyFileRegistrarService } from '@/v2/modules/file-attachments-management/services/legacy-file-registrar.service';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';

import { mapPortalDetail } from '../helpers/portal-detail-payload.mapper';
import { isReplacementOrAdjustment } from '../helpers/portal-list-item.mapper';
import type { RunStepReporter } from './einvoice-sync-run-reporter';
import { EinvoiceInvoiceStore } from './einvoice-invoice-store.service';
import { GdtSessionService } from './gdt-session.service';

export const toGdtRef = (invoice: FinanceInvoice): GdtInvoiceRef => ({
  invoiceNo: invoice.invoiceNo,
  serialNo: invoice.serialNo,
  sellerTaxCode: invoice.sellerTaxCode,
  taxInvoiceType: invoice.taxInvoiceType,
  taxInvoiceStatus: invoice.taxInvoiceStatus,
});

/** Cổng không trả số HĐ gốc thì lấy từ câu "Hóa đơn thay thế/điều chỉnh cho ..." trong dòng hàng. */
function relativeFromTexts(
  texts: (string | null | undefined)[],
  invoice: FinanceInvoice,
): GdtRelativeInvoice | null {
  const found = findRelatedInvoiceInTexts(texts);
  if (!found) return null;
  return {
    shdgoc: found.invoiceNo,
    khhdgoc: found.serialNo,
    nbmst: invoice.direction === 'IN' ? invoice.sellerTaxCode : null,
  };
}

export interface DetailSyncOptions {
  /** `always`: luôn tải XML; `when-needed`: chỉ khi trạng thái đổi hoặc chưa có XML. */
  xml: 'always' | 'when-needed';
  /** Chờ giữa bước chi tiết và XML (mặc định 2 giây như V1). */
  pauseMs?: number;
  /** Báo từng bước con lên terminal của lượt đồng bộ. */
  report?: RunStepReporter;
}

/**
 * Tải phần chi tiết của một hóa đơn từ Cổng: JSON chi tiết (header + dòng hàng), file XML lên R2,
 * rồi với HĐ thay thế/điều chỉnh thì tra HĐ gốc và đổi gốc sang 4/5 (tải lại XML của gốc).
 * Lỗi token hết hạn được ném ra để lượt gọi đăng nhập lại; lỗi khác của một bước chỉ ghi log.
 */
@Injectable()
export class EinvoiceDetailSyncService {
  private readonly logger = new Logger(EinvoiceDetailSyncService.name);

  constructor(
    private readonly sessions: GdtSessionService,
    private readonly store: EinvoiceInvoiceStore,
    private readonly r2: R2Service,
    @Optional() private readonly fileRegistrar?: LegacyFileRegistrarService,
  ) {}

  async syncOne(
    invoice: FinanceInvoice,
    session: GdtSession,
    options: DetailSyncOptions,
  ): Promise<void> {
    const client = this.sessions.client;
    const oldStatus = invoice.taxInvoiceStatus;
    const report = options.report ?? (() => undefined);

    let itemTexts: (string | null | undefined)[] = [];
    const json = await client.fetchDetail(toGdtRef(invoice), session);
    if (json) {
      const detail = mapPortalDetail(json, {
        direction: invoice.direction,
        sellerTaxCode: invoice.sellerTaxCode,
        buyerTaxCode: invoice.buyerTaxCode,
        taxInvoiceStatus: invoice.taxInvoiceStatus,
      });
      itemTexts = (detail.items ?? []).map((item) => item.description);
      await this.store.applyDetail(invoice.id, detail);
      report({
        stage: 'detail',
        level: 'success',
        message: `Chi tiết JSON: ${detail.items?.length ?? 0} dòng hàng.`,
      });
    } else {
      this.logger.warn(`Không lấy được chi tiết JSON của ${invoice.invoiceNo}`);
      report({
        stage: 'detail',
        level: 'warn',
        message: 'Cổng không trả chi tiết JSON.',
      });
    }

    const latest = (await this.store.findById(invoice.id)) ?? invoice;
    const wantXml =
      options.xml === 'always' ||
      !latest.xmlFileKey ||
      latest.taxInvoiceStatus !== oldStatus;
    if (wantXml) {
      await sleep(options.pauseMs ?? 2000);
      const key = await this.downloadXml(latest, session);
      report(
        key
          ? { stage: 'xml', level: 'success', message: 'Đã lưu XML.' }
          : { stage: 'xml', level: 'warn', message: 'Cổng không trả XML.' },
      );
    } else {
      report({
        stage: 'xml',
        level: 'info',
        message: 'Đã có XML, bỏ qua tải lại.',
      });
    }

    if (isReplacementOrAdjustment(latest.taxInvoiceStatus)) {
      const kind = latest.taxInvoiceStatus === 2 ? 'thay thế' : 'điều chỉnh';
      const fromPortal = await client.fetchRelative(toGdtRef(latest), session);
      const relative = fromPortal?.shdgoc
        ? fromPortal
        : relativeFromTexts([latest.description, ...itemTexts], latest);
      if (!relative) {
        report({
          stage: 'related',
          level: 'warn',
          message: `Hóa đơn ${kind} nhưng Cổng không trả số HĐ gốc.`,
        });
        return;
      }
      const original = await this.store.linkOriginal(latest.id, relative);
      if (!original) {
        report({
          stage: 'related',
          level: 'warn',
          message: `Hóa đơn ${kind} HĐ gốc số ${relative.shdgoc}, chưa có HĐ gốc trong hệ thống.`,
        });
        return;
      }
      report({
        stage: 'related',
        level: 'success',
        message: `Hóa đơn ${kind} HĐ gốc số ${original.invoiceNo}; gốc chuyển trạng thái ${latest.taxInvoiceStatus === 2 ? 4 : 5}.`,
      });
      await this.downloadXml(original, session).catch((err) => {
        this.logger.warn(
          `Không tải lại được XML HĐ gốc ${original.invoiceNo}: ${(err as Error).message}`,
        );
        report({
          stage: 'related',
          level: 'warn',
          message: `Không tải lại được XML HĐ gốc: ${(err as Error).message}`,
        });
      });
    }
  }

  /** Tải XML/ZIP lên R2, ghi `xml_file_key` (mirror về V1) và đăng ký file đính kèm. */
  async downloadXml(
    invoice: FinanceInvoice,
    session: GdtSession,
  ): Promise<string | null> {
    const buffer = await this.sessions.client.downloadXml(
      toGdtRef(invoice),
      session,
    );
    if (!buffer) {
      this.logger.warn(`Không tải được XML của ${invoice.invoiceNo}`);
      return null;
    }
    const isZip = buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    const key = buildInvoiceR2Key({
      direction: invoice.direction,
      invoiceDate: invoice.invoiceDate as unknown as string,
      taxCode:
        invoice.direction === 'IN'
          ? invoice.sellerTaxCode
          : invoice.buyerTaxCode,
      serialNo: invoice.serialNo,
      invoiceNo: invoice.invoiceNo,
      ext: isZip ? 'zip' : 'xml',
    });
    await this.r2.uploadBuffer(
      key,
      buffer,
      isZip ? 'application/zip' : 'application/xml',
    );
    await this.store.setXmlKey(invoice.id, key);
    await this.fileRegistrar?.registerInvoiceFile({
      invoiceId: invoice.id,
      fileKey: key,
      column: 'xml_file_key',
      fileSize: buffer.length,
    });
    return key;
  }
}
