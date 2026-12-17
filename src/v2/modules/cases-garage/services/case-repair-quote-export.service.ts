import { Injectable, Logger } from '@nestjs/common';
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
  buildRepairQuoteWorkbook,
  repairQuoteFileName,
} from '../export/repair-quote/repair-quote-workbook.builder';
import { buildRepairQuoteModel } from '../export/repair-quote/repair-quote.model';
import { CaseDetailQueryService } from './case-detail-query.service';

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Xuất Excel "Báo giá sửa chữa" của một phiếu (cùng bố cục bản in A4 phía web). Đầu công ty lấy từ Hồ sơ
 * công ty; logo đọc thẳng file đã upload, không đọc được (thiếu, lỗi, WEBP/SVG) thì dùng logo dự phòng.
 */
@Injectable()
export class CaseRepairQuoteExportService {
  private readonly logger = new Logger(CaseRepairQuoteExportService.name);

  constructor(
    private readonly detail: CaseDetailQueryService,
    private readonly companyProfile: CompanyProfileManagementService,
    private readonly files: FilesService,
  ) {}

  async export(
    branchId: string | undefined,
    id: string,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const record = await this.detail.findById(branchId, id);
    const profile = await this.companyProfile.getProfile().catch(() => null);
    const logo =
      (await this.loadLogo(profile?.logo ?? null)) ?? fallbackQuoteLogo();
    const buffer = await buildRepairQuoteWorkbook(
      buildRepairQuoteModel(record),
      profile
        ? {
            companyName: profile.companyName,
            address: profile.address,
            phone: profile.mobiPhone,
          }
        : undefined,
      logo,
    );
    return { buffer, fileName: repairQuoteFileName(record.caseCode) };
  }

  private async loadLogo(logo: string | null): Promise<QuoteLogoImage | null> {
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
