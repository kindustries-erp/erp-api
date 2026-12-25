import { DataSource } from 'typeorm';

import {
  applyListSummaries,
  findTableColumnOptions,
} from '@/common/utils/table-query';

import {
  PARTNER_DEBT_COLUMNS,
  PARTNER_DEBTS_SQL,
} from '../helpers/invoice-debts.sql';
import {
  ledgerGroupCondition,
  PARTNER_GROUP_DEBTS_SQL,
  PARTNER_GROUPS_SQL,
} from '../helpers/partner-group-debts.sql';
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
  partner_id: 'p-1',
  ledger_debit: '2000',
  ledger_credit: '300',
  ledger_balance: '1700',
  ledger_balance_y1: '1500',
  ledger_balance_y0: '200',
  pending_balance: '1700',
  difference_amount: '699.5',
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
      acct: '131%',
      sign: 1,
      branchId: null,
      y: null,
    });
  });

  it('group_links=1 đọc bảng gộp nhóm liên kết và trả thành viên của dòng nhóm', async () => {
    qb.getRawMany.mockResolvedValue([
      {
        ...RAW_ROW,
        id: 'GROUP:p-1',
        member_count: 2,
        members: [
          {
            id: '0101',
            taxCode: '0101',
            partnerName: 'Công ty A',
            ledgerBalance: '1000',
            balanceAmount: '600.5',
          },
          {
            id: 'PARTNER:p-2',
            taxCode: null,
            partnerName: 'Anh A',
            ledgerBalance: '700',
            balanceAmount: '400',
          },
        ],
      },
    ]);
    const result = await service.list({ group_links: '1' });
    expect(qb.from).toHaveBeenCalledWith(PARTNER_GROUP_DEBTS_SQL, 'p');
    expect(result.items[0]).toMatchObject({ id: 'GROUP:p-1', memberCount: 2 });
    expect(result.items[0].members?.[1]).toEqual({
      id: 'PARTNER:p-2',
      taxCode: null,
      partnerName: 'Anh A',
      ledgerBalance: 700,
      balanceAmount: 400,
    });
  });

  it('không gộp thì mỗi dòng là một đối tác, không có thành viên', async () => {
    const result = await service.list({});
    expect(result.items[0]).toMatchObject({ memberCount: 1, members: null });
  });

  it('phải trả đọc hóa đơn mua vào và khóa theo chi nhánh được truyền', async () => {
    await service.list(
      { partner_type: 'SUPPLIER', invoice_flag: '0' },
      'branch-1',
    );
    expect(qb.setParameters).toHaveBeenCalledWith({
      direction: 'IN',
      acct: '331%',
      sign: -1,
      branchId: 'branch-1',
      y: 0,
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
        partnerId: 'p-1',
        ledgerDebit: 2000,
        ledgerCredit: 300,
        ledgerBalance: 1700,
        ledgerBalanceY1: 1500,
        ledgerBalanceY0: 200,
        pendingBalance: 1700,
        differenceAmount: 699.5,
        memberCount: 1,
        members: null,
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

  it('mặc định xếp số dư sổ cái giảm dần, cột lạ không lọt vào ORDER BY', async () => {
    await service.list({ sort: 'id; DROP TABLE x' });
    expect(qb.orderBy).toHaveBeenCalledWith(
      'p.ledger_balance',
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
      acct: '331%',
      sign: -1,
      branchId: 'b1',
      y: null,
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

describe('ledgerLines', () => {
  const build = () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ total: '3' }])
      .mockResolvedValueOnce([
        {
          id: 'l1',
          entry_id: 'e1',
          entry_no: null,
          entry_date: '2026-12-23',
          status: 'PENDING',
          source_type: 'PURCHASE_ACCEPTANCE',
          source_id: 's1',
          description: 'Nhận hàng',
          account_code: '331010',
          invoice_flag: 0,
          debit: '0',
          credit: '300000',
          branch_id: 'b1',
        },
      ]);
    const escape = jest.fn((sql: string, params: object) => [
      sql,
      Object.values(params),
    ]);
    const service = new InvoiceDebtsQueryService({
      query,
      driver: { escapeQueryWithParameters: escape },
    } as unknown as DataSource);
    return { service, escape };
  };

  it('đọc dòng 331 không hóa đơn của một đối tác, khóa chi nhánh, đổi số sang number', async () => {
    const { service, escape } = build();
    const result = await service.ledgerLines(
      { partner_type: 'SUPPLIER', partner_key: '0101', invoice_flag: '0' },
      'b1',
    );
    const [sql, params] = escape.mock.calls[1];
    expect(sql).toContain('TRIM(bp.tax_code) = :partnerKey');
    expect(sql).toContain("e.status IN ('PENDING', 'POSTED')");
    expect(sql).toContain('e.is_deleted = false');
    expect(params).toMatchObject({
      acct: '331%',
      sign: -1,
      branchId: 'b1',
      y: 0,
      partnerKey: '0101',
      limit: 50,
      offset: 0,
    });
    expect(result.pagination.total).toBe(3);
    expect(result.items[0]).toMatchObject({
      sourceType: 'PURCHASE_ACCEPTANCE',
      invoiceFlag: 0,
      credit: 300000,
      debit: 0,
    });
  });

  it('khóa đối tác không ghép chuỗi vào SQL', async () => {
    const { service, escape } = build();
    await service.ledgerLines({ partner_key: "x' OR 1=1 --" });
    expect(escape.mock.calls[0][0]).not.toContain('OR 1=1');
    const other = build();
    await other.service.ledgerLines({ partner_key: 'UNASSIGNED' });
    expect(other.escape.mock.calls[0][0]).toContain('l.partner_id IS NULL');
    const byId = build();
    await byId.service.ledgerLines({ partner_key: 'PARTNER:abc' });
    expect(byId.escape.mock.calls[0][1]).toMatchObject({ partnerKey: 'abc' });
  });
});

describe('PARTNER_DEBTS_SQL', () => {
  it('số chính lấy từ dòng 131/331 của bút toán chờ duyệt và đã duyệt, lọc Y và chi nhánh của dòng', () => {
    expect(PARTNER_DEBTS_SQL).toContain('a.account_code LIKE :acct');
    expect(PARTNER_DEBTS_SQL).toContain("e.status IN ('PENDING', 'POSTED')");
    expect(PARTNER_DEBTS_SQL).toContain(
      'l.branch_id = CAST(:branchId AS uuid)',
    );
    expect(PARTNER_DEBTS_SQL).toContain(
      'COALESCE(l.invoice_flag, 0) = CAST(:y AS smallint)',
    );
    expect(PARTNER_DEBTS_SQL).toContain('FULL JOIN');
  });

  it('chỉ lấy hóa đơn chưa xóa, đúng chiều, đúng chi nhánh và chỉ cấn trừ còn hiệu lực', () => {
    expect(PARTNER_DEBTS_SQL).toContain('e.is_deleted = false');
    expect(PARTNER_DEBTS_SQL).toContain('e.direction = :direction');
    expect(PARTNER_DEBTS_SQL).toContain(
      'CAST(:branchId AS uuid) = ANY(e.branch_ids)',
    );
    expect(PARTNER_DEBTS_SQL).toContain('finance_netoff_allocations');
  });
});

describe('gộp nhóm liên kết', () => {
  it('chỉ gộp liên kết Cùng một đối tượng còn hiệu lực, đi theo cả hai chiều', () => {
    expect(PARTNER_GROUPS_SQL).toContain("link_type = 'SAME_ENTITY'");
    expect(PARTNER_GROUPS_SQL).toContain('is_deleted = false');
    expect(PARTNER_GROUPS_SQL).toContain(
      'SELECT related_partner_id, partner_id',
    );
    expect(PARTNER_GROUP_DEBTS_SQL).toContain("'GROUP:' || k.root_id");
  });

  it('khóa nhóm đi qua tham số; khóa không phải uuid không khớp dòng nào', () => {
    const id = '207cb859-ea7f-4c8b-893d-eaa74dfda314';
    const ok = ledgerGroupCondition(`GROUP:${id}`);
    expect(ok?.params).toEqual({ partnerKey: id });
    expect(ok?.sql).toContain('pg.root_id = :partnerKey');
    expect(ledgerGroupCondition("GROUP:x' OR 1=1")).toEqual({
      sql: 'false',
      params: {},
    });
    expect(ledgerGroupCondition('0101')).toBeNull();
  });
});
