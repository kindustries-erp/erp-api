import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  AbstractFlow,
  type DocumentRef,
  type FlowCommandMeta,
  FlowRejectedException,
  type FlowResult,
  issue,
} from '@/v2/core/flows/base';

import type {
  CashflowLinkedPair,
  CashflowLinkIssueCode,
  CashflowLinkOptions,
  CashflowLinkPair,
  CashflowLinkResultData,
  CashflowLinksFlowEvent,
  CashflowLinkStorePort,
  CashflowLinkTarget,
  CashflowLinkTargetPort,
  CashflowLinkVoucher,
  CashflowLinkVoucherPort,
  CashflowUnlinkResultData,
} from '../contracts/cashflow-links-flow-core.contract';

/** Số cặp tối đa trong một lần link hàng loạt. */
export const MAX_CASHFLOW_LINK_PAIRS = 200;

/** `type` của dòng tiền trong `DocumentRef`, trùng với sổ cấn trừ. */
const VOUCHER_TYPE = 'CASHFLOW';

const pairKey = (p: CashflowLinkPair) => `${p.voucherId}|${p.targetId}`;

const fail = (code: CashflowLinkIssueCode, message: string) =>
  new FlowRejectedException([issue(code, message)]);

/**
 * Khung điều phối cashflow-links-flow-core (abstract): link dòng tiền ↔ chứng từ đích trong MỘT
 * transaction (khóa dòng tiền rồi khóa đích theo thứ tự id), bỏ qua cặp đã link. Chống ghi trùng,
 * chạy thử và phát sự kiện sau commit do `AbstractFlow` lo.
 * Chỉ ghi bảng link qua `store`: không cấn trừ, không bút toán, nên `balances` luôn rỗng.
 * Không có @Injectable: module con kế thừa, khai báo cổng bằng Clean DI constructor.
 */
export abstract class AbstractCashflowLinksFlowService extends AbstractFlow<CashflowLinksFlowEvent> {
  protected abstract readonly vouchers: CashflowLinkVoucherPort;
  protected abstract readonly targets: CashflowLinkTargetPort;
  protected abstract readonly store: CashflowLinkStorePort;

  /** Hook kiểm cặp riêng của module con: trả lý do để chặn, null là cho link. */
  protected checkPair(
    _voucher: CashflowLinkVoucher,
    _target: CashflowLinkTarget,
  ): string | null {
    return null;
  }

  /** Link nhiều cặp; cặp trùng trong đầu vào gộp lại, cặp đã link thì bỏ qua. */
  protected linkPairs(
    input: CashflowLinkPair[],
    meta: FlowCommandMeta,
    { branchId, source }: CashflowLinkOptions,
  ): Promise<FlowResult<CashflowLinkResultData>> {
    const pairs = [...new Map(input.map((p) => [pairKey(p), p])).values()];
    const command = {
      operation: 'cashflow-links.link',
      meta,
      payload: { pairs, source },
    };
    return this.run(command, async ({ manager, emit, issues }) => {
      if (!pairs.length) {
        throw fail('NO_LINES', 'Chưa chọn cặp nào để liên kết');
      }
      if (pairs.length > MAX_CASHFLOW_LINK_PAIRS) {
        throw fail(
          'TOO_MANY_LINES',
          `Tối đa ${MAX_CASHFLOW_LINK_PAIRS} liên kết mỗi lần`,
        );
      }
      const vouchers = await this.lockVouchers(manager, pairs, branchId);
      const targets = await this.lockTargets(manager, pairs);
      pairs.forEach((pair, index) => {
        const target = targets.get(pair.targetId)!;
        const add = (code: CashflowLinkIssueCode, reason: string) =>
          issues.push(
            issue(code, `${target.code}: ${reason}`, {
              ref: this.targetRef(target.id, target),
              rowNumber: index + 1,
            }),
          );
        const rejected = this.checkPair(vouchers.get(pair.voucherId)!, target);
        if (target.blockedReason) add('BLOCKED_TARGET', target.blockedReason);
        if (rejected) add('PAIR_REJECTED', rejected);
      });
      if (issues.length) return { data: { linked: [], skipped: [] } };

      const active = new Set(
        (await this.store.findActive(manager, pairs)).map(pairKey),
      );
      const fresh = pairs.filter((p) => !active.has(pairKey(p)));
      if (fresh.length) {
        const { actorId, note } = meta;
        await this.store.insert(manager, fresh, { actorId, note, source });
      }
      fresh.forEach((p) =>
        emit(this.event('CASHFLOW_LINKED', p, meta.actorId)),
      );
      const toPair = (p: CashflowLinkPair) =>
        this.pairRef(p, vouchers.get(p.voucherId)!, targets.get(p.targetId)!);
      return {
        data: {
          linked: fresh.map(toPair),
          skipped: pairs.filter((p) => active.has(pairKey(p))).map(toPair),
        },
      };
    });
  }

  /** Gỡ một link còn hiệu lực (xóa mềm). Không có link thì 404. */
  protected unlinkPair(
    pair: CashflowLinkPair,
    meta: FlowCommandMeta,
    { branchId }: CashflowLinkOptions,
  ): Promise<FlowResult<CashflowUnlinkResultData>> {
    const command = {
      operation: 'cashflow-links.unlink',
      meta,
      payload: pair,
    };
    return this.run(command, async ({ manager, emit }) => {
      const vouchers = await this.lockVouchers(manager, [pair], branchId);
      // Đích đã xóa vẫn gỡ được: chỉ đọc để lấy mã hiển thị.
      const [target] = await this.targets.lockTargets(manager, [pair.targetId]);
      const { actorId, note } = meta;
      const removed = await this.store.remove(manager, pair, { actorId, note });
      if (!removed) throw new NotFoundException('Không có liên kết để gỡ');
      emit(this.event('CASHFLOW_UNLINKED', pair, actorId));
      const voucher = vouchers.get(pair.voucherId)!;
      return { data: { unlinked: this.pairRef(pair, voucher, target) } };
    });
  }

  private async lockVouchers(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
    branchId: string | null,
  ): Promise<Map<string, CashflowLinkVoucher>> {
    const ids = [...new Set(pairs.map((p) => p.voucherId))].sort();
    const rows = await this.vouchers.lockVouchers(manager, ids, branchId);
    return this.byId(ids, rows, 'dòng tiền');
  }

  private async lockTargets(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
  ): Promise<Map<string, CashflowLinkTarget>> {
    const ids = [...new Set(pairs.map((p) => p.targetId))].sort();
    const rows = await this.targets.lockTargets(manager, ids);
    return this.byId(ids, rows, this.targets.documentType);
  }

  private byId<T extends { id: string }>(
    ids: string[],
    rows: T[],
    label: string,
  ): Map<string, T> {
    const map = new Map(rows.map((r) => [r.id, r]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length) {
      throw new NotFoundException(
        `Không tìm thấy ${label}: ${missing.join(', ')}`,
      );
    }
    return map;
  }

  private targetRef(
    id: string,
    target: CashflowLinkTarget | undefined,
  ): DocumentRef {
    return { type: this.targets.documentType, id, code: target?.code ?? null };
  }

  private pairRef(
    pair: CashflowLinkPair,
    voucher: CashflowLinkVoucher,
    target: CashflowLinkTarget | undefined,
  ): CashflowLinkedPair {
    return {
      source: {
        type: VOUCHER_TYPE,
        id: pair.voucherId,
        code: voucher.voucherCode,
      },
      target: this.targetRef(pair.targetId, target),
    };
  }

  private event(
    type: string,
    pair: CashflowLinkPair,
    actorId: string | null,
  ): CashflowLinksFlowEvent {
    return {
      type,
      documentType: 'CASHFLOW_VOUCHER',
      documentId: pair.voucherId,
      actorId,
      payload: {
        targetType: this.targets.documentType,
        targetId: pair.targetId,
      },
    };
  }
}
