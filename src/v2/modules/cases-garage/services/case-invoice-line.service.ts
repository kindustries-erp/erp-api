import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type {
  CaseInvoiceLineInputDto,
  CaseInvoiceLineResponse,
  CaseInvoiceLinesDraftResponse,
  CaseInvoiceLinesResponse,
} from '../dto/case-invoice-line.dto';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseInvoiceLineGarage } from '../entities/case-invoice-line-garage.entity';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import { isLineDeleted } from '../helpers/case-override.helper';
import {
  assertInvoiceLinesMatched,
  computeInvoiceLineAmounts,
  draftInvoiceLinesFromActual,
  summarizeInvoiceLines,
} from '../helpers/case-invoice-lines.helper';
import {
  findActiveInvoiceLines,
  toInvoiceLineResponse,
} from '../helpers/case-invoice-lines.store';
import { CaseCommandService } from './case-command.service';

const money = (v: number | null | undefined) =>
  v == null ? null : v.toFixed(2);
const qty4 = (v: number | null | undefined) =>
  v == null ? null : v.toFixed(4);
const text = (v: string | null | undefined) => v?.trim() || null;

export interface CaseInvoiceLinesReplaceResult extends CaseInvoiceLinesResponse {
  /** Bộ dòng trước khi thay, cho nhật ký kiểm toán. */
  before: CaseInvoiceLineResponse[];
  /** Cờ chế độ trước và sau khi lưu, cho nhật ký kiểm toán. */
  separateInvoiceLines: { before: boolean; after: boolean };
}

/**
 * Dòng xuất hóa đơn của phiếu (chế độ "Xuất hóa đơn theo hạng mục riêng"). Đọc, thay cả bộ (xóa mềm bộ
 * cũ) và dựng bản nháp từ dòng thực làm. Lưu chỉ khi tổng có thuế bằng tổng phiếu.
 */
@Injectable()
export class CaseInvoiceLineService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
  ) {}

  async list(
    branchId: string | undefined,
    caseId: string,
  ): Promise<CaseInvoiceLinesResponse> {
    const m = this.dataSource.manager;
    const header = await this.cases.findOwned(m, branchId, caseId);
    return this.build(m, header);
  }

  async draftFromActual(
    branchId: string | undefined,
    caseId: string,
  ): Promise<CaseInvoiceLinesDraftResponse> {
    const m = this.dataSource.manager;
    const header = await this.cases.findOwned(m, branchId, caseId);
    const actual = (await m.find(CaseLineGarage, { where: { caseId } })).filter(
      (l) => !l.externalDeletedAt && !isLineDeleted(l.overrides ?? {}),
    );
    const items = draftInvoiceLinesFromActual(
      actual,
      header.totalAmountWithTax,
    );
    return {
      items,
      summary: summarizeInvoiceLines(true, items, header.totalAmountWithTax),
    };
  }

  /**
   * Lưu cờ chế độ (nếu gửi) và bộ dòng trong một transaction có khóa phiếu.
   * - Chế độ bật sau khi lưu: thay cả bộ dòng; có dòng thì tổng có thuế phải bằng tổng phiếu.
   * - Chế độ tắt: `items` phải rỗng, chỉ ghi cờ; dòng đã lưu giữ nguyên để bật lại không mất.
   */
  async replace(
    branchId: string | undefined,
    caseId: string,
    items: CaseInvoiceLineInputDto[],
    actorId: string,
    separateInvoiceLines?: boolean,
  ): Promise<CaseInvoiceLinesReplaceResult> {
    return this.dataSource.transaction(async (m) => {
      const header = await this.cases.findOwned(m, branchId, caseId, true);
      const was = header.separateInvoiceLines === true;
      const enabled = separateInvoiceLines ?? was;
      if (!enabled && items.length)
        throw new BadRequestException(
          'Phiếu chưa bật chế độ xuất hóa đơn theo hạng mục riêng.',
        );
      const rows = items.map((dto, i) =>
        this.toEntity(m, caseId, dto, i, actorId),
      );
      // Mảng rỗng là xóa hết; còn lại phải khớp tổng phiếu.
      if (rows.length)
        assertInvoiceLinesMatched(
          summarizeInvoiceLines(true, rows, header.totalAmountWithTax),
          'Không lưu được dòng hóa đơn: ',
        );
      if (enabled !== was)
        await m.update(
          CaseGarage,
          { id: caseId },
          { separateInvoiceLines: enabled },
        );
      const before = await findActiveInvoiceLines(m, caseId);
      if (enabled) {
        if (before.length)
          await m.update(
            CaseInvoiceLineGarage,
            { caseId, isDeleted: false },
            { isDeleted: true, updatedBy: actorId || null },
          );
        if (rows.length) await m.save(CaseInvoiceLineGarage, rows);
      }
      return {
        ...(await this.build(m, { ...header, separateInvoiceLines: enabled })),
        before: before.map(toInvoiceLineResponse),
        separateInvoiceLines: { before: was, after: enabled },
      };
    });
  }

  private toEntity(
    m: EntityManager,
    caseId: string,
    dto: CaseInvoiceLineInputDto,
    index: number,
    actorId: string,
  ): CaseInvoiceLineGarage {
    const amounts = computeInvoiceLineAmounts(dto);
    if (amounts.amountBeforeTax < 0)
      throw new BadRequestException(
        `Dòng hóa đơn ${index + 1}: chiết khấu vượt thành tiền.`,
      );
    if (!text(dto.productName) && !text(dto.description))
      throw new BadRequestException(
        `Dòng hóa đơn ${index + 1}: cần tên hạng mục hoặc diễn giải.`,
      );
    return m.create(CaseInvoiceLineGarage, {
      caseId,
      lineNumber: dto.lineNumber ?? index + 1,
      description: text(dto.description),
      productCode: text(dto.productCode),
      productName: text(dto.productName),
      productTypeCode: text(dto.productTypeCode),
      unitName: text(dto.unitName),
      quantity: qty4(dto.quantity),
      unitPrice: money(dto.unitPrice),
      lineDiscountAmount: money(dto.lineDiscountAmount),
      taxRate: money(dto.taxRate),
      amountBeforeTax: amounts.amountBeforeTax.toFixed(2),
      amountWithTax: amounts.amountWithTax.toFixed(2),
      sourceLineId: dto.sourceLineId ?? null,
      isDeleted: false,
      createdBy: actorId || null,
      updatedBy: actorId || null,
      extraData: {},
    });
  }

  private async build(
    m: EntityManager,
    header: Pick<
      CaseGarage,
      'id' | 'separateInvoiceLines' | 'totalAmountWithTax'
    >,
  ): Promise<CaseInvoiceLinesResponse> {
    const lines = await findActiveInvoiceLines(m, header.id);
    return {
      items: lines.map(toInvoiceLineResponse),
      summary: summarizeInvoiceLines(
        header.separateInvoiceLines,
        lines,
        header.totalAmountWithTax,
      ),
    };
  }
}
