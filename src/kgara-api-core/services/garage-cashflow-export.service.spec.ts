import { GarageCashflowExportService } from './garage-cashflow-export.service';
import { GARAGE_PARTNER_NAME_SQL } from '../helpers/garage-cashflow-partner';

describe('GarageCashflowExportService - bộ lọc dùng chung với danh sách', () => {
  const filtersOf = (columnFilters: Record<string, string[]>) => {
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
    };
    const service = new GarageCashflowExportService({} as any, {} as any);
    (service as any).applyFilters(qb, {
      column_filters: JSON.stringify(columnFilters),
    });
    return qb.andWhere.mock.calls.map(([sql]: [unknown]) => String(sql));
  };

  it('áp lọc nhóm quá hạn', () => {
    const sql = filtersOf({ overdueDays: ['D90_PLUS'] }).join('\n');
    expect(sql).toContain("voucher.payment_status = 'EXPECTED'");
    expect(sql).toContain(':overdue_D90_PLUS_to');
  });

  it('lọc đối tác theo đúng giá trị hiển thị', () => {
    expect(filtersOf({ partnerName: ['Khách A'] })).toContain(
      `(${GARAGE_PARTNER_NAME_SQL} IN (:...cfpName))`,
    );
  });

  it('áp dụng column_filters và column_search đa định dạng cho thu và chi khi export', () => {
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
    };
    const service = new GarageCashflowExportService({} as any, {} as any);
    (service as any).applyFilters(qb, {
      column_filters: JSON.stringify({
        thu: ['1.000.000..2,500,000.5'],
        chi: ['__ALL_MATCHING__', '250.000'],
      }),
      column_search: JSON.stringify({
        thu: '1.500.000 đ',
        chi: '-250.000',
      }),
    });

    const calls = qb.andWhere.mock.calls;
    expect(calls.some((c: any[]) => String(c[0]).includes('cfthuFrom'))).toBe(
      true,
    );
    expect(
      calls.find((c: any[]) => String(c[0]).includes('sc_thu_num_0'))?.[1],
    ).toEqual({
      sc_thu_num_0: 1500000,
      sc_thu_like_0: '%1500000%',
    });
    expect(
      calls.find((c: any[]) => String(c[0]).includes('sc_chi_num_0'))?.[1],
    ).toEqual({
      sc_chi_num_0: 250000,
      sc_chi_like_0: '%250000%',
    });
  });
});
