import type { DataSource } from 'typeorm';

import {
  INVOICE_VOUCHER_CANDIDATES_SQL,
  INVOICE_VOUCHER_LINKS_SQL,
} from '../helpers/finance-invoice-link.sql';
import { InvoiceVoucherLinkQueryService } from './invoice-voucher-link-query.service';

const row = {
  id: 'v1',
  source_type: 'BANK',
  code: 'BNK-1',
  trans_date: '2026-11-01',
  description: 'ck',
  partner_name: null,
  amount: '1500',
};

function setup(rows: object[] = [row]) {
  const query = jest.fn(async () => rows);
  const service = new InvoiceVoucherLinkQueryService({
    query,
  } as unknown as DataSource);
  return { service, query };
}

describe('InvoiceVoucherLinkQueryService', () => {
  const scope = { sources: ['BANK'], branchId: 'b1' };

  it('liệt kê dòng đã gắn theo nguồn và chi nhánh', async () => {
    const { service, query } = setup();

    const items = await service.linked('i1', scope);

    expect(query).toHaveBeenCalledWith(INVOICE_VOUCHER_LINKS_SQL, [
      'i1',
      ['BANK'],
      'b1',
    ]);
    expect(items[0]).toMatchObject({ voucherId: 'v1', amount: 1500 });
  });

  it('tìm theo từ khóa kèm số tiền; không có nguồn thì không truy vấn', async () => {
    const { service, query } = setup();

    await service.candidates('i1', { ...scope, sources: [] }, 'x', 5);
    expect(query).not.toHaveBeenCalled();

    await service.candidates('i1', scope, '1.500', 5);
    expect(query).toHaveBeenCalledWith(INVOICE_VOUCHER_CANDIDATES_SQL, [
      'i1',
      ['BANK'],
      'b1',
      '%1.500%',
      '%1500%',
      5,
    ]);
  });
});
