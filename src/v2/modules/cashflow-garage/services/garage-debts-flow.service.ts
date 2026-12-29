import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { CashflowVoucherStatus } from '@/v2/core/data/cashflow-vouchers';
import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowContext,
  type FlowResult,
  internalFlowMeta,
} from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';
import { assertBranchExists, branchWhere } from '@/v2/core/platform/branches';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { assertGarageVoucherRules } from '../rules/cashflow-voucher.rules';
import { assertGarageCommissionCase } from '../rules/commission-voucher.guard';
import { defaultGaragePartnerName } from '../rules/cashflow-partner.rules';
import { CaseGarage } from '../../cases-garage/entities/case-garage.entity';
import { syncCaseCollection } from '../../cases-garage/helpers/case-collection.sync';
import { lockCases } from '../../cases-garage/helpers/case-lock.helper';
import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import type {
  CreateCashflowVoucherGarageDto,
  UpdateCashflowVoucherGarageDto,
} from '../dto/create-cashflow-voucher-garage.dto';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { toCashflowVoucherRow } from '../helpers/cashflow-voucher-garage.mapper';
import {
  readVoucherDebtBalances,
  voucherAllocatedByDebt,
} from '../helpers/garage-debt-balances.reader';
import { CashflowPartnerGarageService } from '../services/cashflow-partner-garage.service';
import { CashflowVoucherGarageCommandService } from '../services/cashflow-voucher-garage-command.service';
import { GarageVoucherCaseSplitService } from '../services/garage-voucher-case-split.service';
import { lockGarageVoucherSeries } from '../helpers/garage-voucher-code.helper';
import { resolveVoucherQrFields } from '../helpers/garage-voucher-qr.helper';
import {
  partnerSignature,
  toRuleState,
} from '../helpers/voucher-rule-state.helper';
import type {
  GarageFlowEvent,
  StatementNettingScope,
} from '../ports/statement-netting.port';
import {
  voucherRuleIssue,
  voucherScope,
} from '../helpers/voucher-netting-scope.helper';
import { writeVoucherManagement } from '../helpers/voucher-management.writer';
import { planOrderPayment } from '../helpers/voucher-order-payment.helper';
import { syncGarageOrderPaymentStatus } from '../../procurement-orders-garage/helpers/garage-order-payment.helper';
import { GarageAllocationSyncService } from './garage-allocation-sync.service';
import { syncOpexFromGarageVoucher } from '../../operating-expenses-garage/helpers/voucher-opex.sync';
import {
  GARAGE_DEBTS_FLOW_EVENTS,
  GarageDebtsFlowEventsService,
} from './garage-debts-flow-events.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';
import { StatementNettingGate } from './statement-netting.gate';

/** Hàm gom sự kiện của transaction luồng công nợ (phát sau commit). */
export type DebtFlowEmit = (event: DebtFlowEvent) => void;

/**
 * Kết quả lệnh ghi phiếu. `data` chỉ null khi chạy thử mà phiếu vi phạm luật (xem `issues`);
 * `balances` là số dư nợ của các phiếu dịch vụ phiếu đang (hoặc vừa thôi) cấn vào.
 */
export type GarageVoucherFlowResult =
  FlowResult<CashflowVoucherGarageRow | null>;

/** Thân lệnh trả dòng phiếu và các phiếu dịch vụ bị ảnh hưởng. */
interface VoucherWritten {
  voucher: CashflowVoucherGarage;
  caseIds: string[];
}

/** Tùy chọn khi phiếu được tạo bởi luồng khác thay vì nhập tay. */
export interface RecordVoucherOptions {
  source?: string;
  extraData?: Record<string, unknown>;
}

/**
 * Orchestrator thu chi garage: mỗi lệnh là MỘT transaction gồm ghi phiếu + áp/đảo phân bổ công nợ.
 * Lỗi ở bước nào thì rollback cả hai. Thứ tự khóa cố định, xem `lockCases`.
 * Lệnh từ route trả `FlowResult`; các hàm `*Within` dành cho luồng ghi nhiều phiếu, ném lỗi nghiệp vụ
 * như cũ (400/404/409).
 */
@Injectable()
export class GarageDebtsFlowService extends AbstractFlow<GarageFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly netting: StatementNettingGate,
    private readonly vouchers: CashflowVoucherGarageCommandService,
    private readonly allocations: GarageVoucherAllocationService,
    private readonly sync: GarageAllocationSyncService,
    private readonly partners: CashflowPartnerGarageService,
    private readonly caseSplits: GarageVoucherCaseSplitService,
  ) {
    super();
  }

  recordVoucher(
    branchId: string | undefined,
    dto: CreateCashflowVoucherGarageDto,
    meta: FlowCommandMeta,
  ): Promise<GarageVoucherFlowResult> {
    return this.runVoucher(
      'garage-voucher.create',
      meta,
      { branchId, dto },
      null,
      { series: [dto.voucherType], ...voucherScope(dto) },
      ({ manager, emit }) =>
        this.record(manager, emit, branchId, dto, meta.actorId),
    );
  }

  /**
   * Chạy `work` trong MỘT transaction của luồng công nợ garage; sự kiện gom qua `emit`
   * và chỉ phát sau commit. Dùng cho luồng ghi nhiều phiếu một lần (đối chiếu file).
   */
  async runFlowTransaction<T>(
    work: (manager: EntityManager, emit: DebtFlowEmit) => Promise<T>,
  ): Promise<T> {
    const result = await this.run(
      {
        operation: 'garage-voucher.batch',
        meta: internalFlowMeta(null),
        payload: null,
      },
      async ({ manager, emit }) => ({ data: await work(manager, emit) }),
    );
    return result.data;
  }

  /**
   * Thân của `recordVoucher` trong transaction có sẵn: kiểm luật, ghi phiếu, phân bổ công nợ.
   * `options.source`/`extraData` cho phiếu sinh tự động (vd. `RECONCILIATION`).
   */
  async recordVoucherWithin(
    manager: EntityManager,
    emit: DebtFlowEmit,
    branchId: string | undefined,
    dto: CreateCashflowVoucherGarageDto,
    actorId: string | null,
    options: RecordVoucherOptions = {},
  ): Promise<CashflowVoucherGarageRow> {
    const { voucher } = await this.record(
      manager,
      emit,
      branchId,
      dto,
      actorId,
      options,
    );
    return toCashflowVoucherRow(voucher);
  }

  private async record(
    manager: EntityManager,
    emit: DebtFlowEmit,
    branchId: string | undefined,
    dto: CreateCashflowVoucherGarageDto,
    actorId: string | null,
    options: RecordVoucherOptions = {},
  ): Promise<VoucherWritten> {
    // Nhiều phiếu DV: phiếu DV đầu là `caseId` của phiếu, tổng chia ≤ số tiền (kiểm trước khi ghi).
    const { caseSplits: _splits, managementVoucherId, ...input } = dto;
    const split = this.caseSplits.planCreate(dto);
    const caseId = split.caseId ?? undefined;
    // Mặc định như V1: phiếu thu đã thu, phiếu chi chờ duyệt.
    const status =
      dto.status ?? (dto.voucherType === 'RECEIPT' ? 'PAID' : 'PENDING');
    assertGarageVoucherRules(toRuleState({ ...input, caseId, status }));
    await assertGarageCommissionCase(
      manager,
      toRuleState({ ...input, caseId, status }),
    );
    await lockGarageVoucherSeries(manager, [dto.voucherType]);
    await lockCases(manager, [caseId, ...split.splits.map((s) => s.caseId)]);
    const order = await planOrderPayment(manager, dto);
    const kase = await this.findCase(manager, branchId, caseId);
    if (!kase) await assertBranchExists(manager, branchId);
    await this.findOtherCases(manager, branchId, split.splits);
    // Tài khoản công ty (nếu chọn) ghi đè ngân hàng/số TK/tên TK bằng dữ liệu server.
    const qr = await resolveVoucherQrFields(manager, dto);
    const voucher = (await this.vouchers.create(manager, {
      ...input,
      ...qr,
      caseId: caseId ?? null,
      // Chi nhánh ERP theo vụ việc (nếu có), không thì chi nhánh đang chọn; UUID KGara chỉ theo vụ việc.
      branchId: kase?.branchId ?? branchId ?? order?.branchId ?? null,
      branchExternalId: kase?.branchExternalId ?? null,
      licensePlate: input.licensePlate ?? kase?.licensePlate ?? null,
      partnerName:
        dto.partnerName ||
        order?.supplierName ||
        defaultGaragePartnerName(dto.voucherType, kase?.customerName) ||
        null,
      status,
      payerType:
        dto.payerType ??
        (dto.voucherType === 'RECEIPT'
          ? await this.allocations.resolvePayer(manager, caseId)
          : 'KH'),
      createdBy: actorId,
      source: options.source ?? 'MANUAL',
      ...(options.extraData ? { extraData: options.extraData } : {}),
    })) as CashflowVoucherGarage;
    if (split.splits.length)
      await this.caseSplits.replace(manager, voucher.id, split.splits);
    await this.allocations.assertDebtLines(manager, voucher, split.splits);
    await this.allocations.applyForVoucher(manager, voucher, actorId);
    await syncOpexFromGarageVoucher(manager, voucher, actorId);
    const caseIds = await this.caseSplits.caseIdsOf(manager, voucher);
    await this.resyncPayable(manager, voucher, caseIds);
    await syncCaseCollection(manager, caseIds);
    await syncGarageOrderPaymentStatus(manager, voucher.procurementOrderId);
    await this.partners.upsertFromVoucher(manager, voucher);
    await writeVoucherManagement(
      manager,
      voucher,
      managementVoucherId ?? undefined,
      branchId,
    );
    this.notify(emit, voucher.id, caseIds);
    return { voucher, caseIds };
  }

  updateVoucher(
    branchId: string | undefined,
    id: string,
    dto: UpdateCashflowVoucherGarageDto,
    meta: FlowCommandMeta,
  ): Promise<GarageVoucherFlowResult> {
    const { actorId } = meta;
    const payload = { branchId, id, dto };
    const operation = 'garage-voucher.update';
    const scope = voucherScope(dto);
    return this.runVoucher(
      operation,
      meta,
      payload,
      id,
      scope,
      async (context) => {
        const { manager, emit } = context;
        const before = (await this.vouchers.lock(
          manager,
          id,
          branchId,
        )) as CashflowVoucherGarage;
        const oldCaseIds = await this.caseSplits.caseIdsOf(manager, before);
        const partnerBefore = partnerSignature(before);
        const { caseSplits: _splits, managementVoucherId, ...input } = dto;
        const { amount, voucherType } = before;
        const split = await this.caseSplits.planUpdate(manager, before, dto);
        await lockCases(manager, [
          ...oldCaseIds,
          split.caseId,
          ...(split.splits ?? []).map((s) => s.caseId),
        ]);
        const patch = Object.fromEntries(
          Object.entries({
            ...input,
            ...(split.caseId !== undefined ? { caseId: split.caseId } : {}),
            ...(await resolveVoucherQrFields(manager, dto)),
          }).filter(([, v]) => v !== undefined),
        );
        assertGarageVoucherRules(
          toRuleState({ ...before, ...patch }),
          toRuleState(before),
        );
        await planOrderPayment(manager, { ...before, ...patch }, id);
        if (patch.caseId)
          await this.findCase(manager, branchId, patch.caseId as string);
        await this.findOtherCases(manager, branchId, split.splits ?? []);
        await assertGarageCommissionCase(
          manager,
          toRuleState({ ...before, ...patch }),
          toRuleState(before),
        );
        await this.allocations.reverseForVoucher(manager, id, actorId);
        const updated = (await this.vouchers.updateActive(
          manager,
          id,
          patch,
          branchId,
        )) as CashflowVoucherGarage;
        if (split.splits)
          await this.caseSplits.replace(manager, id, split.splits);
        await this.allocations.assertDebtLines(manager, updated, split.splits);
        await this.allocations.syncForVoucher(manager, updated, actorId);
        await syncOpexFromGarageVoucher(manager, updated, actorId);
        const caseIds = [
          ...new Set([
            ...oldCaseIds,
            ...(await this.caseSplits.caseIdsOf(manager, updated)),
          ]),
        ];
        await this.resyncPayable(manager, updated, caseIds);
        await syncCaseCollection(manager, caseIds);
        await syncGarageOrderPaymentStatus(manager, updated.procurementOrderId);
        // Danh bạ chỉ ghi khi đổi đối tượng hoặc tài khoản nhận (sửa số tiền không tính là một lần dùng).
        if (partnerSignature(updated) !== partnerBefore)
          await this.partners.upsertFromVoucher(manager, updated);
        await writeVoucherManagement(
          manager,
          updated,
          managementVoucherId,
          branchId,
          { amount, voucherType },
        );
        this.notify(emit, id, caseIds);
        return { voucher: updated, caseIds };
      },
    );
  }

  /** Duyệt, thu chi (PAID: áp phân bổ) hoặc hủy (CANCELLED: đảo phân bổ). */
  changeVoucherStatus(
    branchId: string | undefined,
    id: string,
    next: CashflowVoucherStatus,
    meta: FlowCommandMeta,
  ): Promise<GarageVoucherFlowResult> {
    const operation =
      next === 'CANCELLED' ? 'garage-voucher.cancel' : 'garage-voucher.status';
    const payload = { branchId, id, next };
    return this.runVoucher(operation, meta, payload, id, {}, (context) =>
      this.changeStatus(
        context.manager,
        context.emit,
        branchId,
        id,
        next,
        meta,
      ),
    );
  }

  /** Thân của `changeVoucherStatus` trong transaction có sẵn (vd. hoàn tác file đối chiếu). */
  async changeVoucherStatusWithin(
    manager: EntityManager,
    emit: DebtFlowEmit,
    branchId: string | undefined,
    id: string,
    next: CashflowVoucherStatus,
    actorId: string | null,
  ): Promise<CashflowVoucherGarageRow> {
    const { voucher } = await this.changeStatus(
      manager,
      emit,
      branchId,
      id,
      next,
      internalFlowMeta(actorId),
    );
    return toCashflowVoucherRow(voucher);
  }

  private async changeStatus(
    manager: EntityManager,
    emit: DebtFlowEmit,
    branchId: string | undefined,
    id: string,
    next: CashflowVoucherStatus,
    { actorId, note }: FlowCommandMeta,
  ): Promise<VoucherWritten> {
    const before = (await this.vouchers.lock(
      manager,
      id,
      branchId,
    )) as CashflowVoucherGarage;
    assertGarageVoucherRules(
      toRuleState({ ...before, status: next }),
      toRuleState(before),
    );
    await lockCases(manager, await this.caseSplits.caseIdsOf(manager, before));
    const updated = (await this.vouchers.changeStatus(
      manager,
      id,
      next,
      branchId,
    )) as CashflowVoucherGarage;
    if (note) {
      updated.extraData = { ...updated.extraData, statusNote: note };
      await manager
        .getRepository(CashflowVoucherGarage)
        .update({ id }, { extraData: updated.extraData } as never);
    }
    await this.allocations.syncForVoucher(manager, updated, actorId);
    await syncOpexFromGarageVoucher(manager, updated, actorId);
    const caseIds = await this.caseSplits.caseIdsOf(manager, updated);
    await this.resyncPayable(manager, updated, caseIds);
    await syncCaseCollection(manager, caseIds);
    await syncGarageOrderPaymentStatus(manager, updated.procurementOrderId);
    this.notify(emit, id, caseIds);
    return { voucher: updated, caseIds };
  }

  /**
   * Vỏ chung của lệnh ghi một phiếu: lỗi luật nhập phiếu (400) thành `issues`, ghi xong thì đọc số dư
   * nợ các phiếu dịch vụ liên quan. 404 và 409 vẫn ném thẳng. Sao kê cấn hóa đơn đi theo phiếu qua `netting`.
   * `voucherId` là phiếu có sẵn (khóa trước để phần phiếu đang trừ không đổi), null khi tạo mới.
   */
  private runVoucher(
    operation: string,
    meta: FlowCommandMeta,
    payload: unknown,
    voucherId: string | null,
    scope: StatementNettingScope,
    work: (context: FlowContext<GarageFlowEvent>) => Promise<VoucherWritten>,
  ): Promise<GarageVoucherFlowResult> {
    return this.run<CashflowVoucherGarageRow | null>(
      { operation, meta, payload },
      async (context) => {
        const { manager, issues } = context;
        try {
          if (voucherId) await this.vouchers.lock(manager, voucherId);
          const before = voucherId
            ? await voucherAllocatedByDebt(manager, voucherId)
            : new Map<string, number>();
          const { voucher, caseIds } = await this.netting.around(
            context,
            meta,
            { ...scope, voucherIds: [voucherId] },
            () => work(context),
          );
          return {
            data: toCashflowVoucherRow(voucher),
            balances: await readVoucherDebtBalances(
              manager,
              voucher.id,
              caseIds,
              before,
            ),
          };
        } catch (error) {
          issues.push(voucherRuleIssue(error));
          return { data: null };
        }
      },
    );
  }

  /**
   * Phiếu chi đổi phần hoa hồng của vụ việc (6.x trừ dòng hoa hồng, chi thường đổi số có thể chuyển
   * sang dòng đó): tính lại trong cùng transaction.
   */
  private async resyncPayable(
    manager: EntityManager,
    voucher: CashflowVoucherGarage,
    caseIds: Array<string | null | undefined>,
  ): Promise<void> {
    if (voucher.voucherType !== 'PAYMENT') return;
    for (const caseId of new Set(caseIds)) {
      if (caseId) await this.sync.syncCase(manager, caseId);
    }
  }

  /** Vụ việc v2; có chọn chi nhánh ERP thì phải cùng chi nhánh. */
  private async findCase(
    manager: EntityManager,
    branchId: string | undefined,
    caseId?: string | null,
  ): Promise<CaseGarage | null> {
    if (!caseId) return null;
    const found = await manager.getRepository(CaseGarage).findOne({
      where: { id: caseId, ...branchWhere(branchId), isDeleted: false },
    });
    if (!found) throw new NotFoundException('Không có vụ việc trong chi nhánh');
    return found;
  }

  /** Phiếu DV thứ 2 trở đi của bộ chia cũng phải thuộc chi nhánh (phiếu DV đầu đã kiểm là `caseId`). */
  private async findOtherCases(
    manager: EntityManager,
    branchId: string | undefined,
    splits: Array<{ caseId: string }>,
  ): Promise<void> {
    for (const s of splits.slice(1))
      await this.findCase(manager, branchId, s.caseId);
  }

  private notify(
    emit: DebtFlowEmit,
    voucherId: string,
    caseIds: Array<string | null | undefined>,
  ): void {
    emit({
      type: GARAGE_DEBTS_FLOW_EVENTS.voucherChanged,
      documentType: 'CASHFLOW_VOUCHER_GARAGE',
      documentId: voucherId,
      payload: { caseIds: caseIds.filter(Boolean) },
    });
  }
}
