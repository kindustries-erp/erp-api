import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type {
  CashflowLinkWriteMeta,
  CashflowLinkPair,
  CashflowLinkStorePort,
} from '@/v2/core/flows/cashflow-links';

import {
  ACTIVE_INVOICE_LINKS_SQL,
  INSERT_INVOICE_LINKS_SQL,
  REMOVE_INVOICE_LINK_SQL,
} from '../helpers/finance-invoice-link.sql';

const LINK_SOURCES = ['MANUAL', 'SUGGESTION', 'SCRIPT'];

/**
 * Kho link dòng tiền ↔ hóa đơn trên `cashflow_invoice_links` (link-only). KHÔNG đụng
 * sổ cấn trừ hay bút toán. Gỡ link là xóa mềm.
 */
@Injectable()
export class CashflowInvoiceLinkStoreAdapter implements CashflowLinkStorePort {
  async findActive(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
  ): Promise<CashflowLinkPair[]> {
    if (!pairs.length) return [];
    const rows = (await manager.query(ACTIVE_INVOICE_LINKS_SQL, [
      pairs.map((p) => p.voucherId),
      pairs.map((p) => p.targetId),
    ])) as { voucher_id: string; target_id: string }[];
    return rows.map((r) => ({
      voucherId: r.voucher_id,
      targetId: r.target_id,
    }));
  }

  async insert(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
    meta: CashflowLinkWriteMeta,
  ): Promise<void> {
    if (!pairs.length) return;
    const source = LINK_SOURCES.includes(meta.source ?? '')
      ? meta.source
      : 'MANUAL';
    await manager.query(INSERT_INVOICE_LINKS_SQL, [
      pairs.map((p) => p.voucherId),
      pairs.map((p) => p.targetId),
      source,
      meta.note?.trim() || null,
      meta.actorId,
    ]);
  }

  async remove(
    manager: EntityManager,
    pair: CashflowLinkPair,
    meta: CashflowLinkWriteMeta,
  ): Promise<boolean> {
    const result = (await manager.query(REMOVE_INVOICE_LINK_SQL, [
      pair.voucherId,
      pair.targetId,
      meta.actorId,
      meta.note,
    ])) as unknown;
    // pg trả [rows, rowCount] cho UPDATE ... RETURNING
    const rows =
      Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result;
    return Array.isArray(rows) && rows.length > 0;
  }
}
