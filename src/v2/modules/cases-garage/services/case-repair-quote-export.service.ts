import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { CaseLineSet } from '../dto/case-invoice-line.dto';
import { assertInvoiceLinesMatched } from '../helpers/case-invoice-lines.helper';
import { FilesService } from '@/files/files.service';
import { CompanyProfileManagementService } from '@/v2/modules/company-profile-management';
import {
  decodeDataUriLogo,
  fallbackQuoteLogo,
  logoFileId,
  readQuoteLogo,
  type QuoteLogoImage,
} from '../export/repair-quote/repair-quote-logo';
import {
  buildInsuranceSettlementWorkbook,
  buildRepairQuoteWorkbook,
  repairQuoteFileName,
} from '../export/repair-quote/repair-quote-workbook.builder';
import { buildRepairQuoteInsurance } from '../export/repair-quote/repair-quote-insurance.model';
import { buildRepairQuoteModel } from '../export/repair-quote/repair-quote.model';
import { CaseDetailQueryService } from './case-detail-query.service';
import { CaseInvoiceLineService } from './case-invoice-line.service';

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Xuất Excel "Báo giá sửa chữa" và "Quyết toán lệnh" của một phiếu (cùng bố cục bản in A4 phía web). Đầu công ty lấy từ Hồ sơ
 * công ty; logo đọc thẳng file đã upload: logo chứng từ, rồi logo web, cả hai không đọc được (thiếu, lỗi, WEBP/SVG)
 * thì dùng logo dự phòng.
 */
@Injectable()
export class CaseRepairQuoteExportService {
  private readonly logger = new Logger(CaseRepairQuoteExportService.name);

  constructor(
    private readonly detail: CaseDetailQueryService,
    private readonly companyProfile: CompanyProfileManagementService,
    private readonly files: FilesService,
    private readonly invoiceLines: CaseInvoiceLineService,
  ) {}

  async export(
    branchId: string | undefined,
    id: string,
    lineSet?: CaseLineSet,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const { record, model, profile, logo, useInvoice } = await this.prepare(
      branchId,
      id,
      lineSet,
    );
    const buffer = await buildRepairQuoteWorkbook(
      model,
      profile
        ? {
            companyName: profile.companyName,
            address: profile.address,
            phone: profile.mobiPhone,
          }
        : undefined,
      logo,
    );
    return {
      buffer,
      fileName: repairQuoteFileName(record.caseCode, useInvoice),
    };
  }

  /** Excel "Quyết toán lệnh", cùng bố cục bản in A4; xe thường thì phần bảo hiểm bằng 0. */
  async exportSettlement(
    branchId: string | undefined,
    id: string,
    lineSet?: CaseLineSet,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const { record, model, logo, useInvoice } = await this.prepare(
      branchId,
      id,
      lineSet,
    );
    return {
      buffer: await buildInsuranceSettlementWorkbook(
        model.party,
        model.insurance ?? buildRepairQuoteInsurance(record, model),
        logo,
      ),
      fileName: repairQuoteFileName(
        record.caseCode,
        useInvoice,
        'QuyetToanLenh',
      ),
    };
  }

  /** Phiếu, bộ dòng đã chọn, hồ sơ công ty và logo: phần chung của hai file. */
  private async prepare(
    branchId: string | undefined,
    id: string,
    lineSet: CaseLineSet | undefined,
  ) {
    const record = await this.detail.findById(branchId, id);
    const useInvoice = this.resolveLineSet(record, lineSet);
    const invoiceItems = useInvoice
      ? (await this.invoiceLines.list(branchId, id)).items
      : undefined;
    const profile = await this.companyProfile.getProfile().catch(() => null);
    const logo =
      (await this.loadLogo(profile?.documentLogo)) ??
      (await this.loadLogo(profile?.logo)) ??
      fallbackQuoteLogo();
    const model = buildRepairQuoteModel(record, invoiceItems);
    return { record, model, profile, logo, useInvoice };
  }

  /**
   * Phiếu bật dòng hóa đơn riêng: bắt buộc chọn bộ dòng (web hỏi người dùng); chọn dòng hóa đơn thì
   * tổng phải khớp tổng phiếu. Phiếu chưa bật chỉ xuất dòng thực làm.
   */
  private resolveLineSet(
    record: Awaited<ReturnType<CaseDetailQueryService['findById']>>,
    lineSet: CaseLineSet | undefined,
  ): boolean {
    const summary = record.invoiceLinesSummary;
    if (!summary.enabled) {
      if (lineSet === 'INVOICE')
        throw new BadRequestException(
          'Phiếu chưa bật chế độ xuất hóa đơn theo hạng mục riêng.',
        );
      return false;
    }
    if (!lineSet)
      throw new BadRequestException(
        'Phiếu có hai loại dịch vụ: cần chọn xuất dịch vụ thực làm hay dịch vụ xuất hóa đơn.',
      );
    if (lineSet === 'ACTUAL') return false;
    assertInvoiceLinesMatched(
      summary,
      'Không xuất được file theo dòng hóa đơn: ',
    );
    return true;
  }

  private async loadLogo(
    logo: string | null | undefined,
  ): Promise<QuoteLogoImage | null> {
    if (!logo?.trim()) return null;
    try {
      const inline = decodeDataUriLogo(logo);
      if (inline) return readQuoteLogo(inline);
      const fileId = logoFileId(logo);
      if (!fileId) return null;
      const { stream } = await this.files.getFileStream(fileId);
      return readQuoteLogo(
        await streamToBuffer(stream as NodeJS.ReadableStream),
      );
    } catch (error) {
      this.logger.warn(`Không đọc được logo công ty: ${String(error)}`);
      return null;
    }
  }
}
