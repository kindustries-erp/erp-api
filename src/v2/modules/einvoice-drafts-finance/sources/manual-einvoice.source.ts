import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  vnDateOf,
  type EinvoiceDocumentRef,
  type EinvoiceDraftContent,
  type EinvoiceDraftSource,
} from '@/v2/core/engines/sinvoice';
import type { ManualEinvoiceDto } from '../dto/manual-einvoice.dto';
import { EinvoiceDraftFinance } from '../entities/einvoice-draft-finance.entity';
import {
  buildManualEinvoiceContent,
  manualEinvoiceCode,
} from '../helpers/manual-einvoice.helper';

export const MANUAL_EINVOICE_DOCUMENT = 'MANUAL';
export type ManualEinvoiceRole = 'CUSTOMER';

export interface ManualEinvoiceDocument {
  code: string;
  branchId: string | null;
  input: ManualEinvoiceDto;
}

/** Nội dung đã nhập lưu cùng nháp. */
export const manualInputOf = (
  d: Pick<EinvoiceDraftFinance, 'documentType' | 'extraData'>,
): ManualEinvoiceDto | null =>
  d.documentType === MANUAL_EINVOICE_DOCUMENT
    ? ((d.extraData?.manualInput as ManualEinvoiceDto | undefined) ?? null)
    : null;

/**
 * Hóa đơn nhập tay: không có bảng chứng từ, nội dung nằm trong chính các dòng nháp cùng `documentId`.
 * Tạo một đối tượng cho mỗi yêu cầu; `input` bỏ trống thì dùng nội dung của lần gửi gần nhất.
 */
export class ManualEinvoiceSource implements EinvoiceDraftSource<
  ManualEinvoiceDocument,
  ManualEinvoiceRole
> {
  readonly documentType = MANUAL_EINVOICE_DOCUMENT;

  constructor(private readonly input?: ManualEinvoiceDto) {}

  async load(
    m: EntityManager,
    { branchId, documentId }: EinvoiceDocumentRef,
    lock: boolean,
  ): Promise<ManualEinvoiceDocument> {
    // Chưa có dòng nào để khóa ở lần tạo đầu, nên khóa theo mã form để bấm đúp không gửi hai nháp.
    if (lock)
      await m.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `einvoice-draft:${documentId}`,
      ]);
    const last = await m.findOne(EinvoiceDraftFinance, {
      where: {
        documentType: MANUAL_EINVOICE_DOCUMENT,
        documentId,
        isDeleted: false,
      },
      order: { createdAt: 'DESC' },
    });
    const input = this.input ?? (last && manualInputOf(last));
    if (!input || (last && branchId && last.branchId !== branchId))
      throw new NotFoundException('Không tìm thấy hóa đơn nhập tay.');
    return {
      code:
        last?.documentCode ??
        manualEinvoiceCode(documentId, vnDateOf(new Date())),
      branchId: last ? last.branchId : (branchId ?? null),
      input,
    };
  }

  describe(doc: ManualEinvoiceDocument) {
    return { code: doc.code, branchId: doc.branchId };
  }

  availableRoles(): ManualEinvoiceRole[] {
    return ['CUSTOMER'];
  }

  blockedReason(): null {
    return null;
  }

  assertRoleAllowed(): void {
    // Hóa đơn nhập tay chỉ có một người mua, luôn tạo được.
  }

  roleCode(): string {
    return 'KH';
  }

  targetAmount(doc: ManualEinvoiceDocument): number {
    return buildManualEinvoiceContent(doc.input).lines.reduce(
      (s, l) => s + l.amountWithTax,
      0,
    );
  }

  buildContent(
    _m: EntityManager,
    doc: ManualEinvoiceDocument,
  ): Promise<EinvoiceDraftContent> {
    return Promise.resolve(buildManualEinvoiceContent(doc.input));
  }

  snapshot(doc: ManualEinvoiceDocument): Record<string, unknown> {
    return { manualInput: doc.input };
  }
}
