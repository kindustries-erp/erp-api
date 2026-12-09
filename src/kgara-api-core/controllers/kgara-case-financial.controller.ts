import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Request as Req,
  NotFoundException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { notifyLedgerProjector } from '../hub/ledger-projector.port';
import { notifyCaseProjector } from '../hub/case-projector.port';
import { refreshOjDebtFlag } from '../helpers/kgara-oj-debt-rule.helper';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { KgaraCaseLinkedInvoice } from '../entities/kgara_case_linked_invoice.entity';
import { DocumentTraceabilityService } from '../../common/services/document-traceability.service';
import { GarageSmartSettlementService } from '../services/garage-smart-settlement.service';
import { KgaraCaseQueryService } from '../services/kgara-case-query.service';
import { resolveStoredNetPayable } from '../utils/kgara-parser.util';
import {
  adjustRecordedCost,
  adjustRecordedProfit,
  getKgaraCommissions,
} from '../utils/kgara-commission.util';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CoreRbacGuard } from '../../auth/guards/core-rbac.guard';
import {
  RequirePermissions,
  RequireAnyPermissions,
} from '../../auth/decorators/require-permissions.decorator';
import { ErpResource, ErpAction } from '@/v2/core/rbac-core';
import {
  loadCasePaidExtras,
  paidAdjustmentOf,
} from '../helpers/kgara-case-paid.helper';
import { loadCaseCommissionStatus } from '../helpers/kgara-case-commission-status.helper';
import {
  caseHasInvoice,
  RECEIPT_NEEDS_STATEMENT_MESSAGE,
} from '../helpers/garage-receipt-evidence.guard';
import { assertNotBankLoanTransaction } from '../../common/utils/bank-loan-counterparty';

@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('greenway')
export class KgaraCaseFinancialController {
  private readonly logger = new Logger(KgaraCaseFinancialController.name);

  constructor(
    @InjectRepository(KgaraCase)
    private readonly caseRepo: Repository<KgaraCase>,
    @InjectRepository(KgaraGrossProfit)
    private readonly grossProfitRepo: Repository<KgaraGrossProfit>,
    @InjectRepository(KgaraCaseSettlement)
    private readonly settlementRepo: Repository<KgaraCaseSettlement>,
    @InjectRepository(KgaraCaseLinkedInvoice)
    private readonly linkedInvoiceRepo: Repository<KgaraCaseLinkedInvoice>,
    private readonly traceabilityService: DocumentTraceabilityService,
    private readonly smartSettlementService: GarageSmartSettlementService,
    private readonly caseQueryService: KgaraCaseQueryService,
    @Optional()
    private readonly moduleRef?: ModuleRef,
  ) {}

  /** Chiếu kết quả cấn trừ vừa ghi sang sổ nợ v2 (lỗi chỉ log). */
  private projectCaseToLedger(caseId: string): Promise<void> {
    return notifyLedgerProjector(this.moduleRef, this.logger, (p) =>
      p.projectCase(caseId),
    );
  }

  /** Liên kết hóa đơn đổi thì phiếu OJ đổi cờ công nợ; có đổi mới chiếu V2 rồi sổ nợ. */
  private async syncOjDebtAfterLinkChange(caseId: string): Promise<void> {
    if (!(await refreshOjDebtFlag(this.caseRepo.manager, caseId))) return;
    await notifyCaseProjector(this.moduleRef, this.logger, caseId);
    await this.projectCaseToLedger(caseId);
  }

  @Get('cases/:id/linked-invoices')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.READ },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ },
    { resource: ErpResource.INVOICES, action: ErpAction.READ },
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
  )
  async getLinkedInvoices(@Param('id') id: string) {
    return this.linkedInvoiceRepo.query(
      `SELECT l.*, 
              i.invoice_no as "invoiceNo", 
              i.seller_name as "sellerName", 
              i.buyer_name as "buyerName",
              i.direction as "direction",
              i.total_amount as "totalAmount",
              i.pre_vat_amount as "preVatAmount",
              i.vat_amount as "vatAmount",
              i.description as "description",
              COALESCE((
                SELECT SUM(no.net_off_amount) 
                FROM erp_invoice_voucher_netoff no 
                WHERE no.invoice_id = l."invoiceId"
              ), 0)::numeric as "bankSettledAmount",
              EXISTS(
                SELECT 1 
                FROM erp_invoice_voucher_netoff no 
                WHERE no.invoice_id = l."invoiceId"
              ) as "hasBankNetOff"
       FROM kgara_case_linked_invoice l
       LEFT JOIN erp_invoices i ON l."invoiceId" = i.id
       WHERE l."caseDbId"::text = $1
       ORDER BY l."createdAt" DESC`,
      [id],
    );
  }

  @Post('cases/:id/linked-invoices')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.UPDATE },
    { resource: ErpResource.GARAGE, action: ErpAction.CREATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.CREATE },
    { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
  )
  async addLinkedInvoice(
    @Param('id') id: string,
    @Body()
    body:
      | { invoiceId: string; linkType: 'IN' | 'OUT'; note?: string }
      | {
          items: Array<{
            invoiceId: string;
            linkType: 'IN' | 'OUT';
            note?: string;
          }>;
        }
      | Array<{ invoiceId: string; linkType: 'IN' | 'OUT'; note?: string }>,
  ) {
    const rawItems: Array<{
      invoiceId: string;
      linkType: 'IN' | 'OUT';
      note?: string;
    }> = Array.isArray(body)
      ? body
      : (body as any)?.items && Array.isArray((body as any).items)
        ? (body as any).items
        : [body as any];

    const results: any[] = [];
    for (const item of rawItems) {
      if (!item?.invoiceId) continue;
      const existing = await this.linkedInvoiceRepo.findOne({
        where: { caseDbId: id, invoiceId: item.invoiceId },
      });
      let link = existing;
      if (!existing) {
        link = this.linkedInvoiceRepo.create({
          caseDbId: id,
          invoiceId: item.invoiceId,
          linkType: item.linkType || 'OUT',
          note: item.note,
        });
        link = await this.linkedInvoiceRepo.save(link);
      }
      if (link) {
        results.push(link);
      }
    }

    if (results.length > 0) await this.syncOjDebtAfterLinkChange(id);

    return Array.isArray(body) || (body as any)?.items ? results : results[0];
  }

  @Get('invoices/:invoiceId/linked-cases')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.READ },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ },
  )
  async getLinkedCases(@Param('invoiceId') invoiceId: string) {
    return this.linkedInvoiceRepo.query(
      `SELECT l.*, 
              c.so_chung_tu as "soChungTu", 
              c.bien_so_xe as "bienSoXe", 
              c.khach_hang_name as "khachHangName"
       FROM kgara_case_linked_invoice l
       LEFT JOIN kgara_cases c ON l."caseDbId" = c.id
       WHERE l."invoiceId"::text = $1
       ORDER BY l."createdAt" DESC`,
      [invoiceId],
    );
  }

  @Delete('cases/:id/linked-invoices/:linkedId')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.DELETE },
    { resource: ErpResource.GARAGE, action: ErpAction.UPDATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.DELETE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
    { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
  )
  async removeLinkedInvoice(
    @Param('id') id: string,
    @Param('linkedId') linkedId: string,
  ) {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      linkedId.startsWith('tmp-') ||
      linkedId.startsWith('manual-tmp-') ||
      id.startsWith('tmp-') ||
      (process.env.NODE_ENV !== 'test' &&
        (!uuidRegex.test(linkedId) || !uuidRegex.test(id)))
    ) {
      return { success: true, message: 'Ignored non-persisted temporary ID' };
    }

    const link = await this.linkedInvoiceRepo.findOne({
      where: { id: linkedId, caseDbId: id },
    });
    if (link) {
      // Chỉ gỡ liên kết tham chiếu (Reference-only), không xóa settlement và không can thiệp net-off
      await this.linkedInvoiceRepo.delete({ id: linkedId, caseDbId: id });
      await this.syncOjDebtAfterLinkChange(id);
    }
    return { success: true };
  }

  @Get('cases/:id/traceability-graph')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.READ },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ },
  )
  async getCaseTraceabilityGraph(@Param('id') id: string, @Req() req: any) {
    return this.traceabilityService.getGarageCaseTraceabilityGraph(
      id,
      req.user,
    );
  }

  @Get('cases/:id/financial-summary')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.READ },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ },
  )
  async getCaseFinancialSummary(@Param('id') id: string) {
    const c = await this.caseRepo.findOne({
      where: [{ id }, { soChungTu: id }, { hdPhieuDichVuId: id }],
    });
    if (!c) throw new NotFoundException('Không tìm thấy phiếu dịch vụ');

    const gp = await this.grossProfitRepo.findOne({
      where: [
        { hdPhieuDichVuId: c.hdPhieuDichVuId },
        { vuViecCode: c.soChungTu || undefined },
      ],
    });

    const isCompleted = c.tinhTrangDichVu === 3;
    const totalPayable = resolveStoredNetPayable(c);
    const targetRevenue = totalPayable;
    const commissions = getKgaraCommissions(c);
    const recordedCost = Number(c.chiPhi ?? gp?.chiPhi ?? 0);
    const targetCost = adjustRecordedCost(recordedCost, commissions);
    const expectedProfit = isCompleted
      ? adjustRecordedProfit(
          Number(c.loiNhuan ?? gp?.loiNhuan ?? targetRevenue - recordedCost),
          commissions,
        )
      : null;

    // Direct Settlements is the single source of truth for cashflow & payments
    const settlements = await this.settlementRepo.find({
      where: { caseId: c.id },
      order: { createdAt: 'DESC' },
    });

    let directReceiptOnSystem = 0;
    let directReceiptOffSystem = 0;
    let directPaymentOnSystem = 0;
    let directPaymentOffSystem = 0;

    for (const s of settlements) {
      const amt = Number(s.amount || 0);
      if (s.settlementType === 'RECEIPT') {
        if (s.sourceChannel === 'ON_SYSTEM') {
          directReceiptOnSystem += amt;
        } else {
          directReceiptOffSystem += amt;
        }
      } else {
        if (s.sourceChannel === 'ON_SYSTEM') {
          directPaymentOnSystem += amt;
        } else {
          directPaymentOffSystem += amt;
        }
      }
    }

    const totalCollected = directReceiptOnSystem + directReceiptOffSystem;
    const remainingReceivable = Math.max(0, targetRevenue - totalCollected);
    const isOverCollected = totalCollected > targetRevenue && targetRevenue > 0;
    const overCollectedAmount = isOverCollected
      ? totalCollected - targetRevenue
      : 0;

    const extras = (
      await loadCasePaidExtras(this.settlementRepo.manager, [c.id])
    ).get(c.id);
    const commissionPaid = extras?.commissionPaid ?? 0;
    const supplierExcess = extras?.supplierExcess ?? 0;
    const totalPaid =
      directPaymentOnSystem + directPaymentOffSystem + paidAdjustmentOf(extras);
    // HH chung nằm trong chi phí nhưng tạm đứng ngoài công nợ phải trả
    const remainingPayable = Math.max(0, recordedCost - totalPaid);

    // Tiền thực chi gồm cả phần chi vượt phần NCC
    const realizedCashProfit = totalCollected - totalPaid - supplierExcess;
    const commissionStatus = await loadCaseCommissionStatus(
      this.settlementRepo.manager,
      c,
    );
    const kgaraPaidAmount = Number(c.tienDaThanhToan || 0);
    const reconciliationDiscrepancy = Math.abs(
      kgaraPaidAmount - totalCollected,
    );
    const hasDiscrepancy = reconciliationDiscrepancy > 1000;

    return {
      caseId: c.id,
      soChungTu: c.soChungTu,
      tinhTrangDichVu: c.tinhTrangDichVu,
      tenTinhTrangDichVu: c.tenTinhTrangDichVu,
      isCompleted,
      targetRevenue,
      targetCost,
      // Chi phí phải trả: `targetCost` trừ HH chung (HH chung tạm đứng ngoài công nợ phải trả)
      payableCost: recordedCost,
      commissionStatus,
      expectedProfit,
      breakdown: {
        receipts: {
          directReceiptOnSystem,
          directReceiptOffSystem,
          totalCollected,
          remainingReceivable,
          isOverCollected,
          overCollectedAmount,
        },
        payments: {
          directPaymentOnSystem,
          directPaymentOffSystem,
          commissionPaid,
          supplierExcess,
          totalPaid,
          remainingPayable,
        },
        realizedCashProfit,
      },
      reconciliation: {
        kgaraPaidAmount,
        erpCollectedAmount: totalCollected,
        discrepancy: reconciliationDiscrepancy,
        hasDiscrepancy,
        status: hasDiscrepancy ? 'MISMATCH' : 'MATCHED',
      },
    };
  }

  @Get('cases/:id/settlements')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.READ },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ },
    { resource: ErpResource.INVOICES, action: ErpAction.READ },
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
  )
  async getCaseSettlements(@Param('id') id: string) {
    return this.settlementRepo.query(
      `SELECT s.id::text as "id", 
              s.case_id::text as "caseId",
              s.bank_transaction_id::text as "bankTransactionId",
              s.settlement_type::text as "settlementType",
              s.source_channel::text as "sourceChannel",
              s.category::text as "category",
              s.amount::numeric as "amount",
              s.trans_date as "transDate",
              s.partner_name::text as "partnerName",
              s.note::text as "note",
              s.created_at as "createdAt",
              t.reference_number::text as "referenceNumber",
              t.source_type::text as "sourceType",
              t.correspondent_name::text as "correspondentName",
              b.bank_name::text as "bankName",
              b.account_number::text as "accountNumber",
              c.name::text as "cashBookName"
       FROM kgara_case_settlements s
       LEFT JOIN erp_bank_transactions t ON s.bank_transaction_id = t.id
       LEFT JOIN erp_bank_accounts b ON t.bank_account_id = b.id
       LEFT JOIN erp_cash_books c ON t.cash_book_id = c.id
       WHERE s.case_id::text = $1
       ORDER BY s.created_at DESC`,
      [id],
    );
  }

  @Get('cases/:id/smart-settlement-suggestions')
  @RequirePermissions({ resource: ErpResource.GARAGE, action: ErpAction.READ })
  async getSmartSettlementSuggestions(
    @Param('id') id: string,
    @Query('type') type?: 'RECEIPT' | 'PAYMENT',
  ) {
    return this.smartSettlementService.getSuggestionsForCase(
      id,
      type || 'RECEIPT',
    );
  }

  @Get('cases/:id/smart-invoice-suggestions')
  @RequirePermissions({ resource: ErpResource.GARAGE, action: ErpAction.READ })
  async getSmartInvoiceSuggestions(
    @Param('id') id: string,
    @Query('direction') direction?: 'IN' | 'OUT',
  ) {
    return this.smartSettlementService.getInvoiceSuggestionsForCase(
      id,
      direction || 'OUT',
    );
  }

  @Post('cases/:id/settlements')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.CREATE },
    { resource: ErpResource.GARAGE, action: ErpAction.UPDATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.CREATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
    { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.UPDATE },
    { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.UPDATE },
  )
  async addCaseSettlement(
    @Param('id') id: string,
    @Body()
    body: {
      bankTransactionId?: string;
      settlementType: 'RECEIPT' | 'PAYMENT';
      sourceChannel?: 'ON_SYSTEM' | 'OFF_SYSTEM_MANUAL';
      category?: string;
      amount: number;
      transDate?: string;
      partnerName?: string;
      note?: string;
    },
  ) {
    const sourceChannel =
      body.sourceChannel ||
      (body.bankTransactionId ? 'ON_SYSTEM' : 'OFF_SYSTEM_MANUAL');

    const manager = this.settlementRepo.manager;
    await assertNotBankLoanTransaction(manager, body.bankTransactionId);
    if (
      body.settlementType === 'RECEIPT' &&
      !body.bankTransactionId &&
      (await caseHasInvoice(manager, id))
    ) {
      throw new BadRequestException(RECEIPT_NEEDS_STATEMENT_MESSAGE);
    }

    const settlement = this.settlementRepo.create({
      caseId: id,
      bankTransactionId: body.bankTransactionId || undefined,
      settlementType: body.settlementType,
      sourceChannel,
      category: body.category,
      amount: body.amount,
      transDate: body.transDate,
      partnerName: body.partnerName,
      note: body.note,
    });
    const saved = await this.settlementRepo.save(settlement);

    await this.caseQueryService.recalculateCaseSettlementSummary(id);
    await this.projectCaseToLedger(id);
    return saved;
  }

  @Delete('cases/:id/settlements/:settlementId')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.DELETE },
    { resource: ErpResource.GARAGE, action: ErpAction.UPDATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.DELETE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
    { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.UPDATE },
    { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.UPDATE },
  )
  async removeCaseSettlement(
    @Param('id') id: string,
    @Param('settlementId') settlementId: string,
  ) {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      settlementId.startsWith('tmp-') ||
      settlementId.startsWith('manual-tmp-') ||
      id.startsWith('tmp-') ||
      (process.env.NODE_ENV !== 'test' &&
        (!uuidRegex.test(settlementId) || !uuidRegex.test(id)))
    ) {
      return { success: true, message: 'Ignored non-persisted temporary ID' };
    }

    await this.settlementRepo.delete({ id: settlementId, caseId: id });
    await this.caseQueryService.recalculateCaseSettlementSummary(id);
    await this.projectCaseToLedger(id);
    return { success: true };
  }

  @Patch('cases/:id/settlements/:settlementId')
  @RequireAnyPermissions(
    { resource: ErpResource.GARAGE, action: ErpAction.UPDATE },
    { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
    { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.UPDATE },
    { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.UPDATE },
  )
  async updateCaseSettlement(
    @Param('id') id: string,
    @Param('settlementId') settlementId: string,
    @Body()
    body: {
      amount?: number;
      category?: string;
      note?: string;
      transDate?: string;
      partnerName?: string;
    },
  ) {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      settlementId.startsWith('tmp-') ||
      settlementId.startsWith('manual-tmp-') ||
      id.startsWith('tmp-') ||
      (process.env.NODE_ENV !== 'test' &&
        (!uuidRegex.test(settlementId) || !uuidRegex.test(id)))
    ) {
      return { success: true, message: 'Ignored non-persisted temporary ID' };
    }

    const settlement = await this.settlementRepo.findOne({
      where: { id: settlementId, caseId: id },
    });

    if (!settlement) {
      throw new NotFoundException(
        `Không tìm thấy cấn trừ ${settlementId} của vụ việc ${id}`,
      );
    }

    if (settlement.sourceChannel === 'ON_SYSTEM') {
      throw new BadRequestException(
        'Sao kê ngân hàng chỉ có thể thêm hoặc xóa, không chỉnh sửa trực tiếp.',
      );
    }

    const oldAmount = Number(settlement.amount || 0);

    if (body.category !== undefined) settlement.category = body.category;
    if (body.note !== undefined) settlement.note = body.note;
    if (body.transDate !== undefined) settlement.transDate = body.transDate;
    if (body.partnerName !== undefined)
      settlement.partnerName = body.partnerName;
    if (body.amount !== undefined) settlement.amount = Number(body.amount);

    const saved = await this.settlementRepo.save(settlement);

    if (
      body.amount !== undefined &&
      Number(body.amount) !== oldAmount &&
      settlement.bankTransactionId
    ) {
      try {
        const linkedInvoices = await this.linkedInvoiceRepo.query(
          `SELECT DISTINCT i.id
           FROM erp_invoices i
           LEFT JOIN kgara_case_linked_invoice l ON l."invoiceId" = i.id
           WHERE (l."caseDbId"::text = $1 OR i.settlement_order = $1)
             AND i.is_deleted = false`,
          [id],
        );
        const invIds = linkedInvoices.map((i: any) => i.id).filter(Boolean);
        if (invIds.length > 0) {
          await this.settlementRepo.manager.query(
            `UPDATE erp_invoice_voucher_netoff
             SET net_off_amount = $1, updated_at = now()
             WHERE bank_transaction_id = $2 AND invoice_id = ANY($3::uuid[])`,
            [Number(body.amount), settlement.bankTransactionId, invIds],
          );
        }
      } catch (updateSyncErr) {
        this.logger.warn(
          `Could not update invoice netoff on settlement update: ${updateSyncErr}`,
        );
      }
    }

    await this.caseQueryService.recalculateCaseSettlementSummary(id);
    await this.projectCaseToLedger(id);
    return saved;
  }
}
