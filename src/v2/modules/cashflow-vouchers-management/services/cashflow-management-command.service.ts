import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';

import {
  AbstractCashflowVoucherCommandService,
  type CashflowVoucherCodePort,
  type CreateCashflowVoucherInput,
  normalizeBranchColumns,
} from '@/v2/core/cashflow-vouchers-core';

import type {
  CreateManualCashflowDto,
  UpdateCashflowManagementDto,
} from '../dto/cashflow-management-command.dto';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import { vnDateOf } from '../helpers/statement-import.helper';
import { LegacyBankTransactionMirrorService } from '../legacy/legacy-bank-transaction-mirror.service';
import { isPurposeAllowed } from '../legacy/legacy-cashflow-attributes';
import { CashflowPostingService } from './cashflow-posting.service';
import { ManagementVoucherCodeService } from './management-voucher-code.service';

type ManagementCreateInput = CreateCashflowVoucherInput &
  Partial<
    Pick<
      CashflowVoucherManagement,
      | 'sourceType'
      | 'bankAccountId'
      | 'cashBookId'
      | 'transactedAt'
      | 'debitAmount'
      | 'creditAmount'
      | 'description'
      | 'referenceNumber'
      | 'correspondentName'
      | 'correspondentAccount'
      | 'correspondentBank'
      | 'categoryId'
      | 'cashflowClassification'
      | 'cashflowPurpose'
    >
  >;

const REF_CHECKS = {
  partner:
    'SELECT id FROM erp_business_partners WHERE id = ANY($1) AND is_deleted = false',
  branch:
    'SELECT id FROM branches_management WHERE id = ANY($1) AND is_deleted = false',
  bankAccount:
    'SELECT id FROM erp_bank_accounts WHERE id = ANY($1) AND is_deleted = false',
  cashBook:
    'SELECT id FROM erp_cash_books WHERE id = ANY($1) AND is_deleted = false',
} as const;

/**
 * Lệnh ghi dòng tiền v2 (sao kê NH + sổ quỹ). Mỗi lệnh chạy trong một transaction và mirror sang
 * `erp_bank_transactions` (V1) trong chính transaction đó, cùng UUID.
 */
@Injectable()
export class CashflowManagementCommandService extends AbstractCashflowVoucherCommandService<
  CashflowVoucherManagement,
  ManagementCreateInput
> {
  protected readonly voucherTarget = CashflowVoucherManagement;
  /** Mã phụ thuộc nguồn (BNK/CSH) nên luôn cấp trước bằng `ManagementVoucherCodeService`. */
  protected readonly codes: CashflowVoucherCodePort = {
    next: () =>
      Promise.reject(new Error('Mã dòng tiền phải cấp trước khi tạo')),
  };

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly codeService: ManagementVoucherCodeService,
    private readonly mirror: LegacyBankTransactionMirrorService,
    private readonly posting: CashflowPostingService,
  ) {
    super();
  }

  async createManual(
    dto: CreateManualCashflowDto,
    userId?: string | null,
  ): Promise<CashflowVoucherManagement> {
    const isBank = dto.sourceType === 'BANK';
    const accountId = isBank ? dto.bankAccountId : dto.cashBookId;
    if (!accountId || (isBank ? dto.cashBookId : dto.bankAccountId)) {
      throw new BadRequestException(
        isBank
          ? 'Dòng ngân hàng cần bankAccountId và không có cashBookId'
          : 'Dòng sổ quỹ cần cashBookId và không có bankAccountId',
      );
    }
    this.assertPair(dto.cashflowClassification, dto.cashflowPurpose);
    const transactedAt = new Date(dto.transactedAt);
    const transDate = vnDateOf(transactedAt);
    const isIn = dto.direction === 'IN';
    const amount = dto.amount.toFixed(2);

    return this.dataSource.transaction(async (manager) => {
      await this.assertRefs(manager, {
        branch: dto.branchIds,
        partner: dto.partnerId ? [dto.partnerId] : [],
        [isBank ? 'bankAccount' : 'cashBook']: [accountId],
      });
      const row = await this.create(manager, {
        voucherType: isIn ? 'RECEIPT' : 'PAYMENT',
        transDate,
        amount: dto.amount,
        voucherCode: await this.codeService.next(
          manager,
          dto.sourceType,
          transDate,
        ),
        status: 'PAID',
        source: 'MANUAL',
        createdBy: userId ?? null,
        paymentMethod: isBank ? 'Chuyển khoản' : 'Tiền mặt',
        branchIds: dto.branchIds ?? [],
        partnerId: dto.partnerId ?? null,
        partnerName: dto.correspondentName ?? null,
        note: dto.note ?? null,
        sourceType: dto.sourceType,
        bankAccountId: isBank ? accountId : null,
        cashBookId: isBank ? null : accountId,
        transactedAt,
        creditAmount: isIn ? amount : '0',
        debitAmount: isIn ? '0' : amount,
        description: dto.description ?? null,
        referenceNumber: dto.referenceNumber ?? null,
        correspondentName: dto.correspondentName ?? null,
        correspondentAccount: dto.correspondentAccount ?? null,
        correspondentBank: dto.correspondentBank ?? null,
        categoryId: dto.categoryId ?? null,
        cashflowClassification: dto.cashflowClassification ?? null,
        cashflowPurpose: dto.cashflowPurpose ?? null,
      });
      await this.mirror.mirror(manager, [row.id]);
      return row;
    });
  }

  /** Sửa nhãn quản trị (ghi chú, đối tác, chi nhánh, danh mục, phân loại/mục đích); số tiền và diễn giải gốc bị khóa. */
  update(
    id: string,
    dto: UpdateCashflowManagementDto,
    branchId?: string,
  ): Promise<CashflowVoucherManagement> {
    return this.dataSource.transaction((manager) =>
      this.updateWithin(manager, id, dto, branchId),
    );
  }

  /** Như `update` nhưng nằm trong transaction của người gọi (vd. áp file đối chiếu). */
  async updateWithin(
    manager: EntityManager,
    id: string,
    dto: UpdateCashflowManagementDto,
    branchId?: string,
  ): Promise<CashflowVoucherManagement> {
    const row = await this.lock(manager, id, branchId);
    const classification =
      dto.cashflowClassification !== undefined
        ? dto.cashflowClassification
        : row.cashflowClassification;
    const purpose =
      dto.cashflowPurpose !== undefined
        ? dto.cashflowPurpose
        : row.cashflowPurpose;
    this.assertPair(classification, purpose);
    await this.assertRefs(manager, {
      branch: dto.branchIds,
      partner: dto.partnerId ? [dto.partnerId] : [],
    });
    if (dto.branchIds !== undefined) {
      Object.assign(row, normalizeBranchColumns({ branchIds: dto.branchIds }));
    }
    for (const key of [
      'note',
      'partnerId',
      'categoryId',
      'cashflowClassification',
      'cashflowPurpose',
    ] as const) {
      if (dto[key] !== undefined) row[key] = dto[key] ?? null;
    }
    const saved = await manager
      .getRepository(CashflowVoucherManagement)
      .save(row);
    if (dto.branchIds !== undefined) {
      await this.posting.reallocate(manager, saved);
    }
    await this.mirror.mirror(manager, [saved.id]);
    return saved;
  }

  private assertPair(
    classification: string | null | undefined,
    purpose: string | null | undefined,
  ): void {
    if (!isPurposeAllowed(classification as never, purpose as never)) {
      throw new BadRequestException('Mục đích không thuộc Phân loại đã chọn.');
    }
  }

  /** Chặn id tham chiếu không tồn tại (hoặc đã xóa mềm) trước khi ghi, tránh lỗi FK 500. */
  private async assertRefs(
    manager: EntityManager,
    refs: Partial<Record<keyof typeof REF_CHECKS, string[] | undefined>>,
  ): Promise<void> {
    for (const [kind, ids] of Object.entries(refs)) {
      if (!ids?.length) continue;
      const rows = (await manager.query(
        REF_CHECKS[kind as keyof typeof REF_CHECKS],
        [ids],
      )) as { id: string }[];
      const found = new Set(rows.map((r) => r.id));
      const missing = ids.filter((x) => !found.has(x));
      if (missing.length) {
        throw new BadRequestException(
          `Không tồn tại (${kind}): ${missing.join(', ')}`,
        );
      }
    }
  }
}
