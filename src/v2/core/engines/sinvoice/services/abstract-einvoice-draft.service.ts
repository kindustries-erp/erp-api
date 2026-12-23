import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Not,
  type DataSource,
  type EntityManager,
  type EntityTarget,
} from 'typeorm';
import type {
  EinvoiceDocumentRef,
  EinvoiceDraftCreateResponse,
  EinvoiceDraftResponse,
  EinvoiceDraftSource,
  EinvoiceDraftsResponse,
  EinvoiceProposal,
} from '../contracts/einvoice-draft.contract';
import {
  EinvoiceDraftStatus,
  type BaseEinvoiceDraftEntity,
} from '../entities/base-einvoice-draft.entity';
import { einvoiceContentChanged } from '../helpers/einvoice-diff.helper';
import {
  einvoiceTransactionUuid,
  readEinvoiceLookup,
} from '../helpers/einvoice-lookup.helper';
import {
  SINVOICE_PORTAL_URL,
  einvoiceDraftEditUrl,
  einvoiceDraftPortalUrl,
  vnDateOf,
} from '../helpers/einvoice-portal.helper';
import { summarizeEinvoicePayload } from '../helpers/einvoice-summary.helper';
import { buildSinvoiceDraftPayload } from '../sinvoice-payload.builder';
import { SinvoiceApiError, SinvoiceClient } from '../sinvoice.client';
import type {
  SinvoiceCredentials,
  SinvoiceInvoicePayload,
  SinvoicePdfFile,
} from '../sinvoice.types';

/** Nháp kẹt `PENDING` quá thời gian này (tiến trình chết giữa chừng) thì tra lại trước khi cho tạo mới. */
const STALE_PENDING_MS = 2 * 60_000;

type InvoiceTemplate = Pick<
  SinvoiceCredentials,
  'templateCode' | 'invoiceSeries' | 'invoiceType'
>;
/** Tính nội dung hóa đơn để hiện trên màn hình, chưa cần tài khoản SInvoice. */
const NO_TEMPLATE: InvoiceTemplate = {
  templateCode: '',
  invoiceSeries: '',
  invoiceType: '1',
};

const sentPayloadOf = (d: BaseEinvoiceDraftEntity) =>
  d.requestPayload as unknown as SinvoiceInvoicePayload | null;

/** Id nội bộ của SInvoice, lưu trong `extra_data`. */
const sinvoiceIdOf = (
  d: Pick<BaseEinvoiceDraftEntity, 'extraData'>,
): string | null => {
  const id = d.extraData?.sinvoiceInvoiceId;
  return typeof id === 'string' && id ? id : null;
};

const editUrlOf = (
  d: Pick<BaseEinvoiceDraftEntity, 'status' | 'extraData'>,
): string | null => {
  const id = d.status === EinvoiceDraftStatus.SENT ? sinvoiceIdOf(d) : null;
  return id ? einvoiceDraftEditUrl(id) : null;
};

const portalUrlOf = (
  d: Pick<BaseEinvoiceDraftEntity, 'status' | 'createdAt' | 'supplierTaxCode'>,
  buyerTaxCode: string | null,
): string =>
  d.status === EinvoiceDraftStatus.ISSUED
    ? SINVOICE_PORTAL_URL
    : einvoiceDraftPortalUrl({
        createdAt: d.createdAt,
        supplierTaxCode: d.supplierTaxCode,
        buyerTaxCode,
      });

/** Link mở hóa đơn trên SInvoice: thẳng nháp nếu biết id, không thì trang danh sách hoặc trang chủ. */
export const einvoiceOpenUrl = (
  d: Pick<
    BaseEinvoiceDraftEntity,
    'status' | 'createdAt' | 'supplierTaxCode' | 'buyerTaxCode' | 'extraData'
  >,
): string => editUrlOf(d) ?? portalUrlOf(d, d.buyerTaxCode);

/** `current`: nội dung theo chứng từ hiện tại, chỉ có ở danh sách, để báo nháp đã lệch. */
export function toEinvoiceDraftResponse<R extends string>(
  d: BaseEinvoiceDraftEntity,
  current?: SinvoiceInvoicePayload | null,
): EinvoiceDraftResponse<R> {
  const summary = summarizeEinvoicePayload(sentPayloadOf(d));
  return {
    id: d.id,
    buyerRole: d.buyerRole as R,
    status: d.status,
    attempt: d.attempt,
    transactionUuid: d.transactionUuid,
    supplierTaxCode: d.supplierTaxCode,
    templateCode: d.templateCode,
    invoiceSeries: d.invoiceSeries,
    totalAmountWithTax: Number(d.totalAmountWithTax),
    summary,
    hasChanges:
      d.status === EinvoiceDraftStatus.SENT
        ? einvoiceContentChanged(sentPayloadOf(d), current)
        : null,
    portalUrl: portalUrlOf(d, summary?.buyerTaxCode ?? null),
    editUrl: editUrlOf(d),
    invoiceNo: d.invoiceNo,
    reservationCode: d.reservationCode,
    issuedAt: d.issuedAt,
    errorMessage: d.errorMessage,
    createdAt: d.createdAt,
  };
}

/**
 * Quy trình hóa đơn nháp Viettel SInvoice cho mọi loại chứng từ (`EinvoiceDraftSource`). Mỗi bên mua một nháp
 * còn hiệu lực: bấm lại trả nháp cũ; nháp lỗi thì tạo lại với mã giao dịch mới. Ghi dòng `PENDING` trong
 * transaction có khóa chứng từ rồi mới gọi Viettel ngoài transaction (tối đa 90 giây).
 */
export abstract class AbstractEinvoiceDraftService<
  T extends BaseEinvoiceDraftEntity,
> {
  private readonly logger = new Logger(this.constructor.name);

  protected constructor(
    protected readonly dataSource: DataSource,
    private readonly entity: EntityTarget<T>,
  ) {}

  protected abstract readCredentials(
    m: EntityManager,
  ): Promise<SinvoiceCredentials>;

  /** Tách ra để spec thay client giả. */
  protected clientFor(creds: SinvoiceCredentials): SinvoiceClient {
    return new SinvoiceClient(creds);
  }

  async list<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
  ): Promise<EinvoiceDraftsResponse<R>> {
    const m = this.dataSource.manager;
    const doc = await source.load(m, ref, false);
    const drafts = (await m.find(this.entity, {
      where: { ...this.keyOf(source, ref), isDeleted: false } as never,
      order: { createdAt: 'DESC' } as never,
    })) as T[];
    const availableRoles = source.availableRoles(doc);
    const proposals: EinvoiceProposal<R>[] = [];
    const current = new Map<string, SinvoiceInvoicePayload | null>();
    for (const role of availableRoles) {
      const { payload, ...proposal } = await this.propose(m, source, doc, role);
      proposals.push(proposal);
      current.set(role, payload);
    }
    return {
      items: drafts.map((d) =>
        toEinvoiceDraftResponse<R>(d, current.get(d.buyerRole)),
      ),
      extraData: {
        availableRoles,
        proposals,
        blockedReason: source.blockedReason(doc),
        portalUrl: SINVOICE_PORTAL_URL,
      },
    };
  }

  async create<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
    role: R,
    actorId: string,
  ): Promise<EinvoiceDraftCreateResponse<R>> {
    const key = { ...this.keyOf(source, ref), buyerRole: role };
    await this.settleStalePending(key);
    const prepared = await this.dataSource.transaction(async (m) => {
      const doc = await source.load(m, ref, true);
      const live = (await m.findOne(this.entity, {
        where: {
          ...key,
          isDeleted: false,
          status: Not(EinvoiceDraftStatus.FAILED),
        } as never,
      })) as T | null;
      if (live) return { created: false as const, draft: live };
      source.assertRoleAllowed(doc, role);
      const creds = await this.readCredentials(m);
      const attempt = (await m.count(this.entity, { where: key as never })) + 1;
      const { code, branchId } = source.describe(doc);
      const transactionUuid = einvoiceTransactionUuid(
        code,
        source.roleCode(role),
        attempt,
        randomUUID(),
      );
      const payload = await this.buildPayload(
        m,
        source,
        doc,
        role,
        creds,
        transactionUuid,
      );
      const summary = summarizeEinvoicePayload(payload);
      const draft = (await m.save(
        m.create(this.entity, {
          ...key,
          documentCode: code,
          branchId,
          buyerName: summary?.buyerName ?? null,
          buyerTaxCode: summary?.buyerTaxCode ?? null,
          attempt,
          transactionUuid,
          status: EinvoiceDraftStatus.PENDING,
          supplierTaxCode: creds.supplierTaxCode,
          templateCode: creds.templateCode,
          invoiceSeries: creds.invoiceSeries,
          totalAmountWithTax:
            payload.summarizeInfo.totalAmountWithTax.toFixed(2),
          requestPayload: payload,
          createdBy: actorId || null,
          isDeleted: false,
          extraData: source.snapshot?.(doc) ?? {},
        } as never),
      )) as T;
      return { created: true as const, draft, creds, payload };
    });
    if (!prepared.created)
      return { created: false, draft: toEinvoiceDraftResponse(prepared.draft) };
    const draft = await this.send(
      prepared.draft,
      prepared.creds,
      prepared.payload,
    );
    if (draft.status === EinvoiceDraftStatus.FAILED)
      throw new BadRequestException(
        `Không tạo được hóa đơn nháp: ${draft.errorMessage ?? 'lỗi không rõ'}`,
      );
    return { created: true, draft: toEinvoiceDraftResponse(draft) };
  }

  /** PDF xem trước theo dữ liệu hiện tại của chứng từ, không lưu gì (cả ERP lẫn Viettel). */
  async preview<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
    role: R,
  ): Promise<SinvoicePdfFile> {
    const m = this.dataSource.manager;
    const doc = await source.load(m, ref, false);
    source.assertRoleAllowed(doc, role);
    const creds = await this.readCredentials(m);
    const uuid = einvoiceTransactionUuid(
      source.describe(doc).code,
      source.roleCode(role),
      0,
      randomUUID(),
    );
    return this.callPdf(
      creds,
      await this.buildPayload(m, source, doc, role, creds, uuid),
    );
  }

  /** "Xem nháp": dựng lại PDF từ đúng payload đã gửi. */
  async pdf<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
    draftId: string,
  ): Promise<SinvoicePdfFile> {
    const m = this.dataSource.manager;
    await source.load(m, ref, false);
    const payload = sentPayloadOf(
      await this.findDraft(m, source, ref, draftId),
    );
    if (!payload)
      throw new BadRequestException('Nháp không còn dữ liệu đã gửi.');
    return this.callPdf(await this.readCredentials(m), payload);
  }

  /** Tra theo mã giao dịch: phát hành rồi thì lưu số hóa đơn; nháp bị xóa trên SInvoice thì chuyển `FAILED`. */
  async refresh<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
    draftId: string,
  ): Promise<EinvoiceDraftResponse<R>> {
    const m = this.dataSource.manager;
    await source.load(m, ref, false);
    const draft = await this.findDraft(m, source, ref, draftId);
    if (draft.status === EinvoiceDraftStatus.FAILED)
      return toEinvoiceDraftResponse(draft);
    const creds = await this.readCredentials(m);
    return toEinvoiceDraftResponse(await this.applyLookup(draft, creds));
  }

  /**
   * "Cập nhật nháp": Viettel không có API sửa hay xóa nháp, nên người dùng xóa nháp cũ trên SInvoice trước.
   * Tra lại thấy đã xóa thì tạo nháp mới theo chứng từ hiện tại; còn nháp hoặc đã phát hành thì 409. Nháp cũ
   * đã `FAILED` (bấm lần hai, hoặc lần trước tạo mới bị lỗi) thì đi thẳng vào `create`.
   */
  async replace<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
    draftId: string,
    actorId: string,
  ): Promise<EinvoiceDraftCreateResponse<R>> {
    const m = this.dataSource.manager;
    const doc = await source.load(m, ref, false);
    const old = await this.findDraft(m, source, ref, draftId);
    const role = old.buyerRole as R;
    if (old.status !== EinvoiceDraftStatus.FAILED) {
      if (
        old.status === EinvoiceDraftStatus.PENDING &&
        Date.now() - old.createdAt.getTime() < STALE_PENDING_MS
      )
        throw new ConflictException('Nháp đang được gửi, hãy thử lại sau.');
      // Kiểm dữ liệu mới trước, để chứng từ lỗi thì nháp cũ còn nguyên.
      source.assertRoleAllowed(doc, role);
      const creds = await this.readCredentials(m);
      await this.buildPayload(m, source, doc, role, creds, '');
      const now = await this.applyLookup(old, creds);
      if (now.status === EinvoiceDraftStatus.ISSUED)
        throw new ConflictException(
          `Hóa đơn đã phát hành (số ${now.invoiceNo}), không cập nhật nháp được.`,
        );
      if (now.status !== EinvoiceDraftStatus.FAILED)
        throw new ConflictException(
          `Nháp cũ (mã giao dịch ${old.transactionUuid}) vẫn còn trên SInvoice. Hãy xóa nháp đó rồi thử lại.`,
        );
    }
    return this.create(source, ref, role, actorId);
  }

  private keyOf<D, R extends string>(
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
  ) {
    return { documentType: source.documentType, documentId: ref.documentId };
  }

  /** Hóa đơn sẽ tạo theo dữ liệu hiện tại; thiếu hoặc lệch dữ liệu thì trả lý do, không ném lỗi. */
  private async propose<D, R extends string>(
    m: EntityManager,
    source: EinvoiceDraftSource<D, R>,
    doc: D,
    role: R,
  ): Promise<EinvoiceProposal<R> & { payload: SinvoiceInvoicePayload | null }> {
    const base = {
      buyerRole: role,
      caseAmount: source.targetAmount(doc, role),
    };
    try {
      const payload = await this.buildPayload(
        m,
        source,
        doc,
        role,
        NO_TEMPLATE,
        '',
      );
      return {
        ...base,
        summary: summarizeEinvoicePayload(payload),
        error: null,
        payload,
      };
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
      return { ...base, summary: null, error: e.message, payload: null };
    }
  }

  private async buildPayload<D, R extends string>(
    m: EntityManager,
    source: EinvoiceDraftSource<D, R>,
    doc: D,
    role: R,
    template: InvoiceTemplate,
    transactionUuid: string,
  ): Promise<SinvoiceInvoicePayload> {
    const content = await source.buildContent(m, doc, role);
    try {
      return buildSinvoiceDraftPayload(template, {
        ...content,
        transactionUuid,
      });
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  private save(draft: T, patch: Partial<BaseEinvoiceDraftEntity>): Promise<T> {
    return this.dataSource
      .getRepository(this.entity)
      .save({ ...draft, ...patch } as never) as unknown as Promise<T>;
  }

  private async send(
    draft: T,
    creds: SinvoiceCredentials,
    payload: SinvoiceInvoicePayload,
  ): Promise<T> {
    let responsePayload: Record<string, unknown>;
    try {
      responsePayload = await this.clientFor(creds).createDraft(payload);
    } catch (e) {
      // Hết thời gian chờ: chưa biết Viettel đã nhận chưa, tra theo mã giao dịch.
      if (e instanceof SinvoiceApiError && e.timeout)
        return this.applyLookup(draft, creds);
      return this.save(draft, {
        status: EinvoiceDraftStatus.FAILED,
        errorMessage: this.errorText(e),
      });
    }
    const sent = await this.save(draft, {
      status: EinvoiceDraftStatus.SENT,
      responsePayload,
    });
    return this.attachSinvoiceId(sent, creds);
  }

  private async applyLookup(draft: T, creds: SinvoiceCredentials): Promise<T> {
    // Tra bằng tài khoản khác thì Viettel báo không thấy, dễ hiểu nhầm là nháp đã xóa.
    if (draft.supplierTaxCode !== creds.supplierTaxCode)
      throw new BadRequestException(
        `Nháp thuộc MST ${draft.supplierTaxCode}, khác tài khoản SInvoice đang cấu hình (${creds.supplierTaxCode}) nên không tra được.`,
      );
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
      return this.save(draft, {
        status: EinvoiceDraftStatus.ISSUED,
        invoiceNo: state.invoiceNo,
        reservationCode: state.reservationCode,
        issuedAt: state.issuedAt,
        errorMessage: null,
      });
    if (state.kind === 'DRAFT')
      return this.attachSinvoiceId(
        draft.status === EinvoiceDraftStatus.SENT
          ? draft
          : await this.save(draft, {
              status: EinvoiceDraftStatus.SENT,
              errorMessage: null,
            }),
        creds,
      );
    return this.save(draft, {
      status: EinvoiceDraftStatus.FAILED,
      errorMessage:
        draft.status === EinvoiceDraftStatus.PENDING
          ? 'SInvoice chưa nhận nháp.'
          : 'Nháp không còn trên SInvoice (đã bị xóa).',
    });
  }

  /** Lưu id nội bộ để mở thẳng nháp. Không tra được thì bỏ qua, lần "Kiểm tra trạng thái" sau tra lại. */
  private async attachSinvoiceId(
    draft: T,
    creds: SinvoiceCredentials,
  ): Promise<T> {
    if (sinvoiceIdOf(draft)) return draft;
    try {
      const sinvoiceInvoiceId = await this.clientFor(creds).findInvoiceId({
        transactionUuid: draft.transactionUuid,
        date: vnDateOf(draft.createdAt),
        invoiceSeries: draft.invoiceSeries,
      });
      if (!sinvoiceInvoiceId) return draft;
      return await this.save(draft, {
        extraData: { ...draft.extraData, sinvoiceInvoiceId },
      });
    } catch (e) {
      this.logger.warn(
        `Không tra được id SInvoice của nháp ${draft.id}: ${this.errorText(e)}`,
      );
      return draft;
    }
  }

  /** Nháp kẹt `PENDING` quá lâu: tra lại để khỏi chặn tạo mới. Lỗi tra cứu thì bỏ qua, giữ nguyên. */
  private async settleStalePending(key: object): Promise<void> {
    const m = this.dataSource.manager;
    const stale = (await m.findOne(this.entity, {
      where: {
        ...key,
        isDeleted: false,
        status: EinvoiceDraftStatus.PENDING,
      } as never,
    })) as T | null;
    if (!stale || Date.now() - stale.createdAt.getTime() < STALE_PENDING_MS)
      return;
    try {
      await this.applyLookup(stale, await this.readCredentials(m));
    } catch (e) {
      this.logger.warn(
        `Không tra được nháp kẹt ${stale.id}: ${this.errorText(e)}`,
      );
    }
  }

  private async callPdf(
    creds: SinvoiceCredentials,
    payload: SinvoiceInvoicePayload,
  ): Promise<SinvoicePdfFile> {
    try {
      return await this.clientFor(creds).previewDraft(payload);
    } catch (e) {
      throw new BadRequestException(this.errorText(e));
    }
  }

  private async findDraft<D, R extends string>(
    m: EntityManager,
    source: EinvoiceDraftSource<D, R>,
    ref: EinvoiceDocumentRef,
    id: string,
  ): Promise<T> {
    const d = (await m.findOne(this.entity, {
      where: { id, ...this.keyOf(source, ref), isDeleted: false } as never,
    })) as T | null;
    if (!d) throw new NotFoundException('Không tìm thấy hóa đơn nháp.');
    return d;
  }

  private errorText(e: unknown): string {
    if (e instanceof SinvoiceApiError || e instanceof BadRequestException)
      return e.message;
    this.logger.error(`SInvoice lỗi không mong đợi: ${(e as Error)?.message}`);
    return 'Lỗi không mong đợi khi gọi SInvoice.';
  }
}
