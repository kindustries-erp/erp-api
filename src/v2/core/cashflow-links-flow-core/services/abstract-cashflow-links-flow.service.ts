import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import type {
  CashflowLinkMeta,
  CashflowLinkPair,
  CashflowLinkResult,
  CashflowLinkStorePort,
  CashflowLinkTarget,
  CashflowLinkTargetPort,
  CashflowLinkVoucher,
  CashflowLinkVoucherPort,
  CashflowLinksFlowEvent,
  CashflowLinksFlowEventPort,
} from '../contracts/cashflow-links-flow-core.contract';

/** Số cặp tối đa trong một lần link hàng loạt. */
export const MAX_CASHFLOW_LINK_PAIRS = 200;

const pairKey = (p: CashflowLinkPair) => `${p.voucherId}|${p.targetId}`;

/**
 * Khung điều phối cashflow-links-flow-core (abstract): link dòng tiền ↔ chứng từ đích trong MỘT
 * transaction (khóa dòng tiền rồi khóa đích theo thứ tự id), bỏ qua cặp đã link, gom sự kiện và
 * chỉ phát sau commit. Chỉ ghi bảng link qua `store`: không cấn trừ, không bút toán.
 * Không có @Injectable: module con kế thừa, khai báo cổng bằng Clean DI constructor.
 */
export abstract class AbstractCashflowLinksFlowService {
  protected readonly logger = new Logger(this.constructor.name);
  protected abstract readonly dataSource: DataSource;
  protected abstract readonly events: CashflowLinksFlowEventPort;
  protected abstract readonly vouchers: CashflowLinkVoucherPort;
  protected abstract readonly targets: CashflowLinkTargetPort;
  protected abstract readonly store: CashflowLinkStorePort;

  /** Hook kiểm cặp riêng của module con (mặc định cho link mọi chiều). Ném lỗi để chặn. */
  protected assertPair(
    _voucher: CashflowLinkVoucher,
    _target: CashflowLinkTarget,
  ): void {}

  /** Link nhiều cặp; cặp trùng trong đầu vào gộp lại, cặp đã link thì bỏ qua. */
  protected async linkPairs(
    input: CashflowLinkPair[],
    meta: CashflowLinkMeta,
  ): Promise<CashflowLinkResult> {
    const pairs = [...new Map(input.map((p) => [pairKey(p), p])).values()];
    if (!pairs.length)
      throw new BadRequestException('Chưa chọn cặp nào để liên kết');
    if (pairs.length > MAX_CASHFLOW_LINK_PAIRS) {
      throw new BadRequestException(
        `Tối đa ${MAX_CASHFLOW_LINK_PAIRS} liên kết mỗi lần`,
      );
    }
    return this.runInTransaction(async (manager, emit) => {
      const vouchers = await this.lockVouchers(manager, pairs, meta.branchId);
      const targets = await this.lockTargets(manager, pairs);
      for (const pair of pairs) {
        const target = targets.get(pair.targetId)!;
        if (target.blockedReason) {
          throw new BadRequestException(
            `${target.code}: ${target.blockedReason}`,
          );
        }
        this.assertPair(vouchers.get(pair.voucherId)!, target);
      }
      const active = new Set(
        (await this.store.findActive(manager, pairs)).map(pairKey),
      );
      const linked = pairs.filter((p) => !active.has(pairKey(p)));
      const skipped = pairs.filter((p) => active.has(pairKey(p)));
      if (linked.length) await this.store.insert(manager, linked, meta);
      for (const pair of linked) {
        emit(this.event('CASHFLOW_LINKED', pair, meta));
      }
      return { linked, skipped };
    });
  }

  /** Gỡ một link còn hiệu lực (xóa mềm). Không có link thì 404. */
  protected unlinkPair(
    pair: CashflowLinkPair,
    meta: CashflowLinkMeta,
  ): Promise<CashflowLinkPair> {
    return this.runInTransaction(async (manager, emit) => {
      await this.vouchers.lockVouchers(
        manager,
        [pair.voucherId],
        meta.branchId,
      );
      const removed = await this.store.remove(manager, pair, meta);
      if (!removed) throw new NotFoundException('Không có liên kết để gỡ');
      emit(this.event('CASHFLOW_UNLINKED', pair, meta));
      return pair;
    });
  }

  /**
   * Chạy `work` trong một transaction. `emit` chỉ gom sự kiện; sự kiện được phát sau commit.
   * Transaction lỗi (rollback) thì không phát sự kiện nào.
   */
  protected async runInTransaction<T>(
    work: (
      manager: EntityManager,
      emit: (event: CashflowLinksFlowEvent) => void,
    ) => Promise<T>,
  ): Promise<T> {
    const pending: CashflowLinksFlowEvent[] = [];
    const result = await this.dataSource.transaction((manager) =>
      work(manager, (event) => {
        pending.push(event);
      }),
    );
    await this.publishAfterCommit(pending);
    return result;
  }

  /** Phát sự kiện đã commit. Lỗi phát chỉ ghi log, không làm hỏng kết quả đã commit. */
  protected async publishAfterCommit(
    events: CashflowLinksFlowEvent[],
  ): Promise<void> {
    for (const event of events) {
      try {
        await this.events.publish(event);
      } catch (error) {
        this.logger.warn(
          `Không phát được sự kiện ${event.type} (${event.documentType} ${event.documentId}): ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private async lockVouchers(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
    branchId: string | null,
  ): Promise<Map<string, CashflowLinkVoucher>> {
    const ids = [...new Set(pairs.map((p) => p.voucherId))].sort();
    const rows = await this.vouchers.lockVouchers(manager, ids, branchId);
    const map = new Map(rows.map((r) => [r.id, r]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length) {
      throw new NotFoundException(
        `Không tìm thấy dòng tiền: ${missing.join(', ')}`,
      );
    }
    return map;
  }

  private async lockTargets(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
  ): Promise<Map<string, CashflowLinkTarget>> {
    const ids = [...new Set(pairs.map((p) => p.targetId))].sort();
    const rows = await this.targets.lockTargets(manager, ids);
    const map = new Map(rows.map((r) => [r.id, r]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length) {
      throw new NotFoundException(
        `Không tìm thấy ${this.targets.documentType}: ${missing.join(', ')}`,
      );
    }
    return map;
  }

  private event(
    type: string,
    pair: CashflowLinkPair,
    meta: CashflowLinkMeta,
  ): CashflowLinksFlowEvent {
    return {
      type,
      documentType: 'CASHFLOW_VOUCHER',
      documentId: pair.voucherId,
      actorId: meta.actorId,
      payload: {
        targetType: this.targets.documentType,
        targetId: pair.targetId,
      },
    };
  }
}
