import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  EinvoiceDocumentRef,
  EinvoiceDraftContent,
  EinvoiceDraftSource,
} from '@/v2/core/engines/sinvoice';
import { GarageCustomer } from '@/v2/modules/customers-garage/entities/garage-customer.entity';
import { EinvoiceDraftsFinanceService } from '@/v2/modules/einvoice-drafts-finance/services/einvoice-drafts-finance.service';
import type {
  CaseEinvoiceDraftCreateResponse,
  CaseEinvoiceDraftResponse,
  CaseEinvoiceDraftsResponse,
  CaseEinvoicePdfResponse,
} from '../dto/case-einvoice-draft.dto';
import {
  EinvoiceBuyerRole,
  GARAGE_CASE_EINVOICE_DOCUMENT,
} from '../entities/case-einvoice.enums';
import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import {
  assertEinvoiceRoleAllowed,
  einvoiceAvailableRoles,
  einvoiceBlockedReason,
  einvoiceBuyer,
  einvoiceTargetAmount,
  pickEinvoiceSourceLines,
} from '../helpers/case-einvoice-draft.helper';
import { buildEinvoiceContent } from '../helpers/case-einvoice-lines.helper';
import { findActiveInvoiceLines } from '../helpers/case-invoice-lines.store';
import { isLineDeleted } from '../helpers/case-override.helper';
import { findDefaultVatRate } from '@/v2/modules/vat-rate-settings/helpers/vat-rate.helper';
import { CaseCommandService } from './case-command.service';

/**
 * Hóa đơn nháp của phiếu dịch vụ: khai báo phiếu là nguồn hóa đơn (điều kiện, người mua, dòng hàng của khách
 * và bảo hiểm); tạo, tra và thay nháp do `EinvoiceDraftsFinanceService` lo.
 */
@Injectable()
export class CaseEinvoiceDraftService
  implements EinvoiceDraftSource<CaseGarage, EinvoiceBuyerRole>, OnModuleInit
{
  readonly documentType = GARAGE_CASE_EINVOICE_DOCUMENT;

  constructor(
    private readonly cases: CaseCommandService,
    private readonly drafts: EinvoiceDraftsFinanceService,
  ) {}

  /** Để danh sách nháp chung thao tác được nháp của phiếu mà không import module garage. */
  onModuleInit(): void {
    this.drafts.registerSource(this);
  }

  list(
    branchId: string | undefined,
    caseId: string,
  ): Promise<CaseEinvoiceDraftsResponse> {
    return this.drafts.list(this, { branchId, documentId: caseId });
  }

  create(
    branchId: string | undefined,
    caseId: string,
    role: EinvoiceBuyerRole,
    actorId: string,
  ): Promise<CaseEinvoiceDraftCreateResponse> {
    return this.drafts.create(
      this,
      { branchId, documentId: caseId },
      role,
      actorId,
    );
  }

  preview(
    branchId: string | undefined,
    caseId: string,
    role: EinvoiceBuyerRole,
  ): Promise<CaseEinvoicePdfResponse> {
    return this.drafts.preview(this, { branchId, documentId: caseId }, role);
  }

  pdf(
    branchId: string | undefined,
    caseId: string,
    draftId: string,
  ): Promise<CaseEinvoicePdfResponse> {
    return this.drafts.pdf(this, { branchId, documentId: caseId }, draftId);
  }

  refresh(
    branchId: string | undefined,
    caseId: string,
    draftId: string,
  ): Promise<CaseEinvoiceDraftResponse> {
    return this.drafts.refresh(this, { branchId, documentId: caseId }, draftId);
  }

  replace(
    branchId: string | undefined,
    caseId: string,
    draftId: string,
    actorId: string,
  ): Promise<CaseEinvoiceDraftCreateResponse> {
    return this.drafts.replace(
      this,
      { branchId, documentId: caseId },
      draftId,
      actorId,
    );
  }

  // ── EinvoiceDraftSource ──

  load(
    m: EntityManager,
    { branchId, documentId }: EinvoiceDocumentRef,
    lock: boolean,
  ): Promise<CaseGarage> {
    return lock
      ? this.cases.findOwned(m, branchId, documentId, true)
      : this.cases.findOwned(m, branchId, documentId);
  }

  describe(c: CaseGarage) {
    return { code: c.caseCode, branchId: c.branchId ?? null };
  }

  availableRoles(c: CaseGarage): EinvoiceBuyerRole[] {
    return einvoiceAvailableRoles(c);
  }

  blockedReason(c: CaseGarage): string | null {
    return einvoiceBlockedReason(c);
  }

  assertRoleAllowed(c: CaseGarage, role: EinvoiceBuyerRole): void {
    assertEinvoiceRoleAllowed(c, role);
  }

  roleCode(role: EinvoiceBuyerRole): string {
    return role === EinvoiceBuyerRole.INSURER ? 'BH' : 'KH';
  }

  targetAmount(c: CaseGarage, role: EinvoiceBuyerRole): number {
    return einvoiceTargetAmount(c, role);
  }

  async buildContent(
    m: EntityManager,
    c: CaseGarage,
    role: EinvoiceBuyerRole,
  ): Promise<EinvoiceDraftContent> {
    const actual = c.separateInvoiceLines
      ? []
      : (await m.find(CaseLineGarage, { where: { caseId: c.id } })).filter(
          (l) => !l.externalDeletedAt && !isLineDeleted(l.overrides ?? {}),
        );
    const invoiceLines = c.separateInvoiceLines
      ? await findActiveInvoiceLines(m, c.id)
      : [];
    const source = pickEinvoiceSourceLines(c, invoiceLines, actual);
    const customer =
      role === EinvoiceBuyerRole.CUSTOMER && c.customerId
        ? await m.findOne(GarageCustomer, { where: { id: c.customerId } })
        : null;
    return {
      buyer: einvoiceBuyer(c, role, customer),
      ...buildEinvoiceContent(
        c,
        role,
        source,
        await findDefaultVatRate(m, c.completedAt),
      ),
    };
  }
}
