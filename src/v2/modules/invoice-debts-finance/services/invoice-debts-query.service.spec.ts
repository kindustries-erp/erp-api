import { DataSource } from 'typeorm';

import {
  applyListSummaries,
  findTableColumnOptions,
} from '@/common/utils/table-query';

import {
  PARTNER_DEBT_COLUMNS,
  PARTNER_DEBTS_SQL,
} from '../helpers/invoice-debts.sql';
import { InvoiceDebtsQueryService } from './invoice-debts-query.service';

jest.mock('@/common/utils/table-query', () => ({
  ...jest.requireActual('@/common/utils/table-query'),
  applyListSummaries: jest.fn(),
  findTableColumnOptions: jest.fn(),
}));

const RAW_ROW = {
  id: '0101',
  tax_code: '0101',
  partner_name: 'Công ty A',
  invoice_count: 3,
  total_amount: '1500.50',
  paid_amount: '500',
  balance_amount: '1000.50',
  max_aging_days: 42,
  last_invoice_date: new Date(2026, 8, 29),
};

describe('InvoiceDebtsQueryService', () => {
  let qb: Record<string, jest.Mock>;
  let service: InvoiceDebtsQueryService;

  beforeEach(() => {
    qb = {};
    for (const name of [
      'from',
      'setParameters',
      'select',
      'andWhere',
      'orderBy',
      'addOrderBy',
      'offset',
      'limit',
    ])
      qb[name] = jest.fn().mockReturnThis();
    qb.clone = jest.fn(() => qb);
    qb.getRawOne = jest.fn().mockResolvedValue({ total: '7' });
    qb.getRawMany = jest.fn().mockResolvedValue([RAW_ROW]);
    (applyListSummaries as jest.Mock).mockResolvedValue({
      balanceAmount: { total: 9, pageSubtotal: 9, cumulative: 9 },
    });
    (findTableColumnOptions as jest.Mock).mockResolvedValue({
      items: [],
      pagination: {},
    });
    service = new InvoiceDebtsQueryService({
      createQueryBuilder: jest.fn(() => qb),
    } as unknown as DataSource);
  });

  it('mặc định là phải thu (hóa đơn bán ra) của toàn công ty', async () => {
    await service.list({});
    expect(qb.from).toHaveBeenCalledWith(PARTNER_DEBTS_SQL, 'p');
    expect(qb.setParameters).toHaveBeenCalledWith({
      direction: 'OUT',
      branchId: null,
    });
  });

  it('phải trả đọc hóa đơn mua vào và khóa theo chi nhánh được truyền', async () => {
    await service.list({ partner_type: 'SUPPLIER' }, 'branch-1');
    expect(qb.setParameters).toHaveBeenCalledWith({
      direction: 'IN',
      branchId: 'branch-1',
    });
  });

  it('trả response list chuẩn v2 và đổi số tiền sang number', async () => {
    const result = await service.list({ page: 2, pageSize: 5 });
    expect(qb.offset).toHaveBeenCalledWith(5);
    expect(qb.limit).toHaveBeenCalledWith(5);
    expect(result.items).toEqual([
      {
        id: '0101',
        taxCode: '0101',
        partnerName: 'Công ty A',
        invoiceCount: 3,
        totalAmount: 1500.5,
        paidAmount: 500,
        balanceAmount: 1000.5,
        maxAgingDays: 42,
        lastInvoiceDate: '2026-09-29',
      },
    ]);
    expect(result.pagination).toMatchObject({
      page: 2,
      pageSize: 5,
      total: 7,
      totalPages: 2,
    });
    expect(result.summaries.balanceAmount?.total).toBe(9);
  });

  it('đối tác đã trả hết không có tuổi nợ', async () => {
    qb.getRawMany.mockResolvedValue([
      { ...RAW_ROW, max_aging_days: null, last_invoice_date: null },
    ]);
    const { items } = await service.list({});
    expect(items[0].maxAgingDays).toBeNull();
    expect(items[0].lastInvoiceDate).toBeNull();
  });

  it('mặc định xếp còn nợ giảm dần, cột lạ không lọt vào ORDER BY', async () => {
    await service.list({ sort: 'id; DROP TABLE x' });
    expect(qb.orderBy).toHaveBeenCalledWith(
      'p.balance_amount',
      'DESC',
      'NULLS LAST',
    );
    expect(JSON.stringify(qb.orderBy.mock.calls)).not.toContain('DROP');
    await service.list({ sort: '-maxAgingDays' });
    expect(qb.orderBy).toHaveBeenCalledWith(
      'p.max_aging_days',
      'DESC',
      'NULLS LAST',
    );
  });

  it('tìm kiếm thoát ký tự đại diện, lọc tình trạng theo whitelist', async () => {
    await service.list({ search: ' 50%_a ', payment_status: 'partial' });
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(p.partner_name ILIKE :kw OR p.tax_code ILIKE :kw)',
      { kw: '%50\\%\\_a%' },
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      'p.balance_amount > 0 AND p.paid_amount > 0',
    );
  });

  it('column-options: cột lạ trả trang rỗng, cột hợp lệ giữ chi nhánh', async () => {
    const empty = await service.columnOptions({ column: 'password' }, 'b1');
    expect(empty.items).toEqual([]);
    expect(findTableColumnOptions).not.toHaveBeenCalled();

    await service.columnOptions(
      { column: 'partnerName', partner_type: 'SUPPLIER', search: 'a' },
      'b1',
    );
    expect(qb.setParameters).toHaveBeenLastCalledWith({
      direction: 'IN',
      branchId: 'b1',
    });
    expect(findTableColumnOptions).toHaveBeenCalledWith(
      qb,
      PARTNER_DEBT_COLUMNS.partnerName,
      'a',
      1,
      20,
    );
  });
});

describe('PARTNER_DEBTS_SQL', () => {
  it('chỉ lấy hóa đơn chưa xóa, đúng chiều, đúng chi nhánh và chỉ cấn trừ còn hiệu lực', () => {
    expect(PARTNER_DEBTS_SQL).toContain('e.is_deleted = false');
    expect(PARTNER_DEBTS_SQL).toContain('e.direction = :direction');
    expect(PARTNER_DEBTS_SQL).toContain(
      'CAST(:branchId AS uuid) = ANY(e.branch_ids)',
    );
    expect(PARTNER_DEBTS_SQL).toContain('finance_netoff_allocations');
  });
});
