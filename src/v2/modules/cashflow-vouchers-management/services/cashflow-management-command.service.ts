import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';

import {
  AbstractCashflowVoucherCommandService,
  type CashflowVoucherCodePort,
  type CreateCashflowVoucherInput,
  normalizeBranchColumns,
} from '@/v2/core/data/cashflow-vouchers';

import type {
  CreateManualCashflowDto,
  UpdateCashflowManagementDto,
} from '../dto/cashflow-management-command.dto';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import { vnDateOf } from '../helpers/statement-import.helper';
import {
  type CashflowDirection,
  classificationOf,
  isPurposeAllowedForDirection,
} from '../constants/cashflow-attributes.constants';
import {
  type CashflowInvoiceStatus,
  hasInvoiceOf,
  invoiceStatusFromHasInvoice,
} from '../constants/cashflow-invoice-status.constants';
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
      | 'hasInvoice'
      | 'invoiceStatus'
      | 'cashflowClassification'
      | 'cashflowPurpose'
    >
  >;

/** Trạng thái hóa đơn và cột `has_invoice` cũ đi cùng nhau; `invoiceStatus` ưu tiên hơn `hasInvoice`. */
const invoiceColumns = (dto: {
  invoiceStatus?: CashflowInvoiceStatus | null;
  hasInvoice?: boolean | null;
}) => {
  const invoiceStatus =
    dto.invoiceStatus !== undefined
      ? (dto.invoiceStatus ?? null)
      : invoiceStatusFromHasInvoice(dto.hasInvoice);
  return { invoiceStatus, hasInvoice: hasInvoiceOf(invoiceStatus) };
};

const REF_CHECKS = {
  partner:
    'SELECT id FROM business_partners_management WHERE id = ANY($1) AND is_deleted = false',
  branch:
    'SELECT id FROM branches_management WHERE id = ANY($1) AND is_deleted = false',
  bankAccount:
    'SELECT id FROM finance_bank_accounts WHERE id = ANY($1) AND is_deleted = false',
  cashBook:
    'SELECT id FROM finance_cash_books WHERE id = ANY($1) AND is_deleted = false',
} as const;

/**
 * Lệnh ghi dòng tiền v2 (sao kê NH + sổ quỹ). Mỗi lệnh chạy trong một transaction, chỉ ghi bảng V2.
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
    const cashflowClassification = this.classify(
      dto.cashflowPurpose,
      dto.direction,
      dto.cashflowClassification,
    );
    const transactedAt = new Date(dto.transactedAt);
    const transDate = vnDateOf(transactedAt);
    const isIn = dto.direction === 'IN';
    const amount = dto.amount.toFixed(2);

    return this.dataSource.transaction(async (manager) => {
      await this.codeService.lockSeries(manager, dto.sourceType);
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
        ...invoiceColumns(dto),
        cashflowClassification,
        cashflowPurpose: dto.cashflowPurpose ?? null,
      });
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
    // Chỉ kiểm mục đích khi đổi, để sửa nhãn khác của dòng cũ vẫn được.
    if (dto.cashflowPurpose !== undefined) {
      row.cashflowClassification = this.classify(
        dto.cashflowPurpose,
        row.voucherType === 'RECEIPT' ? 'IN' : 'OUT',
        dto.cashflowClassification !== undefined
          ? dto.cashflowClassification
          : row.cashflowClassification,
      );
      row.cashflowPurpose = dto.cashflowPurpose ?? null;
    } else if (dto.cashflowClassification !== undefined) {
      // Client cũ gửi riêng nhóm: nhóm vẫn theo mục đích đang có.
      row.cashflowClassification =
        classificationOf(row.cashflowPurpose) ??
        dto.cashflowClassification ??
        null;
    }
    await this.assertRefs(manager, {
      branch: dto.branchIds,
      partner: dto.partnerId ? [dto.partnerId] : [],
    });
    if (dto.branchIds !== undefined) {
      Object.assign(row, normalizeBranchColumns({ branchIds: dto.branchIds }));
    }
    for (const key of ['note', 'partnerId', 'categoryId'] as const) {
      if (dto[key] !== undefined) row[key] = dto[key] ?? null;
    }
    if (dto.invoiceStatus !== undefined || dto.hasInvoice !== undefined) {
      Object.assign(row, invoiceColumns(dto));
    }
    const saved = await manager
      .getRepository(CashflowVoucherManagement)
      .save(row);
    if (dto.branchIds !== undefined) {
      await this.posting.reallocate(manager, saved);
    }
    return saved;
  }

  /**
   * Nhóm (hoạt động KD / đầu tư / tài chính) suy ra từ mục đích theo B03; mục đích phải đúng chiều thu chi.
   * Không có mục đích thì giữ nhóm client gửi (dòng chưa phân loại).
   */
  private classify(
    purpose: string | null | undefined,
    direction: CashflowDirection,
    fallback: string | null | undefined,
  ): string | null {
    if (!purpose) return fallback ?? null;
    if (!isPurposeAllowedForDirection(purpose, direction)) {
      throw new BadRequestException(
        direction === 'IN'
          ? 'Mục đích này không dùng cho dòng thu.'
          : 'Mục đích này không dùng cho dòng chi.',
      );
    }
    return classificationOf(purpose);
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
