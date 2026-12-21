import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Not, type EntityManager } from 'typeorm';
import {
  SinvoiceApiError,
  SinvoiceClient,
  buildSinvoiceDraftPayload,
  type SinvoiceCredentials,
  type SinvoiceInvoicePayload,
} from '@/v2/core/engines/sinvoice';
import { GarageCustomer } from '@/v2/modules/customers-garage/entities/garage-customer.entity';
import type {
  CaseEinvoiceDraftCreateResponse,
  CaseEinvoiceDraftResponse,
  CaseEinvoiceDraftsResponse,
  CaseEinvoicePdfResponse,
} from '../dto/case-einvoice-draft.dto';
import {
  CaseEinvoiceDraftGarage,
  EinvoiceBuyerRole,
  EinvoiceDraftStatus,
} from '../entities/case-einvoice-draft-garage.entity';
import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import {
  assertEinvoiceRoleAllowed,
  einvoiceAvailableRoles,
  einvoiceBuyer,
  einvoiceNote,
  einvoiceTargetAmount,
  einvoiceTransactionUuid,
  pickEinvoiceSourceLines,
  readEinvoiceLookup,
  toEinvoiceLines,
} from '../helpers/case-einvoice-draft.helper';
import { findActiveInvoiceLines } from '../helpers/case-invoice-lines.store';
import { isLineDeleted } from '../helpers/case-override.helper';
import { readSinvoiceCredentials } from '../helpers/sinvoice-credentials.reader';
import { CaseCommandService } from './case-command.service';

export const SINVOICE_PORTAL_URL = 'https://vinvoice.viettel.vn/';
/** Nháp kẹt `PENDING` quá thời gian này (tiến trình chết giữa chừng) thì tra lại trước khi cho tạo mới. */
const STALE_PENDING_MS = 2 * 60_000;

const toResponse = (d: CaseEinvoiceDraftGarage): CaseEinvoiceDraftResponse => ({
  id: d.id,
  buyerRole: d.buyerRole,
  status: d.status,
  attempt: d.attempt,
  transactionUuid: d.transactionUuid,
  supplierTaxCode: d.supplierTaxCode,
  templateCode: d.templateCode,
  invoiceSeries: d.invoiceSeries,
  totalAmountWithTax: Number(d.totalAmountWithTax),
  invoiceNo: d.invoiceNo,
  reservationCode: d.reservationCode,
  issuedAt: d.issuedAt,
  errorMessage: d.errorMessage,
  createdAt: d.createdAt,
});

/**
 * Hóa đơn nháp Viettel SInvoice từ phiếu dịch vụ. Mỗi người mua (khách, bảo hiểm) một nháp còn hiệu lực:
 * bấm lại trả nháp cũ; nháp lỗi thì tạo lại với mã giao dịch mới. Ghi dòng `PENDING` trong transaction có
 * khóa phiếu rồi mới gọi Viettel ngoài transaction (tối đa 90 giây).
 */
@Injectable()
export class CaseEinvoiceDraftService {
  private readonly logger = new Logger(CaseEinvoiceDraftService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
  ) {}

  /** Tách ra để spec thay client giả. */
  protected clientFor(creds: SinvoiceCredentials): SinvoiceClient {
    return new SinvoiceClient(creds);
  }

  async list(
    branchId: string | undefined,
    caseId: string,
  ): Promise<CaseEinvoiceDraftsResponse> {
    const m = this.dataSource.manager;
    const header = await this.cases.findOwned(m, branchId, caseId);
    const drafts = await m.find(CaseEinvoiceDraftGarage, {
      where: { caseId, isDeleted: false },
      order: { createdAt: 'DESC' },
    });
    return {
      items: drafts.map(toResponse),
      extraData: {
        availableRoles: einvoiceAvailableRoles(header),
        portalUrl: SINVOICE_PORTAL_URL,
      },
    };
  }

  async create(
    branchId: string | undefined,
    caseId: string,
    role: EinvoiceBuyerRole,
    actorId: string,
  ): Promise<CaseEinvoiceDraftCreateResponse> {
    await this.settleStalePending(caseId, role);
    const prepared = await this.dataSource.transaction(async (m) => {
      const header = await this.cases.findOwned(m, branchId, caseId, true);
      const live = await this.findLive(m, caseId, role);
      if (live) return { created: false as const, draft: live };
      assertEinvoiceRoleAllowed(header, role);
      const creds = await readSinvoiceCredentials(m);
      const attempt =
        (await m.count(CaseEinvoiceDraftGarage, {
          where: { caseId, buyerRole: role },
        })) + 1;
      const transactionUuid = einvoiceTransactionUuid(
        header.caseCode,
        role,
        attempt,
        randomUUID(),
      );
      const payload = await this.buildPayload(
        m,
        header,
        role,
        creds,
        transactionUuid,
      );
      const draft = await m.save(
        m.create(CaseEinvoiceDraftGarage, {
          caseId,
          buyerRole: role,
          attempt,
          transactionUuid,
          status: EinvoiceDraftStatus.PENDING,
          supplierTaxCode: creds.supplierTaxCode,
          templateCode: creds.templateCode,
          invoiceSeries: creds.invoiceSeries,
          totalAmountWithTax:
            payload.summarizeInfo.totalAmountWithTax.toFixed(2),
          requestPayload: payload as unknown as Record<string, unknown>,
          createdBy: actorId || null,
          isDeleted: false,
          extraData: {},
        }),
      );
      return { created: true as const, draft, creds, payload };
    });
    if (!prepared.created)
      return { created: false, draft: toResponse(prepared.draft) };
    const draft = await this.send(
      prepared.draft,
      prepared.creds,
      prepared.payload,
    );
    if (draft.status === EinvoiceDraftStatus.FAILED)
      throw new BadRequestException(
        `Không tạo được hóa đơn nháp: ${draft.errorMessage ?? 'lỗi không rõ'}`,
      );
    return { created: true, draft: toResponse(draft) };
  }

  /** PDF xem trước theo dữ liệu hiện tại của phiếu, không lưu gì (cả ERP lẫn Viettel). */
  async preview(
    branchId: string | undefined,
    caseId: string,
    role: EinvoiceBuyerRole,
  ): Promise<CaseEinvoicePdfResponse> {
    const m = this.dataSource.manager;
    const header = await this.cases.findOwned(m, branchId, caseId);
    assertEinvoiceRoleAllowed(header, role);
    const creds = await readSinvoiceCredentials(m);
    const payload = await this.buildPayload(
      m,
      header,
      role,
      creds,
      einvoiceTransactionUuid(header.caseCode, role, 0, randomUUID()),
    );
    return this.callPdf(creds, payload);
  }

  /** "Xem nháp": dựng lại PDF từ đúng payload đã gửi. */
  async pdf(
    branchId: string | undefined,
    caseId: string,
    draftId: string,
  ): Promise<CaseEinvoicePdfResponse> {
    const m = this.dataSource.manager;
    await this.cases.findOwned(m, branchId, caseId);
    const draft = await this.findDraft(m, caseId, draftId);
    if (!draft.requestPayload)
      throw new BadRequestException('Nháp không còn dữ liệu đã gửi.');
    const creds = await readSinvoiceCredentials(m);
    return this.callPdf(
      creds,
      draft.requestPayload as unknown as SinvoiceInvoicePayload,
    );
  }

  /** Tra theo mã giao dịch: phát hành rồi thì lưu số hóa đơn; nháp bị xóa trên SInvoice thì chuyển `FAILED`. */
  async refresh(
    branchId: string | undefined,
    caseId: string,
    draftId: string,
  ): Promise<CaseEinvoiceDraftResponse> {
    const m = this.dataSource.manager;
    await this.cases.findOwned(m, branchId, caseId);
    const draft = await this.findDraft(m, caseId, draftId);
    if (draft.status === EinvoiceDraftStatus.FAILED) return toResponse(draft);
    const creds = await readSinvoiceCredentials(m);
    return toResponse(await this.applyLookup(draft, creds));
  }

  private async buildPayload(
    m: EntityManager,
    header: CaseGarage,
    role: EinvoiceBuyerRole,
    creds: SinvoiceCredentials,
    transactionUuid: string,
  ): Promise<SinvoiceInvoicePayload> {
    const actual = header.separateInvoiceLines
      ? []
      : (await m.find(CaseLineGarage, { where: { caseId: header.id } })).filter(
          (l) => !l.externalDeletedAt && !isLineDeleted(l.overrides ?? {}),
        );
    const invoiceLines = header.separateInvoiceLines
      ? await findActiveInvoiceLines(m, header.id)
      : [];
    const source = pickEinvoiceSourceLines(header, invoiceLines, actual);
    const customer =
      role === EinvoiceBuyerRole.CUSTOMER && header.customerId
        ? await m.findOne(GarageCustomer, { where: { id: header.customerId } })
        : null;
    try {
      return buildSinvoiceDraftPayload(creds, {
        transactionUuid,
        buyer: einvoiceBuyer(header, role, customer),
        lines: toEinvoiceLines(source, einvoiceTargetAmount(header, role)),
        invoiceNote: einvoiceNote(header),
      });
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException((e as Error).message);
    }
  }

  private async send(
    draft: CaseEinvoiceDraftGarage,
    creds: SinvoiceCredentials,
    payload: SinvoiceInvoicePayload,
  ): Promise<CaseEinvoiceDraftGarage> {
    const repo = this.dataSource.getRepository(CaseEinvoiceDraftGarage);
    try {
      const res = await this.clientFor(creds).createDraft(payload);
      return repo.save({
        ...draft,
        status: EinvoiceDraftStatus.SENT,
        responsePayload: res,
      });
    } catch (e) {
      // Hết thời gian chờ: chưa biết Viettel đã nhận chưa, tra theo mã giao dịch.
      if (e instanceof SinvoiceApiError && e.timeout)
        return this.applyLookup(draft, creds);
      return repo.save({
        ...draft,
        status: EinvoiceDraftStatus.FAILED,
        errorMessage: this.errorText(e),
      });
    }
  }

  private async applyLookup(
    draft: CaseEinvoiceDraftGarage,
    creds: SinvoiceCredentials,
  ): Promise<CaseEinvoiceDraftGarage> {
    const repo = this.dataSource.getRepository(CaseEinvoiceDraftGarage);
    let state: ReturnType<typeof readEinvoiceLookup>;
    try {
      state = readEinvoiceLookup(
        await this.clientFor(creds).searchByTransactionUuid(
          draft.transactionUuid,
        ),
        draft.invoiceSeries,
      );
    } catch (e) {
      throw new BadRequestException(this.errorText(e));
    }
    if (state.kind === 'ISSUED')
      return repo.save({
        ...draft,
        status: EinvoiceDraftStatus.ISSUED,
        invoiceNo: state.invoiceNo,
        reservationCode: state.reservationCode,
        issuedAt: state.issuedAt,
        errorMessage: null,
      });
    if (state.kind === 'DRAFT')
      return draft.status === EinvoiceDraftStatus.SENT
        ? draft
        : repo.save({
            ...draft,
            status: EinvoiceDraftStatus.SENT,
            errorMessage: null,
          });
    return repo.save({
      ...draft,
      status: EinvoiceDraftStatus.FAILED,
      errorMessage:
        draft.status === EinvoiceDraftStatus.PENDING
          ? 'SInvoice chưa nhận nháp.'
          : 'Nháp không còn trên SInvoice (đã bị xóa).',
    });
  }

  /** Nháp kẹt `PENDING` quá lâu: tra lại để khỏi chặn tạo mới. Lỗi tra cứu thì bỏ qua, giữ nguyên. */
  private async settleStalePending(caseId: string, role: EinvoiceBuyerRole) {
    const stale = await this.dataSource.manager.findOne(
      CaseEinvoiceDraftGarage,
      {
        where: {
          caseId,
          buyerRole: role,
          isDeleted: false,
          status: EinvoiceDraftStatus.PENDING,
        },
      },
    );
    if (!stale || Date.now() - stale.createdAt.getTime() < STALE_PENDING_MS)
      return;
    try {
      await this.applyLookup(
        stale,
        await readSinvoiceCredentials(this.dataSource.manager),
      );
    } catch (e) {
      this.logger.warn(
        `Không tra được nháp kẹt ${stale.id}: ${this.errorText(e)}`,
      );
    }
  }

  private async callPdf(
    creds: SinvoiceCredentials,
    payload: SinvoiceInvoicePayload,
  ): Promise<CaseEinvoicePdfResponse> {
    try {
      return await this.clientFor(creds).previewDraft(payload);
    } catch (e) {
      throw new BadRequestException(this.errorText(e));
    }
  }

  private findLive(m: EntityManager, caseId: string, role: EinvoiceBuyerRole) {
    return m.findOne(CaseEinvoiceDraftGarage, {
      where: {
        caseId,
        buyerRole: role,
        isDeleted: false,
        status: Not(EinvoiceDraftStatus.FAILED),
      },
    });
  }

  private async findDraft(m: EntityManager, caseId: string, id: string) {
    const d = await m.findOne(CaseEinvoiceDraftGarage, {
      where: { id, caseId, isDeleted: false },
    });
    if (!d) throw new NotFoundException('Không tìm thấy hóa đơn nháp.');
    return d;
  }

  private errorText(e: unknown): string {
    if (e instanceof SinvoiceApiError) return e.message;
    this.logger.error(`SInvoice lỗi không mong đợi: ${(e as Error)?.message}`);
    return 'Lỗi không mong đợi khi gọi SInvoice.';
  }
}
