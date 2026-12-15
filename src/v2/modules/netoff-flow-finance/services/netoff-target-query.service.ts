import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { invoiceSearchTerms } from '@/v2/core/invoices-core/helpers/invoice-search.sql';
import type { NetoffDirection } from '@/v2/core/netoff-flow-core';

import {
  type NetoffInvoiceRow,
  toInvoiceNetoffTarget,
} from '../adapters/invoice-netoff-target.adapter';
import {
  TARGET_ALLOCATIONS_SQL,
  TARGET_CANDIDATES_SQL,
  TARGET_INVOICE_SQL,
  TARGET_SOURCE_IDS_SQL,
} from '../helpers/netoff-target.sql';
import { NetoffFlowCommandService } from './netoff-flow-command.service';

export interface NetoffTargetAllocationRow {
  id: string;
  source_id: string;
  amount: number;
  origin: string;
  source_type: 'BANK' | 'CASH';
  code: string;
  trans_date: string | null;
  description: string;
  source_remaining: number;
}

/** Hóa đơn đang xem: số phải trả (đã trừ HĐ điều chỉnh), đã cấn và còn lại. */
export interface NetoffTargetInvoice {
  id: string;
  code: string;
  invoiceNo: string | null;
  issueDate: string | null;
  partnerId: string | null;
  direction: NetoffDirection;
  total: number;
  used: number;
  remaining: number;
  blockedReason: string | null;
}

export interface NetoffSourceCandidateRow {
  id: string;
  source_type: 'BANK' | 'CASH';
  code: string;
  trans_date: string;
  description: string | null;
  label: string;
  partner_name: string | null;
  partner_id: string | null;
  amount: number;
  remaining: number;
}

type TargetInvoiceRow = NetoffInvoiceRow & {
  invoice_no: string | null;
  issue_date: string | null;
  partner_id: string | null;
  used_amount: number | string;
};

/** Đọc các phân bổ của một hóa đơn. Kéo dữ liệu V1 vào sổ trước khi đọc. */
@Injectable()
export class NetoffTargetQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: NetoffFlowCommandService,
  ) {}

  async allocations(targetId: string): Promise<NetoffTargetAllocationRow[]> {
    const sources = (await this.dataSource.query(TARGET_SOURCE_IDS_SQL, [
      targetId,
    ])) as { id: string }[];
    await this.flow.refresh(sources.map((s) => s.id));
    return this.dataSource.query(TARGET_ALLOCATIONS_SQL, [targetId]);
  }

  async invoice(targetId: string): Promise<NetoffTargetInvoice> {
    const [row] = (await this.dataSource.query(TARGET_INVOICE_SQL, [
      targetId,
    ])) as TargetInvoiceRow[];
    if (!row) throw new NotFoundException('Không tìm thấy hóa đơn');
    const target = toInvoiceNetoffTarget(row);
    const used = Number(row.used_amount) || 0;
    const remaining =
      Math.max(0, Math.round(target.payable * 100) - Math.round(used * 100)) /
      100;
    return {
      id: target.id,
      code: target.code,
      invoiceNo: row.invoice_no,
      issueDate: row.issue_date,
      partnerId: row.partner_id,
      direction: target.direction,
      total: target.payable,
      used,
      remaining,
      blockedReason: target.blockedReason ?? null,
    };
  }

  /** Dòng tiền ứng viên của một hóa đơn; hóa đơn bị chặn hoặc đã cấn đủ thì không có. */
  async candidates(
    invoice: NetoffTargetInvoice,
    filter: {
      sources: string[];
      branchId: string | null;
      search?: string;
    },
  ): Promise<NetoffSourceCandidateRow[]> {
    const { sources, branchId, search } = filter;
    if (!sources.length || invoice.blockedReason || invoice.remaining <= 0) {
      return [];
    }
    const terms = invoiceSearchTerms(search);
    return this.dataSource.query(TARGET_CANDIDATES_SQL, [
      invoice.direction,
      sources,
      branchId,
      invoice.id,
      invoice.issueDate,
      invoice.partnerId,
      invoice.remaining,
      invoice.invoiceNo,
      terms.text,
      terms.amount,
    ]);
  }
}
