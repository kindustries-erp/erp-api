import { applyTableFilters, applyTableSort } from '@/common/utils/table-query';
import { CASE_COLUMNS, CASE_SUMMARY_KEYS } from './case-query.columns';

const blankSql = (column: string): string => {
  const qb = { andWhere: jest.fn() };
  applyTableFilters(
    qb as never,
    { columnFilters: { [column]: ['__BLANK__'] } },
    CASE_COLUMNS,
    'cf',
  );
  return String(qb.andWhere.mock.calls[0][0]);
};

describe('CASE_COLUMNS.customer', () => {
  it('để mã khách hàng trong ngoặc đơn và giữ chuỗi rỗng khi thiếu cả tên lẫn mã', () => {
    expect(CASE_COLUMNS.customer.sql).toContain(
      '\' (\' || TRIM("c"."customer_code") || \')\'',
    );
  });

  it('lọc (Trống) so biểu thức với chuỗi rỗng', () => {
    const { sql } = CASE_COLUMNS.customer;
    expect(blankSql('customer')).toBe(`(${sql} IS NULL OR ${sql} = '')`);
  });
});

describe('CASE_COLUMNS.licensePlate & vehicleInfo', () => {
  it('licensePlate để số khung trong ngoặc đơn và vehicleInfo để dòng xe trong ngoặc đơn', () => {
    expect(CASE_COLUMNS.licensePlate.sql).toContain(
      '\' (\' || TRIM("c"."chassis_number") || \')\'',
    );
    expect(CASE_COLUMNS.vehicleInfo.sql).toContain('vehicle_model_name');
    expect(CASE_COLUMNS.vehicleInfo.sql).toContain('vehicle_brand_name');
  });
});

describe('CASE_COLUMNS.costProgress', () => {
  it('là số phải trả (chi phí trừ HH chung), lọc, sắp và lấy tổng được', () => {
    expect(CASE_COLUMNS.costProgress.sql).toContain('"c"."cost"');
    expect(CASE_COLUMNS.costProgress.sql).toContain(
      '"c"."kgara_commission_amount"',
    );
    expect(CASE_SUMMARY_KEYS).toEqual(
      expect.arrayContaining(['cost', 'costProgress']),
    );
  });
});

describe('CASE_COLUMNS.agingDays', () => {
  const { sql, type } = CASE_COLUMNS.agingDays;

  it('là cột số: ngày lịch giờ VN, chỉ khi hoàn thành và còn phải thu', () => {
    expect(type).toBe('number');
    expect(sql).toContain(`AT TIME ZONE 'Asia/Ho_Chi_Minh'`);
    expect(sql).toContain('"c"."completed_at"');
    expect(sql).toContain(`"c"."status" = 'COMPLETED'`);
    expect(sql).toMatch(/GREATEST\(.+, 0\) END$/);
  });

  it('lọc khoảng ngày bằng toán tử số', () => {
    const qb = { andWhere: jest.fn() };
    applyTableFilters(
      qb as never,
      {
        columnOperators: {
          agingDays: { operator: 'between', value: '30', valueTo: '90' },
        },
      },
      CASE_COLUMNS,
      'cf',
    );
    const [where, params] = qb.andWhere.mock.calls[0];
    expect(String(where)).toContain(sql);
    expect(Object.values(params as object)).toEqual(
      expect.arrayContaining([30, 90]),
    );
  });

  it('sắp theo tuổi nợ', () => {
    const qb = { orderBy: jest.fn(), addOrderBy: jest.fn() };
    applyTableSort(qb as never, '-agingDays', CASE_COLUMNS, {
      sql: '"c"."created_at"',
      direction: 'DESC',
    });
    expect(qb.orderBy).toHaveBeenCalledWith(sql, 'DESC');
  });
});
