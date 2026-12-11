import { NotFoundException } from '@nestjs/common';

import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import {
  LINKED_GARAGE_VOUCHERS_SQL,
  LINKED_INVOICES_SQL,
} from '../helpers/cashflow-management-links.sql';
import type { CashflowManagementQueryService } from './cashflow-management-query.service';
import { CashflowManagementDetailService } from './cashflow-management-detail.service';

const ENTITY = {
  id: 'm-1',
  voucherCode: 'BNK-20261112-0001',
  voucherType: 'RECEIPT',
  status: 'PAID',
  sourceType: 'BANK',
  transDate: '2026-11-12',
  transactedAt: new Date('2026-11-11T22:31:00Z'),
  amount: '300.00',
  creditAmount: '300',
  debitAmount: '0',
  bankAccountId: 'acc-1',
  branchIds: ['B1'],
  source: 'IMPORT',
  createdAt: new Date('2026-11-12T00:00:00Z'),
};

function setup(entity: unknown = ENTITY) {
  const qb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(entity),
  };
  const sql = jest.fn((text: string, _params?: unknown[]) => {
    if (text === LINKED_INVOICES_SQL) {
      return Promise.resolve([
        {
          invoiceId: 'inv-1',
          kind: 'LINK',
          linkId: 'l-1',
          note: 'khớp tay',
          netOffAmount: null,
          invoiceNo: '0001',
          serialNo: 'C26TAA',
          invoiceDate: '2026-11-10',
          direction: 'OUT',
          partnerName: 'KH A',
          totalAmount: '300.0000',
        },
        {
          invoiceId: 'inv-2',
          kind: 'NET_OFF',
          linkId: null,
          note: null,
          netOffAmount: '120.5000',
          invoiceNo: '0002',
          serialNo: 'C26TAA',
          invoiceDate: '2026-11-11',
          direction: 'OUT',
          partnerName: 'KH B',
          totalAmount: '500',
        },
      ]);
    }
    if (text === LINKED_GARAGE_VOUCHERS_SQL) {
      return Promise.resolve([
        {
          id: 'g-1',
          voucherCode: 'PT-1',
          voucherType: 'RECEIPT',
          status: 'PAID',
          transDate: '2026-11-12',
          amount: '300.00',
          licensePlate: '50H27541',
          partnerName: 'KH A',
        },
      ]);
    }
    return Promise.resolve([]);
  });
  const repo = {
    createQueryBuilder: jest.fn(() => qb),
    manager: { query: sql },
  };
  const query = {
    withPartnerNames: jest.fn((rows: unknown[]) => Promise.resolve(rows)),
    withAccountNames: jest.fn((rows: CashflowManagementRow[]) =>
      Promise.resolve(rows.map((r) => ({ ...r, accountName: 'TCB 1903' }))),
    ),
  } as unknown as CashflowManagementQueryService;
  const svc = new CashflowManagementDetailService(repo as never, query);
  return { svc, qb, sql };
}

describe('CashflowManagementDetailService', () => {
  it('trả dòng + HĐ liên kết (LINK và NET_OFF) + phiếu garage, tiền là number', async () => {
    const { svc, sql } = setup();
    const out = await svc.findOne('B1', 'm-1');
    expect(out).toMatchObject({
      id: 'm-1',
      amount: 300,
      accountName: 'TCB 1903',
    });
    expect(out.linkedInvoices).toEqual([
      expect.objectContaining({
        invoiceId: 'inv-1',
        kind: 'LINK',
        netOffAmount: null,
        totalAmount: 300,
      }),
      expect.objectContaining({
        invoiceId: 'inv-2',
        kind: 'NET_OFF',
        netOffAmount: 120.5,
        totalAmount: 500,
      }),
    ]);
    expect(out.linkedGarageVouchers).toEqual([
      expect.objectContaining({ id: 'g-1', amount: 300 }),
    ]);
    for (const call of sql.mock.calls) expect(call[1]).toEqual(['m-1']);
  });

  it('lọc theo chi nhánh đang chọn (branch_id hoặc branch_ids)', async () => {
    const { svc, qb } = setup();
    await svc.findOne('B1', 'm-1');
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('ANY(v.branchIds)'),
      { cfmBranch: 'B1' },
    );
  });

  it('không có dòng (hoặc khác chi nhánh) thì 404, không truy vấn link', async () => {
    const { svc, sql } = setup(null);
    await expect(svc.findOne('B2', 'm-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(sql).not.toHaveBeenCalled();
  });
});

describe('LINKED_INVOICES_SQL', () => {
  it('đọc union link v2 (bỏ xóa mềm) và cấn trừ V1, không ghi gì', () => {
    expect(LINKED_INVOICES_SQL).toContain('FROM cashflow_invoice_links l');
    expect(LINKED_INVOICES_SQL).toContain('l.is_deleted = false');
    expect(LINKED_INVOICES_SQL).toContain('UNION ALL');
    expect(LINKED_INVOICES_SQL).toContain('n.bank_transaction_id = $1');
    expect(LINKED_INVOICES_SQL).not.toMatch(/INSERT|UPDATE|DELETE/);
  });
});
