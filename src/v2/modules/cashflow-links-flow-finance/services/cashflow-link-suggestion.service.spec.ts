import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type {
  ManagementLinkVoucher,
  ManagementVoucherLinkAdapter,
} from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import {
  INVOICE_LINK_SEARCH_SQL,
  INVOICE_SUGGESTION_CANDIDATES_SQL,
} from '../helpers/finance-invoice-link.sql';
import {
  CashflowLinkSuggestionService,
  SEARCH_RESULT_LIMIT,
} from './cashflow-link-suggestion.service';

const voucher: ManagementLinkVoucher = {
  id: 'v1',
  voucherCode: 'BNK-20261210-0001',
  sourceType: 'BANK',
  description: 'TT HD 2167',
  direction: 'IN',
  amount: 393660,
  transDate: '2026-12-10',
  partnerId: 'p1',
  branchIds: [],
};

const invoiceRow = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  code: 'C26TGA/2167',
  invoice_no: '2167',
  cash_direction: 'IN',
  amount: 393660,
  issue_date: '2026-12-09',
  tax_invoice_status: 1,
  partner_id: 'p1',
  ...over,
});

function setup(
  rows: unknown[] = [],
  vouchers: ManagementLinkVoucher[] = [voucher],
) {
  const query = jest.fn().mockResolvedValue(rows);
  const dataSource = { query, manager: {} } as unknown as DataSource;
  const adapter = {
    readVouchers: jest.fn().mockResolvedValue(vouchers),
  } as unknown as ManagementVoucherLinkAdapter;
  return {
    service: new CashflowLinkSuggestionService(dataSource, adapter),
    query,
    adapter,
  };
}

describe('CashflowLinkSuggestionService', () => {
  it('voucherOrThrow: đọc theo phạm vi chi nhánh, không có thì 404', async () => {
    const { service, adapter } = setup();
    await expect(service.voucherOrThrow('v1', 'b1')).resolves.toBe(voucher);
    expect(adapter.readVouchers).toHaveBeenCalledWith({}, ['v1'], 'b1');
    const empty = setup([], []);
    await expect(
      empty.service.voucherOrThrow('v9', null),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('truyền tham số theo thứ tự SQL và trả list v2 đã xếp hạng', async () => {
    const { service, query } = setup([
      invoiceRow({
        id: 'i2',
        code: 'X',
        invoice_no: '9999',
        partner_id: null,
        amount: 400000,
      }),
      invoiceRow(),
    ]);
    const out = await service.suggest(voucher, 5);
    expect(query).toHaveBeenCalledWith(INVOICE_SUGGESTION_CANDIDATES_SQL, [
      'IN',
      '2026-12-10',
      'p1',
      393660,
      'v1',
      'TT HD 2167',
    ]);
    expect(out.items.map((i) => i.invoiceId)).toEqual(['i1', 'i2']);
    expect(out.items[0]).toMatchObject({
      code: 'C26TGA/2167',
      grade: 'HIGH',
      amountDiff: 0,
      dayGap: 1,
    });
    expect(out.pagination).toMatchObject({ page: 1, pageSize: 5, total: 2 });
    expect(out.extraData).toEqual({ voucherId: 'v1', candidateCount: 2 });
  });

  it('có từ khóa: tìm toàn bộ, giữ thứ tự SQL, trả đối tác và chiều HĐ', async () => {
    const { service, query } = setup([
      invoiceRow({
        id: 'i9',
        cash_direction: 'OUT',
        partner_id: null,
        partner_name: 'NCC B',
        amount: 5,
      }),
      invoiceRow({ partner_name: 'Công ty A' }),
    ]);
    const out = await service.suggest(voucher, 5, '1.500.000');
    expect(query).toHaveBeenCalledWith(INVOICE_LINK_SEARCH_SQL, [
      'IN',
      'v1',
      '%1.500.000%',
      '%1500000%',
      SEARCH_RESULT_LIMIT,
    ]);
    expect(out.items.map((i) => i.invoiceId)).toEqual(['i9', 'i1']);
    expect(out.items[0]).toMatchObject({
      partnerName: 'NCC B',
      invoiceDirection: 'IN',
    });
    expect(out.items[1]).toMatchObject({ invoiceDirection: 'OUT' });
  });

  it('ứng viên bị chặn (4/6) bị loại khỏi gợi ý', async () => {
    const { service } = setup([invoiceRow({ tax_invoice_status: 6 })]);
    const out = await service.suggest(voucher);
    expect(out.items).toEqual([]);
  });
});
