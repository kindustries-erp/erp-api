import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

import { CashflowInvoiceLinkStoreAdapter } from '../adapters/cashflow-invoice-link-store.adapter';
import { FinanceInvoiceLinkAdapter } from '../adapters/finance-invoice-link.adapter';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import { LOCK_MANAGEMENT_VOUCHERS_SQL } from '@/v2/modules/cashflow-vouchers-management/helpers/management-voucher-link.sql';
import {
  ACTIVE_INVOICE_LINKS_SQL,
  INSERT_INVOICE_LINKS_SQL,
  LOCK_FINANCE_INVOICES_SQL,
  REMOVE_INVOICE_LINK_SQL,
} from '../helpers/finance-invoice-link.sql';
import { CashflowLinksFlowFinanceService } from './cashflow-links-flow-finance.service';

/**
 * Integration (fake DB trong bộ nhớ): service + 3 adapter thật, SQL thật được định tuyến theo hằng số.
 * Chứng minh link-only: chỉ ghi `cashflow_invoice_links`, không câu nào chạm netoff hay bút toán,
 * và transaction lỗi thì không để lại link.
 */
interface LinkRow {
  voucherId: string;
  invoiceId: string;
  isDeleted: boolean;
  note: string | null;
  createdBy: string | null;
}

function fakeDb() {
  const db = {
    vouchers: [
      { id: 'v-in', branch: 'b1', type: 'RECEIPT' },
      { id: 'v-out', branch: 'b2', type: 'PAYMENT' },
    ],
    invoices: [
      { id: 'i-ok', status: 1, direction: 'OUT' },
      { id: 'i-buy', status: 1, direction: 'IN' },
      { id: 'i-cancel', status: 6, direction: 'OUT' },
    ],
    links: [] as LinkRow[],
    netoffs: 0,
    journals: 0,
    statements: [] as string[],
  };

  const query = (sql: string, p: unknown[]): unknown => {
    db.statements.push(sql);
    switch (sql) {
      case LOCK_MANAGEMENT_VOUCHERS_SQL: {
        const [ids, branch] = p as [string[], string | null];
        return db.vouchers
          .filter((v) => ids.includes(v.id) && (!branch || v.branch === branch))
          .map((v) => ({
            id: v.id,
            voucher_code: v.id,
            source_type: 'BANK',
            description: null,
            direction: v.type === 'RECEIPT' ? 'IN' : 'OUT',
            amount: 100,
            trans_date: '2026-12-10',
            partner_id: null,
            branch_ids: [v.branch],
          }));
      }
      case LOCK_FINANCE_INVOICES_SQL: {
        const [ids] = p as [string[]];
        return db.invoices
          .filter((i) => ids.includes(i.id))
          .map((i) => ({
            id: i.id,
            code: i.id,
            cash_direction: i.direction === 'OUT' ? 'IN' : 'OUT',
            amount: 100,
            issue_date: '2026-12-01',
            tax_invoice_status: i.status,
            partner_id: null,
          }));
      }
      case ACTIVE_INVOICE_LINKS_SQL: {
        const [vs, is] = p as [string[], string[]];
        return db.links
          .filter(
            (l) =>
              !l.isDeleted &&
              vs.some((v, k) => v === l.voucherId && is[k] === l.invoiceId),
          )
          .map((l) => ({ voucher_id: l.voucherId, target_id: l.invoiceId }));
      }
      case INSERT_INVOICE_LINKS_SQL: {
        const [vs, is, , note, by] = p as [
          string[],
          string[],
          string,
          string | null,
          string | null,
        ];
        vs.forEach((voucherId, k) =>
          db.links.push({
            voucherId,
            invoiceId: is[k],
            isDeleted: false,
            note,
            createdBy: by,
          }),
        );
        return [];
      }
      case REMOVE_INVOICE_LINK_SQL: {
        const [v, i] = p as [string, string];
        const hit = db.links.filter(
          (l) => !l.isDeleted && l.voucherId === v && l.invoiceId === i,
        );
        hit.forEach((l) => (l.isDeleted = true));
        return [hit.map(() => ({ id: 'x' })), hit.length];
      }
      default:
        throw new Error(`SQL ngoài dự kiến: ${sql.slice(0, 60)}`);
    }
  };

  const dataSource = {
    transaction: async (work: (m: EntityManager) => Promise<unknown>) => {
      const snapshot = db.links.map((l) => ({ ...l }));
      try {
        return await work({
          query: (sql: string, p: unknown[]) => Promise.resolve(query(sql, p)),
        } as unknown as EntityManager);
      } catch (error) {
        db.links = snapshot;
        throw error;
      }
    },
  } as unknown as DataSource;

  const idempotency = {
    claim: () => Promise.resolve(null),
    save: () => Promise.resolve(),
  };
  const service = new CashflowLinksFlowFinanceService(
    dataSource,
    idempotency as never,
    new ManagementVoucherLinkAdapter(),
    new FinanceInvoiceLinkAdapter(),
    new CashflowInvoiceLinkStoreAdapter(),
  );
  return { db, service };
}

const meta = {
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: 'đối chiếu',
};
const all = { branchId: null };

describe('CashflowLinksFlowFinanceService (integration, link-only)', () => {
  it('link nhiều hóa đơn: chỉ ghi bảng link, 0 netoff, 0 bút toán', async () => {
    const { db, service } = fakeDb();
    const out = await service.linkInvoicesToVoucher(
      'v-in',
      ['i-ok', 'i-buy'],
      meta,
      all,
    );
    expect(out.data.linked).toHaveLength(2);
    expect(db.links.filter((l) => !l.isDeleted)).toHaveLength(2);
    expect(db.links[0]).toMatchObject({ note: 'đối chiếu', createdBy: 'u1' });
    expect(db.netoffs).toBe(0);
    expect(db.journals).toBe(0);
    expect(
      db.statements.some((s) =>
        /erp_invoice_voucher_netoff|erp_journal|erp_bank_transactions/i.test(
          s.replace(/NOT EXISTS[\s\S]*$/, ''),
        ),
      ),
    ).toBe(false);
    expect(
      db.statements.filter((s) => /^\s*(INSERT|UPDATE|DELETE)/i.test(s)),
    ).toEqual([INSERT_INVOICE_LINKS_SQL]);
  });

  it('link lại cùng cặp: idempotent, không thêm dòng', async () => {
    const { db, service } = fakeDb();
    await service.linkInvoicesToVoucher('v-in', ['i-ok'], meta, all);
    const again = await service.linkVouchersToInvoice(
      'i-ok',
      ['v-in'],
      meta,
      all,
    );
    expect(again.data).toEqual({
      linked: [],
      skipped: [
        {
          source: { type: 'CASHFLOW', id: 'v-in', code: 'v-in' },
          target: { type: 'INVOICE', id: 'i-ok', code: 'i-ok' },
        },
      ],
    });
    expect(db.links).toHaveLength(1);
  });

  it('một hóa đơn bị hủy trong lô: chặn cả lô, không để lại link', async () => {
    const { db, service } = fakeDb();
    await expect(
      service.linkInvoicesToVoucher('v-in', ['i-ok', 'i-cancel'], meta, all),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.links).toHaveLength(0);
  });

  it('dòng tiền ngoài chi nhánh header: 404', async () => {
    const { db, service } = fakeDb();
    await expect(
      service.linkInvoicesToVoucher('v-out', ['i-buy'], meta, {
        branchId: 'b1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.links).toHaveLength(0);
  });

  it('gỡ link: xóa mềm; gỡ lần hai 404; link lại tạo dòng mới', async () => {
    const { db, service } = fakeDb();
    await service.linkInvoicesToVoucher('v-in', ['i-ok'], meta, all);
    await service.unlink('v-in', 'i-ok', meta, all);
    expect(db.links[0].isDeleted).toBe(true);
    await expect(
      service.unlink('v-in', 'i-ok', meta, all),
    ).rejects.toBeInstanceOf(NotFoundException);
    await service.linkInvoicesToVoucher('v-in', ['i-ok'], meta, all);
    expect(db.links.filter((l) => !l.isDeleted)).toHaveLength(1);
    expect(db.links).toHaveLength(2);
  });
});
