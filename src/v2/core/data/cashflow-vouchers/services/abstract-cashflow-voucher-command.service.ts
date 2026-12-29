import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager, EntityTarget } from 'typeorm';
import {
  CASHFLOW_VOUCHER_TRANSITIONS,
  type CashflowVoucherCodePort,
  type CreateCashflowVoucherInput,
  type UpdateCashflowVoucherInput,
} from '../contracts/cashflow-voucher.contract';
import type {
  BaseCashflowVoucherEntity,
  CashflowVoucherStatus,
} from '../entities/base-cashflow-voucher.entity';
import {
  applyVoucherBranchScope,
  normalizeBranchColumns,
} from '../helpers/voucher-branch.helper';

const DRAFT: CashflowVoucherStatus[] = ['EXPECTED', 'PENDING'];

/**
 * Lệnh ghi phiếu thu chi (abstract, không @Injectable). Chỉ ghi dòng phiếu trong `manager`
 * của transaction orchestrator; việc phân bổ vào công nợ do orchestrator lo, không nằm ở đây.
 */
export abstract class AbstractCashflowVoucherCommandService<
  TEntity extends BaseCashflowVoucherEntity = BaseCashflowVoucherEntity,
  TCreate extends CreateCashflowVoucherInput = CreateCashflowVoucherInput,
  TUpdate extends { amount?: number } = UpdateCashflowVoucherInput<TCreate>,
> {
  protected abstract readonly voucherTarget: EntityTarget<TEntity>;
  protected abstract readonly codes: CashflowVoucherCodePort;

  /** Giá trị mặc định riêng của module con (ví dụ garage: `payerType`), gộp trước khi ghi. */
  protected defaults(_input: TCreate): Partial<TEntity> {
    return {};
  }

  /**
   * Khóa dãy số trước khi lấy số hoặc kiểm mã tự gõ, để hai lệnh cùng lúc không trùng mã.
   * Mặc định không khóa: dành cho module tự khóa và cấp mã trước khi gọi `create`.
   */
  protected lockSeries(
    _manager: EntityManager,
    _input: TCreate,
  ): Promise<void> {
    return Promise.resolve();
  }

  async create(manager: EntityManager, input: TCreate): Promise<TEntity> {
    if (!(input.amount > 0)) {
      throw new BadRequestException('Số tiền phiếu phải lớn hơn 0');
    }
    await this.lockSeries(manager, input);
    const repo = manager.getRepository(this.voucherTarget);
    const code =
      input.voucherCode?.trim() ||
      (await this.codes.next(manager, input.voucherType, input.transDate, (c) =>
        repo.exists({ where: { voucherCode: c } as never }),
      ));
    if (
      input.voucherCode &&
      (await repo.exists({ where: { voucherCode: code } as never }))
    ) {
      throw new BadRequestException(`Mã phiếu ${code} đã tồn tại`);
    }
    return repo.save(
      repo.create({
        ...this.defaults(input),
        ...input,
        ...normalizeBranchColumns(input),
        voucherCode: code,
        amount: input.amount.toFixed(2),
        status: input.status ?? 'PENDING',
        source: input.source ?? 'MANUAL',
      } as never) as unknown as TEntity,
    );
  }

  /** Chỉ sửa được khi phiếu còn nháp; phiếu PAID/CANCELLED phải hủy rồi tạo lại. */
  async updateDraft(
    manager: EntityManager,
    id: string,
    patch: TUpdate,
    branchId?: string,
  ): Promise<TEntity> {
    const row = await this.load(manager, id, branchId);
    if (!DRAFT.includes(row.status)) {
      throw new BadRequestException(`Phiếu ${row.status} không sửa được`);
    }
    return this.applyPatch(manager, row, patch);
  }

  /**
   * Sửa phiếu chưa hủy (kể cả PAID). Người gọi (orchestrator) chịu trách nhiệm đảo và áp lại phân bổ
   * công nợ trong cùng transaction; lõi chỉ ghi dòng phiếu.
   */
  async updateActive(
    manager: EntityManager,
    id: string,
    patch: TUpdate,
    branchId?: string,
  ): Promise<TEntity> {
    const row = await this.load(manager, id, branchId);
    if (row.status === 'CANCELLED') {
      throw new BadRequestException('Phiếu đã hủy không sửa được');
    }
    return this.applyPatch(manager, row, patch);
  }

  /** Khóa dòng phiếu (`pessimistic_write`); có chọn chi nhánh ERP thì khác chi nhánh coi như không tồn tại. */
  lock(
    manager: EntityManager,
    id: string,
    branchId?: string,
  ): Promise<TEntity> {
    return this.load(manager, id, branchId);
  }

  private applyPatch(
    manager: EntityManager,
    row: TEntity,
    patch: TUpdate,
  ): Promise<TEntity> {
    if (patch.amount !== undefined && !(patch.amount > 0)) {
      throw new BadRequestException('Số tiền phiếu phải lớn hơn 0');
    }
    const { amount, ...rest } = patch;
    Object.assign(row, rest);
    if (amount !== undefined) row.amount = amount.toFixed(2);
    return manager.getRepository(this.voucherTarget).save(row);
  }

  async changeStatus(
    manager: EntityManager,
    id: string,
    next: CashflowVoucherStatus,
    branchId?: string,
  ): Promise<TEntity> {
    const row = await this.load(manager, id, branchId);
    if (!CASHFLOW_VOUCHER_TRANSITIONS[row.status].includes(next)) {
      throw new BadRequestException(`Không chuyển ${row.status} sang ${next}`);
    }
    row.status = next;
    return manager.getRepository(this.voucherTarget).save(row);
  }

  protected async load(
    manager: EntityManager,
    id: string,
    branchId?: string,
  ): Promise<TEntity> {
    const qb = manager
      .getRepository(this.voucherTarget)
      .createQueryBuilder('v')
      .setLock('pessimistic_write')
      .where('v.id = :id AND v.isDeleted = false', { id });
    applyVoucherBranchScope(qb, 'v', { branchId }, 'branchId');
    const row = await qb.getOne();
    if (!row) throw new NotFoundException('Không có phiếu thu chi');
    return row;
  }
}
