import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  EinvoiceDraftCreateResponse,
  EinvoiceDraftResponse,
  EinvoiceDraftSource,
  SinvoicePdfFile,
} from '@/v2/core/engines/sinvoice';
import type {
  CreateManualEinvoiceDto,
  ManualEinvoiceDto,
} from '../dto/manual-einvoice.dto';
import { EinvoiceDraftFinance } from '../entities/einvoice-draft-finance.entity';
import {
  MANUAL_EINVOICE_DOCUMENT,
  ManualEinvoiceSource,
  type ManualEinvoiceRole,
} from '../sources/manual-einvoice.source';
import { EinvoiceDraftsFinanceService } from './einvoice-drafts-finance.service';

/** `documentId` giả cho xem trước: chưa có chứng từ và không ghi gì. */
const PREVIEW_DOCUMENT_ID = '00000000-0000-0000-0000-000000000000';

/** Thao tác từ màn hình nháp chung: tạo nháp nhập tay, và xem, tra, thay nháp của mọi loại chứng từ. */
@Injectable()
export class EinvoiceDraftActionsService {
  constructor(
    @InjectRepository(EinvoiceDraftFinance)
    private readonly repo: Repository<EinvoiceDraftFinance>,
    private readonly drafts: EinvoiceDraftsFinanceService,
  ) {}

  createManual(
    branchId: string | undefined,
    { documentId, ...input }: CreateManualEinvoiceDto,
    actorId: string,
  ): Promise<EinvoiceDraftCreateResponse<ManualEinvoiceRole>> {
    return this.drafts.create(
      new ManualEinvoiceSource(input),
      { branchId, documentId },
      'CUSTOMER',
      actorId,
    );
  }

  previewManual(
    branchId: string | undefined,
    input: ManualEinvoiceDto,
  ): Promise<SinvoicePdfFile> {
    return this.drafts.preview(
      new ManualEinvoiceSource(input),
      { branchId, documentId: PREVIEW_DOCUMENT_ID },
      'CUSTOMER',
    );
  }

  async pdf(
    branchId: string | undefined,
    id: string,
  ): Promise<SinvoicePdfFile> {
    const { source, documentId } = await this.resolve(id);
    return this.drafts.pdf(source, { branchId, documentId }, id);
  }

  async refresh(
    branchId: string | undefined,
    id: string,
  ): Promise<EinvoiceDraftResponse> {
    const { source, documentId } = await this.resolve(id);
    return this.drafts.refresh(source, { branchId, documentId }, id);
  }

  async replace(
    branchId: string | undefined,
    id: string,
    manual: ManualEinvoiceDto | undefined,
    actorId: string,
  ): Promise<EinvoiceDraftCreateResponse> {
    const { source, documentId } = await this.resolve(id, manual);
    return this.drafts.replace(source, { branchId, documentId }, id, actorId);
  }

  /** Quyền theo chi nhánh do `source.load` kiểm. */
  private async resolve(
    id: string,
    manual?: ManualEinvoiceDto,
  ): Promise<{ source: EinvoiceDraftSource<unknown>; documentId: string }> {
    const draft = await this.repo.findOne({ where: { id, isDeleted: false } });
    if (!draft) throw new NotFoundException('Không tìm thấy hóa đơn nháp.');
    const { documentType, documentId } = draft;
    if (documentType === MANUAL_EINVOICE_DOCUMENT)
      return {
        source: new ManualEinvoiceSource(
          manual,
        ) as unknown as EinvoiceDraftSource<unknown>,
        documentId,
      };
    if (manual)
      throw new BadRequestException(
        'Nháp này lấy nội dung từ chứng từ, hãy sửa trên chứng từ.',
      );
    const source = this.drafts.sourceOf(documentType);
    if (!source)
      throw new BadRequestException(
        `Chưa hỗ trợ thao tác nháp loại ${documentType}.`,
      );
    return { source, documentId };
  }
}
