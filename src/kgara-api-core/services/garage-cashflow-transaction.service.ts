import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
  Logger,
} from '@nestjs/common';
import { hasReceiptSettlement } from '@/kgara-api-core/helpers/kgara-case-remaining.helper';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, QueryRunner } from 'typeorm';
import { KgaraCashflowVoucher } from '../entities/kgara_cashflow_voucher.entity';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { KgaraCase } from '../entities/kgara_case.entity';
import { AuditCoreService } from '../../audit-core/audit-core.service';
import {
  CreateKgaraCashflowVoucherDto,
  UpdateKgaraCashflowVoucherDto,
  KgaraCashflowVoucherResponseDto,
  toKgaraCashflowVoucherResponse,
} from '../dto/garage-cashflow.dto';
import { resolveStoredNetPayable } from '../utils/kgara-parser.util';
import {
  isDebtOffsetPayment,
  isPaymentLocked,
  shouldHaveSettlement,
  type GaragePaymentStatus,
} from '../helpers/garage-cashflow-payment-rules';
import {
  removeOpexForVoucher,
  syncOpexFromVoucher,
} from '../helpers/garage-cashflow-opex-sync.helper';
import { GarageHubService } from '../hub/garage-hub.service';
import { notifyLedgerProjector } from '../hub/ledger-projector.port';
import { notifyOpexProjector } from '../hub/opex-projector.port';
import { resolveCaseReceiptPayer } from '../helpers/kgara-case-receipt-payer.helper';
import { resolveVoucherQrFields } from '../helpers/garage-cashflow-qr-account.helper';
import { toLegacyPaymentMethod } from '../helpers/garage-cashflow-catalog';
import { assertGarageVoucherRules } from '../helpers/garage-cashflow-voucher-rules';
import { assertGarageCommissionCase } from '../helpers/garage-commission-voucher.guard';
import { assertGarageReceiptEvidence } from '../helpers/garage-receipt-evidence.guard';
import { defaultGaragePartnerName } from '../helpers/garage-cashflow-partner';
import type { ReceiptPayerType } from '../helpers/kgara-receipt-payer-resolver.helper';

@Injectable()
export class GarageCashflowTransactionService {
  private readonly logger = new Logger(GarageCashflowTransactionService.name);

  constructor(
    @InjectRepository(KgaraCashflowVoucher)
    private readonly voucherRepo: Repository<KgaraCashflowVoucher>,
    @InjectRepository(KgaraCaseSettlement)
    private readonly settlementRepo: Repository<KgaraCaseSettlement>,
    @InjectRepository(KgaraCase)
    private readonly caseRepo: Repository<KgaraCase>,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly auditCoreService?: AuditCoreService,
    @Optional()
    private readonly garageHub?: GarageHubService,
    @Optional()
    private readonly moduleRef?: ModuleRef,
  ) {}

  async createVoucher(
    dto: CreateKgaraCashflowVoucherDto,
    user?: { sub?: string; email?: string },
  ): Promise<KgaraCashflowVoucherResponseDto> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const now = new Date();
      const codePrefix = dto.voucherType === 'RECEIPT' ? 'PT-GARA' : 'PC-GARA';
      const dateStr = now
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, '')
        .substring(2);
      const randomSeq = Math.floor(Math.random() * 1000)
        .toString()
        .padStart(3, '0');
      const generatedCode =
        dto.voucherCode || `${codePrefix}-${dateStr}-${randomSeq}`;

      let caseRef: KgaraCase | undefined;
      if (dto.caseId) {
        const kCase = await queryRunner.manager.findOne(KgaraCase, {
          where: { id: dto.caseId },
        });
        if (!kCase) {
          throw new NotFoundException(`Case ${dto.caseId} not found`);
        }
        caseRef = kCase;
      }

      let paymentStatus: GaragePaymentStatus | null = null;
      if (dto.voucherType === 'PAYMENT') {
        paymentStatus = dto.paymentStatus || 'PENDING';
      } else if (dto.voucherType === 'RECEIPT') {
        paymentStatus = dto.paymentStatus || 'PAID';
      }
      assertGarageVoucherRules({ ...dto, paymentStatus });
      await assertGarageCommissionCase(queryRunner.manager, {
        ...dto,
        paymentStatus,
      });
      await assertGarageReceiptEvidence(queryRunner.manager, {
        ...dto,
        paymentStatus,
      });

      const qrFields = await resolveVoucherQrFields(queryRunner.manager, dto);
      const newVoucher = queryRunner.manager.create(KgaraCashflowVoucher, {
        voucherCode: generatedCode,
        voucherType: dto.voucherType,
        paymentStatus,
        amount: dto.amount,
        transDate: dto.transDate || now.toISOString().slice(0, 10),
        caseId: dto.caseId || undefined,
        licensePlate: dto.licensePlate || caseRef?.bienSoXe || undefined,
        paymentMethod: dto.paymentMethod || undefined,
        paymentContent: dto.paymentContent || undefined,
        partnerName:
          dto.partnerName ||
          defaultGaragePartnerName(dto.voucherType, caseRef?.khachHangName),
        erpBankTransactionId: dto.erpBankTransactionId || undefined,
        erpCashVoucherId: dto.erpCashVoucherId || undefined,
        note: dto.note || undefined,
        createdBy: user?.email || user?.sub || 'Hệ thống',
        ...qrFields,
      });

      const savedVoucher = await queryRunner.manager.save(newVoucher);

      if (this.garageHub) {
        await this.garageHub.handleCashflowSettled(
          { voucher: savedVoucher, user },
          queryRunner.manager,
        );
      } else {
        await syncOpexFromVoucher(queryRunner.manager, savedVoucher);
      }

      let settlementPayer: ReceiptPayerType | null = null;
      if (dto.caseId && shouldHaveSettlement(savedVoucher)) {
        settlementPayer =
          dto.voucherType === 'RECEIPT'
            ? await resolveCaseReceiptPayer(
                queryRunner,
                dto.caseId,
                Number(dto.amount),
                dto.payerType,
              )
            : 'KH';
        const newSettlement = queryRunner.manager.create(KgaraCaseSettlement, {
          caseId: dto.caseId || undefined,
          settlementType: dto.voucherType,
          amount: dto.amount,
          transDate: dto.transDate || now.toISOString().slice(0, 10),
          bankTransactionId: dto.erpBankTransactionId || undefined,
          cashflowVoucherId: savedVoucher.id,
          sourceChannel: 'ON_SYSTEM',
          paymentMethod: toLegacyPaymentMethod(dto.paymentMethod),
          payerType: settlementPayer,
          note: dto.note || undefined,
          partnerName: savedVoucher.partnerName,
        });
        await queryRunner.manager.save(newSettlement);
      }

      if (dto.caseId) {
        await this._recalculateCaseDebt(queryRunner, dto.caseId);
      }

      await queryRunner.commitTransaction();
      await this.syncReceiptForecast([dto.caseId]);
      await notifyLedgerProjector(this.moduleRef, this.logger, (p) =>
        p.projectVoucher(savedVoucher.id),
      );
      await notifyOpexProjector(this.moduleRef, this.logger, (p) =>
        p.projectByVoucher(savedVoucher.id),
      );

      if (this.auditCoreService) {
        this.auditCoreService.recordAction({
          actorUserId: user?.sub || null,
          actorEmail: user?.email || null,
          actionType: 'CREATE',
          module: 'garage',
          entityType: 'garage_cashflow_voucher',
          entityId: savedVoucher.id,
          message: `Khởi tạo ${savedVoucher.voucherType === 'RECEIPT' ? 'phiếu thu' : 'phiếu chi'} ${savedVoucher.voucherCode} (${Number(savedVoucher.amount).toLocaleString('vi-VN')} đ)`,
          afterSnapshot: { ...savedVoucher },
        });
      }

      return {
        ...toKgaraCashflowVoucherResponse(savedVoucher),
        payerType: settlementPayer,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async updateVoucher(
    id: string,
    dto: UpdateKgaraCashflowVoucherDto,
    user?: { sub?: string; email?: string },
  ): Promise<KgaraCashflowVoucherResponseDto> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const existingVoucher = await queryRunner.manager.findOne(
        KgaraCashflowVoucher,
        { where: { id } },
      );
      if (!existingVoucher) {
        throw new NotFoundException(`Voucher ${id} not found`);
      }

      const oldCaseId = existingVoucher.caseId;
      const newCaseId = dto.caseId !== undefined ? dto.caseId : oldCaseId;
      const oldAmount = existingVoucher.amount;
      const newAmount = dto.amount !== undefined ? dto.amount : oldAmount;
      const oldTransDate = existingVoucher.transDate;
      const newTransDate =
        dto.transDate !== undefined ? dto.transDate : oldTransDate;
      const oldType = existingVoucher.voucherType;
      const newType = dto.voucherType !== undefined ? dto.voucherType : oldType;

      if (isPaymentLocked(existingVoucher)) {
        if (
          dto.paymentStatus !== undefined &&
          dto.paymentStatus !== existingVoucher.paymentStatus
        ) {
          throw new BadRequestException(
            'Phiếu chi đã ở trạng thái Đã chi, không thể cập nhật lại trạng thái thanh toán.',
          );
        }
        if (newType !== 'PAYMENT') {
          throw new BadRequestException(
            'Phiếu chi đã ở trạng thái Đã chi, không thể đổi loại phiếu.',
          );
        }
      }

      const qrFields = await resolveVoucherQrFields(queryRunner.manager, dto);
      const beforeSnapshot = { ...existingVoucher };
      queryRunner.manager.merge(KgaraCashflowVoucher, existingVoucher, {
        ...dto,
        ...qrFields,
      });
      if (newType === 'PAYMENT') {
        if (dto.paymentStatus !== undefined) {
          existingVoucher.paymentStatus = dto.paymentStatus;
        } else if (
          !existingVoucher.paymentStatus ||
          existingVoucher.paymentStatus === 'EXPECTED'
        ) {
          existingVoucher.paymentStatus = 'PENDING';
        }
      } else if (newType === 'RECEIPT') {
        if (dto.paymentStatus !== undefined) {
          existingVoucher.paymentStatus = dto.paymentStatus;
        } else if (!existingVoucher.paymentStatus) {
          existingVoucher.paymentStatus = 'PAID';
        }
      }
      assertGarageVoucherRules(existingVoucher, beforeSnapshot);
      await assertGarageCommissionCase(
        queryRunner.manager,
        existingVoucher,
        beforeSnapshot,
      );
      await assertGarageReceiptEvidence(
        queryRunner.manager,
        existingVoucher,
        beforeSnapshot,
        existingVoucher.id,
      );
      if (
        newCaseId &&
        dto.licensePlate === undefined &&
        (!existingVoucher.licensePlate || oldCaseId !== newCaseId)
      ) {
        const kCase = await queryRunner.manager.findOne(KgaraCase, {
          where: { id: newCaseId },
        });
        if (kCase?.bienSoXe) existingVoucher.licensePlate = kCase.bienSoXe;
      }
      const updatedVoucher = await queryRunner.manager.save(existingVoucher);

      const existingSettlement = await queryRunner.manager.findOne(
        KgaraCaseSettlement,
        {
          where: { cashflowVoucherId: id },
        },
      );

      if (this.garageHub) {
        await this.garageHub.handleCashflowSettled(
          { voucher: updatedVoucher, user },
          queryRunner.manager,
        );
      } else {
        await syncOpexFromVoucher(queryRunner.manager, updatedVoucher);
      }

      const wantsSettlement =
        !!newCaseId && shouldHaveSettlement(updatedVoucher);
      let settlementPayer: ReceiptPayerType | null = null;

      if (existingSettlement) {
        if (!wantsSettlement) {
          await queryRunner.manager.remove(existingSettlement);
        } else {
          const targetChanged =
            oldCaseId !== newCaseId ||
            oldType !== newType ||
            Number(oldAmount) !== Number(newAmount);
          if (newType !== 'RECEIPT') {
            if (targetChanged) existingSettlement.payerType = 'KH';
          } else if (dto.payerType !== undefined || targetChanged) {
            existingSettlement.payerType = await resolveCaseReceiptPayer(
              queryRunner,
              newCaseId as string,
              Number(newAmount),
              dto.payerType,
              existingSettlement.id,
            );
          }
          settlementPayer = existingSettlement.payerType as ReceiptPayerType;
          existingSettlement.caseId = newCaseId || undefined;
          existingSettlement.amount = newAmount;
          existingSettlement.transDate = newTransDate;
          existingSettlement.settlementType = newType;
          if (dto.note !== undefined) existingSettlement.note = dto.note;
          if (dto.erpBankTransactionId !== undefined)
            existingSettlement.bankTransactionId = dto.erpBankTransactionId;

          if (dto.paymentMethod !== undefined) {
            existingSettlement.paymentMethod = toLegacyPaymentMethod(
              dto.paymentMethod,
            );
          }
          if (dto.partnerName !== undefined) {
            existingSettlement.partnerName = dto.partnerName;
          }
          await queryRunner.manager.save(existingSettlement);
        }
      } else if (wantsSettlement) {
        const kCase = await queryRunner.manager.findOne(KgaraCase, {
          where: { id: newCaseId },
        });

        settlementPayer =
          newType === 'RECEIPT'
            ? await resolveCaseReceiptPayer(
                queryRunner,
                newCaseId as string,
                Number(newAmount),
                dto.payerType,
              )
            : 'KH';
        const newSettlement = queryRunner.manager.create(KgaraCaseSettlement, {
          caseId: newCaseId,
          settlementType: newType,
          amount: newAmount,
          transDate: newTransDate || undefined,
          bankTransactionId: updatedVoucher.erpBankTransactionId || undefined,
          cashflowVoucherId: updatedVoucher.id,
          sourceChannel: 'ON_SYSTEM',
          paymentMethod: toLegacyPaymentMethod(updatedVoucher.paymentMethod),
          payerType: settlementPayer,
          note: updatedVoucher.note || undefined,
          partnerName:
            updatedVoucher.partnerName ||
            defaultGaragePartnerName(newType, kCase?.khachHangName),
        });
        await queryRunner.manager.save(newSettlement);
      }

      if (oldCaseId && oldCaseId !== newCaseId) {
        await this._recalculateCaseDebt(queryRunner, oldCaseId);
      }
      if (newCaseId) {
        await this._recalculateCaseDebt(queryRunner, newCaseId);
      }

      if (updatedVoucher.caseId) {
        const kCase = await queryRunner.manager.findOne(KgaraCase, {
          where: { id: updatedVoucher.caseId },
          select: [
            'id',
            'soChungTu',
            'bienSoXe',
            'khachHangName',
            'khachHangCode',
          ],
        });
        if (kCase) updatedVoucher.case = kCase;
      }

      await queryRunner.commitTransaction();
      await this.syncReceiptForecast([oldCaseId, newCaseId]);
      await notifyLedgerProjector(this.moduleRef, this.logger, async (p) => {
        await p.projectVoucher(updatedVoucher.id);
        if (oldCaseId && oldCaseId !== newCaseId)
          await p.projectCase(oldCaseId);
      });
      await notifyOpexProjector(this.moduleRef, this.logger, (p) =>
        p.projectByVoucher(updatedVoucher.id),
      );

      if (this.auditCoreService) {
        this.auditCoreService.recordAction({
          actorUserId: user?.sub || null,
          actorEmail: user?.email || null,
          actionType: 'UPDATE',
          module: 'garage',
          entityType: 'garage_cashflow_voucher',
          entityId: updatedVoucher.id,
          message: `Cập nhật ${updatedVoucher.voucherType === 'RECEIPT' ? 'phiếu thu' : 'phiếu chi'} ${updatedVoucher.voucherCode}`,
          beforeSnapshot,
          afterSnapshot: { ...updatedVoucher },
        });
      }

      return {
        ...toKgaraCashflowVoucherResponse(updatedVoucher),
        payerType: settlementPayer,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async deleteVoucher(
    id: string,
    user?: { sub?: string; email?: string },
  ): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const existingVoucher = await queryRunner.manager.findOne(
        KgaraCashflowVoucher,
        { where: { id } },
      );
      if (!existingVoucher) {
        throw new NotFoundException(`Voucher ${id} not found`);
      }

      if (
        existingVoucher.erpBankTransactionId ||
        existingVoucher.erpCashVoucherId
      ) {
        throw new BadRequestException(
          'Không thể xóa phiếu thu/chi đã được đồng bộ với sao kê ngân hàng hoặc sổ quỹ ERP. Vui lòng gỡ liên kết trước.',
        );
      }

      const existingSettlement = await queryRunner.manager.findOne(
        KgaraCaseSettlement,
        {
          where: { cashflowVoucherId: id },
        },
      );

      let relatedCaseId: string | undefined;
      if (existingSettlement) {
        relatedCaseId = existingSettlement.caseId;
        await queryRunner.manager.remove(existingSettlement);
      }

      await removeOpexForVoucher(queryRunner.manager, id);
      await queryRunner.manager.remove(existingVoucher);

      if (relatedCaseId) {
        await this._recalculateCaseDebt(queryRunner, relatedCaseId);
      }

      await queryRunner.commitTransaction();
      await this.syncReceiptForecast([relatedCaseId]);
      await notifyLedgerProjector(this.moduleRef, this.logger, (p) =>
        p.removeVoucher(id, existingVoucher.caseId ?? relatedCaseId),
      );
      await notifyOpexProjector(this.moduleRef, this.logger, (p) =>
        p.projectByVoucher(id),
      );

      if (this.auditCoreService) {
        this.auditCoreService.recordAction({
          actorUserId: user?.sub || null,
          actorEmail: user?.email || null,
          actionType: 'DELETE',
          module: 'garage',
          entityType: 'garage_cashflow_voucher',
          entityId: id,
          message: `Xóa ${existingVoucher.voucherType === 'RECEIPT' ? 'phiếu thu' : 'phiếu chi'} ${existingVoucher.voucherCode}`,
          beforeSnapshot: { ...existingVoucher },
        });
      }
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Sau khi giao dịch đã lưu: đặt lại dự thu của các phiếu dịch vụ bị ảnh hưởng theo còn phải thu.
   * Lỗi chỉ ghi log, không làm hỏng thao tác phiếu thu chi của người dùng.
   */
  private async syncReceiptForecast(
    caseIds: (string | null | undefined)[],
  ): Promise<void> {
    if (!this.garageHub) return;
    const ids = new Set(caseIds.filter((id): id is string => !!id));
    for (const caseId of ids) {
      try {
        await this.garageHub.handleCaseReceiptChanged(caseId);
      } catch (error: any) {
        this.logger.warn(
          `Failed to sync receipt forecast for case ${caseId}: ${error?.message}`,
        );
      }
    }
  }

  private async _recalculateCaseDebt(
    queryRunner: QueryRunner,
    caseId: string,
  ): Promise<void> {
    const kCase = await queryRunner.manager.findOne(KgaraCase, {
      where: { id: caseId },
    });
    if (!kCase) return;

    const settlements = await queryRunner.manager.find(KgaraCaseSettlement, {
      where: { caseId },
    });
    // Số ròng (sau chiết khấu): ưu tiên raw có field chiết khấu, nếu không dùng tienCoThue đã lưu (đã ròng).
    const netPayable = resolveStoredNetPayable(kCase);

    if (hasReceiptSettlement(settlements)) {
      const totalReceipts = settlements
        .filter((s) => s.settlementType === 'RECEIPT')
        .reduce((sum, s) => sum + Number(s.amount || 0), 0);
      kCase.tienDaThanhToan = totalReceipts;
      kCase.tienConPhaiThanhToan = Math.max(0, netPayable - totalReceipts);
    } else {
      const rawPaid = Number(kCase.rawData?.TienDaThanhToan || 0);
      kCase.tienDaThanhToan = rawPaid;
      kCase.tienConPhaiThanhToan = Math.max(0, netPayable - rawPaid);
    }
    await queryRunner.manager.save(KgaraCase, kCase);
  }
}
